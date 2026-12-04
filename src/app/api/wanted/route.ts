import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { WantedRequest } from "@/types/database";
import { normalizePhoneNumber } from "@/lib/utils/phone";
import { dispatchAdminWhatsAppAlert } from "@/lib/notifications/adminAlert";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp, maskPhoneNumber } from "@/lib/security/guards";
import { redactAccidentalPii, sanitizePublicUsername } from "@/lib/security/publicSanitizer";
import { detectProhibitedOffPlatformContent } from "@/lib/security/chatFilter";
import { MAX_WANTED_BUDGET_KES, MIN_WANTED_BUDGET_KES, parseWantedBudget } from "@/lib/wanted/budget";

export const dynamic = "force-dynamic";

function sanitizeWantedForPublic(r: any): WantedRequest {
  return {
    ...r,
    buyer_name: sanitizePublicUsername(r.buyer_name || "Buyer"),
    buyer_phone: maskPhoneNumber(r.buyer_phone || ""),
    title: redactAccidentalPii(r.title),
    description: redactAccidentalPii(r.description),
  };
}

export async function GET(req: NextRequest) {
  try {
    if (!hasServiceRoleKey()) {
      return NextResponse.json(
        { error: "Wanted board service is temporarily unavailable." },
        { status: 503 }
      );
    }

    const { searchParams } = new URL(req.url);
    const platform = searchParams.get("platform");
    const minOvr = searchParams.get("minOvr");
    const maxBudget = searchParams.get("maxBudget");

    const supabase = createAdminClient();
    let query = supabase
      .from("wanted_requests")
      .select(
        "id, buyer_name, buyer_phone, title, description, min_overall_rating, target_playstyle, preferred_platform, budget_kes, key_players_wanted, status, created_at"
      )
      .eq("status", "active");

    if (platform && platform !== "all") {
      query = query.eq("preferred_platform", platform);
    }
    if (minOvr) {
      const parsedOvr = parseInt(minOvr, 10);
      if (!isNaN(parsedOvr)) {
        query = query.gte("min_overall_rating", parsedOvr);
      }
    }
    if (maxBudget) {
      const parsedBudget = parseInt(maxBudget, 10);
      if (!isNaN(parsedBudget)) {
        query = query.lte("budget_kes", parsedBudget);
      }
    }

    const { data, error } = await query.order("created_at", { ascending: false });
    if (error) {
      console.error("[wanted] GET error:", error.message);
      return NextResponse.json({ error: "Failed to load wanted requests" }, { status: 500 });
    }

    return NextResponse.json({ requests: (data || []).map(sanitizeWantedForPublic) });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || "Failed to load requests" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rate = await checkRateLimit(`wanted_post:${ip}`, 5, 60000);
    if (!rate.success) {
      return NextResponse.json(
        { error: "Too many squad requests submitted. Please wait 1 minute." },
        { status: 429 }
      );
    }

    if (!hasServiceRoleKey()) {
      return NextResponse.json(
        { error: "Wanted board submissions are temporarily unavailable." },
        { status: 503 }
      );
    }

    const body = await req.json();

    const {
      buyer_name,
      buyer_phone,
      title,
      description,
      min_overall_rating,
      target_playstyle,
      preferred_platform,
      budget_kes,
      key_players_wanted,
    } = body;

    if (!title || !budget_kes || !preferred_platform || !buyer_phone) {
      return NextResponse.json(
        { error: "Title, Budget (KES), Platform, and WhatsApp phone number are required." },
        { status: 400 }
      );
    }

    const budgetNum = parseWantedBudget(budget_kes);
    if (budgetNum === null) {
      return NextResponse.json(
        { error: `Enter a whole KES budget between ${MIN_WANTED_BUDGET_KES.toLocaleString("en-KE")} and ${MAX_WANTED_BUDGET_KES.toLocaleString("en-KE")}.` },
        { status: 400 }
      );
    }

    const cleanTitle = String(title).trim().slice(0, 140);
    const cleanDescription =
      String(description || "").trim().slice(0, 800) ||
      "Ready to purchase through a published eFootballMarket listing and marketplace checkout.";

    const titleCheck = detectProhibitedOffPlatformContent(cleanTitle);
    const descCheck = detectProhibitedOffPlatformContent(cleanDescription);
    if (titleCheck.isBlocked || descCheck.isBlocked) {
      return NextResponse.json(
        {
          error:
            titleCheck.userWarningMessage ||
            descCheck.userWarningMessage ||
            "Prohibited: keep contact details and off-platform links out of public squad requests.",
        },
        { status: 400 }
      );
    }

    const norm = normalizePhoneNumber(String(buyer_phone));
    if (!norm.isValid) {
      return NextResponse.json(
        { error: "Enter a valid Kenyan phone number (e.g. 07XX XXX XXX)." },
        { status: 400 }
      );
    }
    const internationalPhone = norm.international;

    let userId: string | null = null;
    try {
      const userSupabase = await createServerSupabaseClient();
      const {
        data: { user },
      } = await userSupabase.auth.getUser();
      userId = user?.id || null;
    } catch {
      // Guest submission permitted
    }

    const newRequest = {
      id: `req_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      user_id: userId,
      buyer_name: buyer_name?.trim().slice(0, 60) || "Verified Buyer",
      buyer_phone: internationalPhone,
      title: cleanTitle,
      description: cleanDescription,
      min_overall_rating: Math.max(1500, Math.min(4000, Number(min_overall_rating) || 3000)),
      target_playstyle: String(target_playstyle || "quick_counter").slice(0, 40),
      preferred_platform: String(preferred_platform || "android").slice(0, 40),
      budget_kes: budgetNum,
      key_players_wanted: Array.isArray(key_players_wanted)
        ? key_players_wanted.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
        : typeof key_players_wanted === "string"
        ? key_players_wanted
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 20)
        : [],
      status: "active",
      created_at: new Date().toISOString(),
    };

    const supabase = createAdminClient();
    const { error: insertErr } = await supabase.from("wanted_requests").insert(newRequest);
    if (insertErr) {
      console.error("[wanted] POST insert error:", insertErr.message);
      return NextResponse.json(
        { error: "Could not publish your squad request right now. Please try again." },
        { status: 500 }
      );
    }

    // Automated WhatsApp alert to Brian Okibo (+254105472373)
    dispatchAdminWhatsAppAlert({
      eventType: "WANTED_REQUEST_POSTED",
      listingTitle: cleanTitle,
      amount: budgetNum,
      buyerPhone: internationalPhone,
    }).catch(() => {});

    return NextResponse.json(
      { success: true, request: sanitizeWantedForPublic(newRequest) },
      { status: 201 }
    );
  } catch (error: any) {
    return NextResponse.json({ error: error.message || "Failed to create request" }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp } from "@/lib/security/guards";
import { normalizePhoneNumber } from "@/lib/utils/phone";

export const dynamic = "force-dynamic";

const createDropAlertSchema = z.object({
  contact: z.string().trim().min(4).max(160),
  topic: z
    .enum(["new_squads", "tournament", "buyer_requests", "custom_filter"])
    .default("new_squads"),
  searchQuery: z.string().trim().max(120).optional().nullable(),
  filters: z
    .object({
      platform: z.string().optional(),
      playstyle: z.string().optional(),
      konamiStatus: z.string().optional(),
      minPrice: z.number().optional(),
      maxPrice: z.number().optional(),
      minStrength: z.number().optional(),
      minEpics: z.number().optional(),
      minCoins: z.number().optional(),
      allowsSwap: z.boolean().optional(),
      manager: z.string().optional(),
    })
    .optional(),
});

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rate = await checkRateLimit(`drop_alert:${ip}`, 10, 60_000);
    if (!rate.success) {
      return NextResponse.json(
        { error: "Too many alert requests. Please wait a minute." },
        { status: 429 }
      );
    }

    const parsed = createDropAlertSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter a valid email address or Kenyan 07... / 01... phone number." },
        { status: 400 }
      );
    }

    const rawContact = parsed.data.contact.trim();
    let channel: "email" | "whatsapp" = "whatsapp";
    let normalizedContact = "";

    if (rawContact.includes("@")) {
      const emailParsed = z.string().email().safeParse(rawContact.toLowerCase());
      if (!emailParsed.success) {
        return NextResponse.json(
          { error: "Please enter a valid email address (e.g. player@gmail.com)." },
          { status: 400 }
        );
      }
      channel = "email";
      normalizedContact = emailParsed.data;
    } else {
      const norm = normalizePhoneNumber(rawContact);
      if (!norm.isValid) {
        return NextResponse.json(
          { error: "Enter an email or a valid Kenyan 07... / 01... phone number." },
          { status: 400 }
        );
      }
      channel = "whatsapp";
      normalizedContact = norm.international;
    }

    if (!hasServiceRoleKey()) {
      return NextResponse.json(
        { error: "Alert storage is temporarily unavailable." },
        { status: 503 }
      );
    }

    const admin = createAdminClient();
    const searchQuery = parsed.data.searchQuery?.trim() || null;
    const filters = parsed.data.filters || {};

    // Upsert / re-activate existing matching subscription
    let lookupQuery = admin
      .from("guest_drop_alerts")
      .select("id")
      .eq("channel", channel)
      .ilike("contact_value", normalizedContact)
      .eq("topic", parsed.data.topic);
    lookupQuery = searchQuery
      ? lookupQuery.eq("search_query", searchQuery)
      : lookupQuery.is("search_query", null);

    const { data: existing } = await lookupQuery.maybeSingle();

    if (existing?.id) {
      await admin
        .from("guest_drop_alerts")
        .update({
          filters,
          is_active: true,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id);

      return NextResponse.json({
        success: true,
        channel,
        contact: normalizedContact,
        message:
          channel === "email"
            ? "Email drop alert active! You'll get an instant email when a matching squad drops or cuts price."
            : "WhatsApp number saved to the drop alert queue! Tap below to ping our official alert desk.",
      });
    }

    const { error: insertError } = await admin
      .from("guest_drop_alerts")
      .insert({
        channel,
        contact_value: normalizedContact,
        topic: parsed.data.topic,
        search_query: searchQuery,
        filters,
        is_active: true,
      });

    if (insertError) {
      // Handle race on functional unique index gracefully
      if (insertError.code !== "23505") {
        console.error("Drop alert insert failed:", insertError.message);
        return NextResponse.json(
          { error: "Could not save drop alert right now." },
          { status: 500 }
        );
      }
    }

    return NextResponse.json(
      {
        success: true,
        channel,
        contact: normalizedContact,
        message:
          channel === "email"
            ? "Email drop alert saved! We'll email you the moment a matching squad goes live or drops in price."
            : "Number saved in our alert queue! Tap below to activate instant WhatsApp notifications.",
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Could not process drop alert request." },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("unsubscribe")?.trim();
  if (!token || token.length < 16) {
    return NextResponse.json({ error: "Invalid unsubscribe link." }, { status: 400 });
  }
  if (!hasServiceRoleKey()) {
    return new NextResponse("Service temporarily unavailable.", { status: 503 });
  }

  const admin = createAdminClient();
  await admin
    .from("guest_drop_alerts")
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq("unsubscribe_token", token);

  return new NextResponse(
    `<!doctype html><html><body style="font-family:sans-serif;padding:40px;text-align:center;color:#0f172a">
      <h2>Drop Alert Unsubscribed</h2>
      <p>You will no longer receive emails for this eFootballMarket squad alert.</p>
      <p><a href="https://www.efootballmarket.co.ke/browse" style="color:#047857;font-weight:bold">Back to Browse</a></p>
    </body></html>`,
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

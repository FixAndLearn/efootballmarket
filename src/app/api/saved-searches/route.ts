import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { parseListingFilterParams } from "@/lib/marketplace/listingFilters";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp, isValidUuid } from "@/lib/security/guards";

export const dynamic = "force-dynamic";

const saveSearchBodySchema = z.object({
  search: z.string().max(120).optional(),
  platform: z.string().max(40).optional(),
  playstyle: z.string().max(40).optional(),
  konami: z.string().max(40).optional(),
  minPrice: z.union([z.string(), z.number()]).optional(),
  maxPrice: z.union([z.string(), z.number()]).optional(),
  minStrength: z.union([z.string(), z.number()]).optional(),
  minEpics: z.union([z.string(), z.number()]).optional(),
  minCoins: z.union([z.string(), z.number()]).optional(),
  swap: z.union([z.string(), z.boolean()]).optional(),
  manager: z.string().max(80).optional(),
});

function buildNormalizedSavedPayload(raw: z.infer<typeof saveSearchBodySchema>) {
  const normalized = parseListingFilterParams({
    search: raw.search,
    platform: raw.platform,
    playstyle: raw.playstyle,
    konami: raw.konami,
    minPrice: raw.minPrice !== undefined ? String(raw.minPrice) : undefined,
    maxPrice: raw.maxPrice !== undefined ? String(raw.maxPrice) : undefined,
    minStrength: raw.minStrength !== undefined ? String(raw.minStrength) : undefined,
    minEpics: raw.minEpics !== undefined ? String(raw.minEpics) : undefined,
    minCoins: raw.minCoins !== undefined ? String(raw.minCoins) : undefined,
    swap: raw.swap === true || raw.swap === "1" ? "1" : undefined,
    manager: raw.manager,
  });

  const filters: Record<string, string | number | boolean> = {};
  if (normalized.platform) filters.platform = normalized.platform;
  if (normalized.playstyle) filters.playstyle = normalized.playstyle;
  if (normalized.konamiStatus) filters.konamiStatus = normalized.konamiStatus;
  if (normalized.minPrice !== undefined) filters.minPrice = normalized.minPrice;
  if (normalized.maxPrice !== undefined) filters.maxPrice = normalized.maxPrice;
  if (normalized.minStrength !== undefined) filters.minStrength = normalized.minStrength;
  if (normalized.minEpics !== undefined) filters.minEpics = normalized.minEpics;
  if (normalized.minCoins !== undefined) filters.minCoins = normalized.minCoins;
  if (normalized.allowsSwap) filters.allowsSwap = true;
  if (normalized.manager) filters.manager = normalized.manager;

  return {
    search_query: normalized.search || null,
    filters,
    signature: JSON.stringify({
      q: (normalized.search || "").toLowerCase(),
      f: Object.keys(filters)
        .sort()
        .reduce<Record<string, string | number | boolean>>((acc, key) => {
          acc[key] = filters[key];
          return acc;
        }, {}),
    }),
  };
}

export async function GET() {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ authenticated: false, savedSearches: [] });
    }

    const { data, error } = await supabase
      .from("saved_searches")
      .select("id, search_query, filters, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) {
      throw error;
    }

    return NextResponse.json({
      authenticated: true,
      savedSearches: data || [],
    });
  } catch (err) {
    console.error("[saved-searches] GET error:", err);
    return NextResponse.json(
      { error: "Could not load saved squad alerts right now." },
      { status: 503 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Sign in to save a squad drop alert." },
        { status: 401 }
      );
    }

    const rate = await checkRateLimit(`saved_search:${user.id}:${ip}`, 20, 60000);
    if (!rate.success) {
      return NextResponse.json(
        { error: "Too many alert updates. Please wait a minute." },
        { status: 429 }
      );
    }

    const body = await req.json();
    const parsed = saveSearchBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid saved search parameters." },
        { status: 400 }
      );
    }

    const payload = buildNormalizedSavedPayload(parsed.data);
    if (!payload.search_query && Object.keys(payload.filters).length === 0) {
      return NextResponse.json(
        { error: "Select at least one filter or search term before saving an alert." },
        { status: 400 }
      );
    }

    const { data: existingRows, error: fetchError } = await supabase
      .from("saved_searches")
      .select("id, search_query, filters, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20);

    if (fetchError) {
      throw fetchError;
    }

    const duplicate = (existingRows || []).find((row) => {
      const candidate = buildNormalizedSavedPayload({
        search: row.search_query || undefined,
        ...(row.filters as Record<string, any>),
        konami: (row.filters as any)?.konamiStatus,
        swap: (row.filters as any)?.allowsSwap ? "1" : undefined,
      });
      return candidate.signature === payload.signature;
    });

    if (duplicate) {
      return NextResponse.json({
        success: true,
        alreadyExists: true,
        savedSearch: duplicate,
      });
    }

    if ((existingRows || []).length >= 15) {
      return NextResponse.json(
        {
          error:
            "You have reached the maximum of 15 saved squad alerts. Remove an older alert first.",
        },
        { status: 400 }
      );
    }

    const { data: created, error: insertError } = await supabase
      .from("saved_searches")
      .insert({
        user_id: user.id,
        search_query: payload.search_query,
        filters: payload.filters,
      })
      .select("id, search_query, filters, created_at")
      .single();

    if (insertError) {
      throw insertError;
    }

    return NextResponse.json(
      { success: true, alreadyExists: false, savedSearch: created },
      { status: 201 }
    );
  } catch (err) {
    console.error("[saved-searches] POST error:", err);
    return NextResponse.json(
      { error: "Could not save squad alert right now." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id || !isValidUuid(id)) {
      return NextResponse.json({ error: "Invalid alert ID." }, { status: 400 });
    }

    const { error } = await supabase
      .from("saved_searches")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);

    if (error) {
      throw error;
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[saved-searches] DELETE error:", err);
    return NextResponse.json(
      { error: "Could not remove saved alert." },
      { status: 500 }
    );
  }
}

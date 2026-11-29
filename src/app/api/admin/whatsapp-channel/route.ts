import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isUserAdmin } from "@/lib/security/adminAuth";
import { NewsService } from "@/services/newsService";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL || "https://www.efootballmarket.co.ke").replace(/\/$/, "");
const QUEUE_TABLE = "whatsapp_channel_post_queue";

async function requireAdmin() {
  const authClient = await createServerSupabaseClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const profileClient = hasServiceRoleKey() ? createAdminClient() : authClient;
  const { data: profile, error: profileError } = await profileClient
    .from("profiles")
    .select("role, is_suspended")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile || !isUserAdmin(user.email, profile.role, profile.is_suspended)) {
    return { error: NextResponse.json({ error: "Admin access required." }, { status: 403 }) };
  }

  if (!hasServiceRoleKey()) {
    return {
      error: NextResponse.json(
        { error: "The admin-only queue requires the Supabase service role to be configured." },
        { status: 503 }
      ),
    };
  }

  return { user, admin: createAdminClient() };
}

function absoluteUrl(path: string): string {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

function formatKes(value: unknown): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "KES price on listing";
  return `KES ${new Intl.NumberFormat("en-KE", { maximumFractionDigits: 0 }).format(amount)}`;
}

function platformLabel(value: unknown): string {
  return String(value || "eFootball").replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function safeText(value: unknown, maxLength: number): string {
  return String(value || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

async function prepareCandidates(admin: ReturnType<typeof createAdminClient>, userId: string) {
  const [{ data: listings, error: listingsError }, { data: tournaments, error: tournamentsError }] =
    await Promise.all([
      admin
        .from("listings")
        .select("id, title, price, currency, platform, created_at")
        .eq("status", "published")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(100),
      admin
        .from("tournaments")
        .select("id, title, entry_fee_kes, start_date, status, created_at")
        .eq("status", "registration_open")
        .order("created_at", { ascending: false })
        .limit(100),
    ]);

  if (listingsError) throw listingsError;
  if (tournamentsError) throw tournamentsError;

  const newsService = new NewsService(admin);
  const articles = await newsService.getPublishedArticles();

  const candidates = [
    ...(listings || []).map((listing: any) => {
      const path = `/listings/${listing.id}`;
      const title = safeText(listing.title, 160) || "New eFootball squad listing";
      const currency = listing.currency === "KES" || !listing.currency ? formatKes(listing.price) : `${listing.currency} ${listing.price}`;
      return {
        source_type: "listing" as const,
        source_id: String(listing.id),
        source_title: title,
        post_url: absoluteUrl(path),
        post_text: `⚽ New eFootball squad listing\n${title}\nPlatform: ${platformLabel(listing.platform)}\nPrice: ${currency}\nView listing: ${absoluteUrl(path)}`,
        created_by: userId,
      };
    }),
    ...(tournaments || []).map((tournament: any) => {
      const path = `/tournaments?join=${encodeURIComponent(String(tournament.id))}`;
      const title = safeText(tournament.title, 160) || "eFootball tournament";
      const entry = formatKes(tournament.entry_fee_kes);
      const start = tournament.start_date ? new Date(tournament.start_date) : null;
      const startLabel = start && Number.isFinite(start.getTime())
        ? `\nStarts: ${start.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}`
        : "";
      return {
        source_type: "tournament" as const,
        source_id: String(tournament.id),
        source_title: title,
        post_url: absoluteUrl(path),
        post_text: `🏆 eFootball tournament open for registration\n${title}\nEntry: ${entry}${startLabel}\nRegister: ${absoluteUrl(path)}`,
        created_by: userId,
      };
    }),
    ...articles.map((article: any) => {
      const path = `/blog/${encodeURIComponent(String(article.slug))}`;
      const title = safeText(article.title, 160) || "eFootballMarket update";
      const summary = safeText(article.summary, 240);
      return {
        source_type: "article" as const,
        source_id: String(article.id || article.slug),
        source_title: title,
        post_url: absoluteUrl(path),
        post_text: `📰 ${title}${summary ? `\n${summary}` : ""}\nRead more: ${absoluteUrl(path)}`,
        created_by: userId,
      };
    }),
  ];

  return candidates;
}

export async function GET() {
  try {
    const ctx = await requireAdmin();
    if ("error" in ctx) return ctx.error;

    const { data, error } = await ctx.admin
      .from(QUEUE_TABLE)
      .select("id, source_type, source_id, source_title, post_url, post_text, status, created_at, updated_at, posted_at")
      .order("created_at", { ascending: false })
      .limit(300);

    if (error) throw error;
    return NextResponse.json({ posts: data || [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (error: any) {
    console.error("GET /api/admin/whatsapp-channel error:", error);
    return NextResponse.json({ error: "Could not load the Channel post queue." }, { status: 500 });
  }
}

export async function POST() {
  try {
    const ctx = await requireAdmin();
    if ("error" in ctx) return ctx.error;

    const candidates = await prepareCandidates(ctx.admin, ctx.user.id);
    if (candidates.length) {
      const { error } = await ctx.admin
        .from(QUEUE_TABLE)
        .upsert(candidates, {
          onConflict: "source_type,source_id",
          ignoreDuplicates: true,
        });
      if (error) throw error;
    }

    const { data: posts, error: loadError } = await ctx.admin
      .from(QUEUE_TABLE)
      .select("id, source_type, source_id, source_title, post_url, post_text, status, created_at, updated_at, posted_at")
      .order("created_at", { ascending: false })
      .limit(300);

    if (loadError) throw loadError;
    return NextResponse.json({ posts: posts || [], candidateCount: candidates.length });
  } catch (error: any) {
    console.error("POST /api/admin/whatsapp-channel error:", error);
    return NextResponse.json(
      { error: "Could not prepare posts. Confirm the database migration is applied and try again." },
      { status: 500 }
    );
  }
}

const updateSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["pending", "opened", "posted", "dismissed"]),
});

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireAdmin();
    if ("error" in ctx) return ctx.error;

    const body = await request.json().catch(() => null);
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid queue update." }, { status: 400 });
    }

    const now = new Date().toISOString();
    const { error } = await ctx.admin
      .from(QUEUE_TABLE)
      .update({
        status: parsed.data.status,
        updated_at: now,
        posted_at: parsed.data.status === "posted" ? now : null,
      })
      .eq("id", parsed.data.id);

    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("PATCH /api/admin/whatsapp-channel error:", error);
    return NextResponse.json({ error: "Could not update the Channel post queue." }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { requireAdminContext } from "@/lib/security/adminApi";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";
import { createNewsSchema, updateNewsSchema } from "@/lib/news/validation";
import { NewsService } from "@/services/newsService";
import { z } from "zod";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers });
const categories = ["scammer_alert", "efootball_news", "escrow_guide", "announcement", "update"];

async function readJson(req: NextRequest): Promise<unknown | NextResponse> {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return respond({ error: "Send JSON article details." }, 415);
  const text = await readBoundedRequestText(req, 50_000);
  if (text === null) return respond({ error: "Article is too large." }, 413);
  try { return JSON.parse(text); } catch { return respond({ error: "Invalid JSON article details." }, 400); }
}

export async function GET(req: NextRequest) {
  try {
    const params = req.nextUrl.searchParams;
    if ([...params.keys()].some((key) => !["category", "mode"].includes(key)) || new Set(params.keys()).size !== params.size) {
      return respond({ error: "Invalid news filter." }, 400);
    }
    const category = params.get("category");
    if (category && category !== "all" && !categories.includes(category)) return respond({ error: "Unknown news category." }, 400);
    if (params.has("mode") && params.get("mode") !== "staff") return respond({ error: "Invalid news mode." }, 400);
    if (params.get("mode") === "staff") {
      const ctx = await requireAdminContext({ requireServiceRole: true });
      if ("error" in ctx) return ctx.error;
      const articles = await new NewsService(ctx.admin).getAdminArticles();
      return respond({ articles: category && category !== "all" ? articles.filter((article) => article.category === category) : articles });
    }
    const primaryClient = hasServiceRoleKey() ? createAdminClient() : await createServerSupabaseClient();
    const articles = await new NewsService(primaryClient).getPublishedArticles(category || undefined);
    return respond({ articles });
  } catch (error: any) {
    console.warn("News archive unavailable:", error?.code);
    return respond({ error: "News archive is temporarily unavailable. Retry before treating it as empty." }, 503);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const body = await readJson(req);
    if (body instanceof NextResponse) return body;
    const parsed = createNewsSchema.safeParse(body);
    if (!parsed.success) return respond({ error: parsed.error.issues[0]?.message || "Check article fields." }, 400);
    const { article, broadcast } = await new NewsService(ctx.admin).createArticle({ ...parsed.data, cover_image_url: parsed.data.cover_image_url ?? undefined }, ctx.user.id);
    revalidatePath("/sitemap.xml");
    return respond({ success: true, article, broadcast }, 201);
  } catch (error: any) {
    console.warn("News publication unavailable:", error?.code);
    if (/override already exists/i.test(error?.message || "")) return respond({ error: "This built-in guide already has an editable override. Refresh the editorial library." }, 409);
    if (/only a built-in guide/i.test(error?.message || "")) return respond({ error: "Cannot override an unknown guide." }, 400);
    return respond({ error: "Could not publish this article. No new publication was confirmed; refresh the library." }, 503);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const body = await readJson(req);
    if (body instanceof NextResponse) return body;
    if (!body || typeof body !== "object" || Array.isArray(body)) return respond({ error: "Invalid article update." }, 400);
    const { id, ...updates } = body as Record<string, unknown>;
    if (!z.string().uuid().safeParse(id).success) return respond({ error: "A database article ID is required." }, 400);
    const parsed = updateNewsSchema.safeParse(updates);
    if (!parsed.success) return respond({ error: parsed.error.issues[0]?.message || "Invalid article changes." }, 400);
    const article = await new NewsService(ctx.admin).updateArticle(id as string, parsed.data);
    revalidatePath("/sitemap.xml");
    return respond({ success: true, article });
  } catch (error: any) {
    console.warn("News edit unavailable:", error?.code);
    if (error?.message === "Article not found.") return respond({ error: "Article not found. Refresh the library." }, 404);
    return respond({ error: "Could not save the article. Refresh before retrying." }, 503);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const params = req.nextUrl.searchParams;
    const id = params.get("id");
    if (params.size !== 1 || !z.string().uuid().safeParse(id).success) return respond({ error: "A database article ID is required." }, 400);
    await new NewsService(ctx.admin).deleteArticle(id!);
    revalidatePath("/sitemap.xml");
    return respond({ success: true, message: "Database article removed. A built-in guide with the same slug may reappear." });
  } catch (error: any) {
    console.warn("News deletion unavailable:", error?.code);
    if (error?.message === "Article not found.") return respond({ error: "Article not found. Refresh the library." }, 404);
    return respond({ error: "Could not delete the article. Refresh before retrying." }, 503);
  }
}

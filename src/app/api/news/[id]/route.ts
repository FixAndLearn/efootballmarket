import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { requireAdminContext } from "@/lib/security/adminApi";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";
import { updateNewsSchema } from "@/lib/news/validation";
import { isValidNewsIdentifier } from "@/lib/news/publishing";
import { NewsService } from "@/services/newsService";
import { z } from "zod";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers });
type Context = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Context) {
  try {
    const { id } = await params;
    if (!isValidNewsIdentifier(id)) return respond({ error: "Invalid article identifier." }, 400);
    const client = hasServiceRoleKey() ? createAdminClient() : await createServerSupabaseClient();
    const article = await new NewsService(client).getArticleBySlug(id);
    return article ? respond({ article }) : respond({ error: "Article not found." }, 404);
  } catch (error: any) {
    console.warn("Article lookup unavailable:", error?.code);
    return respond({ error: "Article lookup is temporarily unavailable. Please retry." }, 503);
  }
}

export async function PATCH(req: NextRequest, { params }: Context) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) return respond({ error: "Only database article IDs can be edited." }, 400);
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return respond({ error: "Send JSON article changes." }, 415);
    const text = await readBoundedRequestText(req, 50_000);
    if (text === null) return respond({ error: "Article is too large." }, 413);
    let body: unknown;
    try { body = JSON.parse(text); } catch { return respond({ error: "Invalid article changes." }, 400); }
    const parsed = updateNewsSchema.safeParse(body);
    if (!parsed.success) return respond({ error: parsed.error.issues[0]?.message || "Invalid article changes." }, 400);
    const article = await new NewsService(ctx.admin).updateArticle(id, parsed.data);
    revalidatePath("/sitemap.xml");
    return respond({ success: true, article });
  } catch (error: any) {
    console.warn("Article update unavailable:", error?.code);
    if (error?.message === "Article not found.") return respond({ error: "Article not found." }, 404);
    return respond({ error: "Could not update this article. Please refresh before retrying." }, 503);
  }
}

export async function DELETE(_req: NextRequest, { params }: Context) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) return respond({ error: "Only database article IDs can be deleted." }, 400);
    await new NewsService(ctx.admin).deleteArticle(id);
    revalidatePath("/sitemap.xml");
    return respond({ success: true, message: "Database article removed. A built-in guide with the same slug may reappear." });
  } catch (error: any) {
    console.warn("Article deletion unavailable:", error?.code);
    if (error?.message === "Article not found.") return respond({ error: "Article not found." }, 404);
    return respond({ error: "Could not delete this article. Please refresh before retrying." }, 503);
  }
}

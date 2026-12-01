import { EDITORIAL_GUIDES, resolveRealArticlePhoto } from "@/lib/data/editorialGuides";
import { isContentDateReached, isValidNewsIdentifier, safeUpdatedAt } from "@/lib/news/publishing";
import { randomBytes } from "node:crypto";
import { NewsArticle, NewsCategory } from "@/types/database";
import { SupabaseClient } from "@supabase/supabase-js";

function normalizeArticlePhoto(article: NewsArticle, now: Date): NewsArticle {
  return {
    ...article,
    updated_at: safeUpdatedAt(article.created_at, article.updated_at, now),
    cover_image_url: resolveRealArticlePhoto(
      article.slug,
      article.category,
      article.cover_image_url
    ),
  };
}

export class NewsService {
  constructor(private supabase: SupabaseClient) {}

  /**
   * Fetch all published news & editorial guides, merging live database bulletins
   * with evergreen platform & eFootball reference guides (deduplicated by slug).
   */
  async getPublishedArticles(category?: string): Promise<NewsArticle[]> {
    let dbArticles: NewsArticle[] = [];
    const now = new Date();
    const publishCutoff = now.toISOString();

    // Supabase limits reads to 1,000 rows by default. Paginate with a stable
    // tie-breaker; missing configuration and query errors must not silently
    // turn the published archive into only the bundled guide set.
    const pageSize = 200;
    for (let offset = 0; offset < 10_000; offset += pageSize) {
      const { data, error } = await this.supabase.from("news_articles").select("*")
        .eq("is_published", true).lte("created_at", publishCutoff)
        .order("is_pinned", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, offset + pageSize - 1);
      // Resolve overrides across categories before filtering. Otherwise an
      // override moved to another category resurrects the original there.
      if (error || !Array.isArray(data)) throw new Error("News database is unavailable. Retry before treating the archive as complete.");
      dbArticles.push(...(data as NewsArticle[]).filter((article) =>
        article.is_published && isContentDateReached(article.created_at, now)));
      if (data.length < pageSize) break;
      if (offset + pageSize === 10_000) {
        const probe = await this.supabase.from("news_articles").select("id")
          .eq("is_published", true).lte("created_at", publishCutoff)
          .order("is_pinned", { ascending: false })
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(10_000, 10_000);
        if (probe.error || !Array.isArray(probe.data)) throw new Error("News archive is unavailable at the capacity boundary.");
        if (probe.data.length) throw new Error("News archive exceeds its safe page limit.");
      }
    }

    const seenSlugs = new Set(dbArticles.map((a) => a.slug.toLowerCase()));
    const staticGuides = EDITORIAL_GUIDES.filter((g) => {
      if (!g.is_published || !isContentDateReached(g.created_at, now)) return false;
      return !seenSlugs.has(g.slug.toLowerCase());
    });

    const combined = [...dbArticles, ...staticGuides].filter((article) =>
      !category || category === "all" || article.category === category);
    combined.sort((a, b) => {
      if (Boolean(a.is_pinned) !== Boolean(b.is_pinned)) {
        return a.is_pinned ? -1 : 1;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

    return combined.map((article) => normalizeArticlePhoto(article, now));
  }

  /**
   * Fetch an article by slug or ID. Fall back to a built-in guide only when
   * the database lookup succeeds and has no published override; an outage
   * is an error, not a fabricated 404 or a stale archived article.
   */
  async getArticleBySlug(identifier: string): Promise<NewsArticle | null> {
    if (!identifier) return null;
    const now = new Date();
    // Next already decodes route params. Decoding here a second time lets an
    // encoded slash or malformed percent escape bypass exact-slug matching.
    const clean = identifier.trim();
    if (!isValidNewsIdentifier(clean)) return null;
    const cleanLower = clean.toLowerCase();

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean);
    const query = this.supabase.from("news_articles").select("*");
    const { data, error } = await (isUuid ? query.eq("id", clean) : query.eq("slug", clean)).maybeSingle();
    if (error) throw new Error("News database is unavailable. Retry the article lookup.");
    if (data) {
      const article = data as NewsArticle;
      if (article.is_published && isContentDateReached(article.created_at, now)) {
        return normalizeArticlePhoto(article, now);
      }
      // An unpublished override must not hide the existing built-in guide.
      // Unpublished database UUIDs never resolve publicly.
      if (isUuid) return null;
    }

    const staticMatch = EDITORIAL_GUIDES.find(
      (g) =>
        g.is_published &&
        isContentDateReached(g.created_at, now) &&
        (g.slug.toLowerCase() === cleanLower || g.id.toLowerCase() === cleanLower)
    );

    return staticMatch ? normalizeArticlePhoto(staticMatch, now) : null;
  }

  /** Record one page render, not a metadata/API lookup. Atomic DB update
   * prevents concurrent views overwriting each other's counters. Analytics
   * failure is non-blocking and never changes article availability.
   */
  async recordView(articleId: string): Promise<void> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(articleId)) return;
    try {
      const { error } = await this.supabase.rpc("record_news_article_view", { p_article_id: articleId });
      if (error) console.warn("News view count unavailable:", error.code);
    } catch {
      console.warn("News view count unavailable");
    }
  }

  /**
   * Fetch related guides for internal linking on article detail pages.
   */
  async getRelatedArticles(
    excludeSlug: string,
    preferredCategory?: string,
    limit = 3
  ): Promise<NewsArticle[]> {
    const all = await this.getPublishedArticles();
    const candidates = all.filter(
      (a) => a.slug.toLowerCase() !== excludeSlug.toLowerCase()
    );
    const sameCategory = preferredCategory
      ? candidates.filter((a) => a.category === preferredCategory)
      : [];
    const others = preferredCategory
      ? candidates.filter((a) => a.category !== preferredCategory)
      : candidates;

    return [...sameCategory, ...others].slice(0, limit);
  }

  /** Private editorial library includes unpublished database drafts while the
   * public archive never does. Only call behind the admin authorization gate.
   */
  async getAdminArticles(): Promise<NewsArticle[]> {
    const now = new Date();
    const rows: NewsArticle[] = [];
    for (let offset = 0; offset < 10_000; offset += 200) {
      const { data, error } = await this.supabase.from("news_articles").select("*")
        .order("created_at", { ascending: false }).order("id", { ascending: false })
        .range(offset, offset + 199);
      if (error || !Array.isArray(data)) throw new Error("Editorial library is unavailable.");
      rows.push(...data as NewsArticle[]);
      if (data.length < 200) break;
      if (offset + 200 === 10_000) {
        const probe = await this.supabase.from("news_articles").select("id")
          .order("created_at", { ascending: false }).order("id", { ascending: false })
          .range(10_000, 10_000);
        if (probe.error || !Array.isArray(probe.data)) throw new Error("Editorial library is unavailable at the capacity boundary.");
        if (probe.data.length) throw new Error("Editorial library exceeds its page limit.");
      }
    }
    const seen = new Set(rows.filter((article) => article.is_published && isContentDateReached(article.created_at, now))
      .map((article) => article.slug.toLowerCase()));
    const guides = EDITORIAL_GUIDES.filter((guide) => !seen.has(guide.slug.toLowerCase()));
    return [...rows, ...guides].sort((a, b) =>
      Date.parse(b.created_at) - Date.parse(a.created_at)).map((article) => normalizeArticlePhoto(article, now));
  }

  /**
   * Create a news article and optionally broadcast notification to all users
   */
  async createArticle(
    payload: {
      title: string;
      category: NewsCategory;
      summary: string;
      content: string;
      cover_image_url?: string;
      author_name?: string;
      is_pinned?: boolean;
      is_published?: boolean;
      sourceGuideSlug?: string;
      broadcastNotification?: boolean;
    },
    authorId?: string
  ): Promise<{ article: NewsArticle; broadcast: { status: "not_requested" | "sent" | "partial" | "unavailable"; queued: number; eligible: number } }> {
    const builtIn = payload.sourceGuideSlug
      ? EDITORIAL_GUIDES.find((guide) => guide.slug === payload.sourceGuideSlug)
      : null;
    if (payload.sourceGuideSlug && !builtIn) throw new Error("Only a built-in guide can be overridden.");
    const titlePart = payload.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "editorial";
    const slug = builtIn?.slug || `${titlePart}-${randomBytes(4).toString("hex")}`;
    if (!slug || (payload.broadcastNotification && payload.is_published === false)) {
      throw new Error("Publish an article before sending a community notice.");
    }

    const { data, error } = await this.supabase
      .from("news_articles")
      .insert({
        title: payload.title,
        slug,
        category: payload.category,
        summary: payload.summary,
        content: payload.content,
        cover_image_url: payload.cover_image_url || null,
        author_id: authorId || null,
        author_name: payload.author_name || "eFootballMarket Support",
        is_pinned: Boolean(payload.is_pinned),
        is_published: payload.is_published !== false,
      })
      .select()
      .single();

    if (error || !data) {
      if (error?.code === "23505" && builtIn) throw new Error("Guide override already exists.");
      throw new Error("Could not save this article.");
    }

    const article = data as NewsArticle;
    const broadcast: { status: "not_requested" | "sent" | "partial" | "unavailable"; queued: number; eligible: number } =
      { status: "not_requested", queued: 0, eligible: 0 };
    if (payload.broadcastNotification) {
      broadcast.status = "unavailable";
      try {
        const countResult = await this.supabase.from("profiles")
          .select("id", { count: "exact", head: true })
          .is("deleted_at", null).eq("is_suspended", false);
        if (countResult.error || countResult.count === null) throw new Error("Could not count newsletter recipients.");
        broadcast.eligible = countResult.count;
        if (broadcast.eligible > 10_000) throw new Error("Broadcast audience exceeds the safe batch limit.");
        for (let offset = 0; offset < broadcast.eligible; offset += 200) {
          const { data: profiles, error: readError } = await this.supabase.from("profiles")
            .select("id").is("deleted_at", null).eq("is_suspended", false)
            .order("id", { ascending: true }).range(offset, offset + 199);
          if (readError || !profiles?.length) throw new Error("Could not read all newsletter recipients.");
          const notifications = profiles.map((profile: any) => ({
            recipient_id: profile.id,
            type: payload.category === "scammer_alert" ? "scammer_alert" : "news_broadcast",
            title: `${payload.category === "scammer_alert" ? "SAFETY ALERT" : "NEW GUIDE"}: ${payload.title}`.slice(0, 180),
            message: payload.summary.slice(0, 110), action_url: `/news/${slug}`, is_read: false,
          }));
          const { error: insertError } = await this.supabase.from("notifications").insert(notifications);
          if (insertError) throw new Error("Could not record a newsletter batch.");
          broadcast.queued += notifications.length;
        }
        broadcast.status = broadcast.queued === broadcast.eligible ? "sent" : "partial";
      } catch (error) {
        console.warn("News broadcast incomplete:", error instanceof Error ? error.message : "unknown");
        broadcast.status = broadcast.queued > 0 ? "partial" : "unavailable";
      }
    }
    return { article, broadcast };
  }

  /**
   * Update an article
   */
  async updateArticle(
    idOrSlug: string,
    payload: Partial<Omit<NewsArticle, "id" | "created_at">>
  ): Promise<NewsArticle> {
    const clean = idOrSlug.trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)) {
      throw new Error("Only a database article ID can be edited.");
    }
    const { data, error } = await this.supabase.from("news_articles")
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq("id", clean).select().maybeSingle();
    if (error) throw new Error("Could not update this article.");
    if (!data) throw new Error("Article not found.");
    return data as NewsArticle;
  }

  /**
   * Delete an article
   */
  async deleteArticle(idOrSlug: string): Promise<void> {
    const clean = idOrSlug.trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)) {
      throw new Error("Only a database article ID can be deleted.");
    }
    const { data, error } = await this.supabase.from("news_articles")
      .delete().eq("id", clean).select("id").maybeSingle();
    if (error) throw new Error("Could not delete this article.");
    if (!data) throw new Error("Article not found.");
  }
}

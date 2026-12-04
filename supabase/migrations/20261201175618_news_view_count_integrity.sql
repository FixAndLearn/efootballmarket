-- Exact page-render views only. Metadata/API lookups are read-only; concurrent
-- requests increment atomically instead of overwriting a stale views_count.
BEGIN;
CREATE OR REPLACE FUNCTION public.record_news_article_view(p_article_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $function$
  UPDATE public.news_articles SET views_count = views_count + 1
   WHERE id = p_article_id AND is_published = true AND created_at <= now();
$function$;
REVOKE ALL ON FUNCTION public.record_news_article_view(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_news_article_view(uuid) TO service_role;
COMMIT;

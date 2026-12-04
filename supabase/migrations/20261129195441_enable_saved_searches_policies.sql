-- Enable authenticated CRUD + owner-only RLS policies for public.saved_searches

REVOKE ALL ON TABLE public.saved_searches FROM anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.saved_searches TO authenticated;

ALTER TABLE public.saved_searches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "saved_searches_select_own" ON public.saved_searches;
CREATE POLICY "saved_searches_select_own"
  ON public.saved_searches
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "saved_searches_insert_own" ON public.saved_searches;
CREATE POLICY "saved_searches_insert_own"
  ON public.saved_searches
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "saved_searches_delete_own" ON public.saved_searches;
CREATE POLICY "saved_searches_delete_own"
  ON public.saved_searches
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_saved_searches_user_created
  ON public.saved_searches (user_id, created_at DESC);

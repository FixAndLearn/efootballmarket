-- Migration: 20261129_security_and_integrity_hardening
-- Description:
--   1. Synchronize user_roles with profiles.role and ensure handle_new_user() creates default 'buyer' role.
--   2. Harden search_path on security/trigger functions (is_admin, is_admin_user, handle_new_user,
--      escrow_matches_order, immutable_text_array_join, set_updated_at, sync_listing_offers_columns).
--   3. Harden protect_sensitive_profile_fields() to run BEFORE INSERT OR UPDATE and guard tier/recall fields.
--   4. Fix conversation_members RLS and add public.messages to supabase_realtime publication.
--   5. Tighten overlapping/permissive RLS policies on listings, account_deliveries, tournaments,
--      tournament_participants, news_articles, and seller_withdrawals; add protect_sensitive_listing_fields().
--   6. Revoke excess anon/authenticated table grants (including TRUNCATE/REFERENCES/TRIGGER/anon writes)
--      while preserving restricted column-level SELECT grants on profiles, reviews, and tournament_participants.
--   7. Add covering indexes for all 37 unindexed foreign keys.

-- 1. Backfill missing user_roles rows and sync admin/super_admin roles
INSERT INTO public.user_roles (user_id, role_id)
SELECT p.id, 'buyer'
FROM public.profiles p
WHERE NOT EXISTS (
  SELECT 1 FROM public.user_roles ur WHERE ur.user_id = p.id
)
ON CONFLICT (user_id, role_id) DO NOTHING;

INSERT INTO public.user_roles (user_id, role_id)
SELECT p.id, p.role
FROM public.profiles p
WHERE p.role IN ('admin', 'super_admin')
ON CONFLICT (user_id, role_id) DO NOTHING;

DROP POLICY IF EXISTS "Users can view own roles" ON public.user_roles;
CREATE POLICY "Users can view own roles"
  ON public.user_roles
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 2. Harden functions & search_path
CREATE OR REPLACE FUNCTION public.is_admin_user()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN (
    NOT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_suspended = TRUE
    )
    AND (
      EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = auth.uid() AND ur.role_id IN ('admin', 'super_admin')
      )
      OR EXISTS (
        SELECT 1 FROM auth.users u
        WHERE u.id = auth.uid()
          AND lower(u.email) IN ('brianokibo@gmail.com')
      )
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'pg_temp'
AS $function$
BEGIN
  RETURN public.is_admin_user();
END;
$function$;

CREATE OR REPLACE FUNCTION public.escrow_matches_order(
  p_net_amount numeric,
  p_initial_release_amount numeric,
  p_held_amount numeric,
  p_seller_net_amount numeric
)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT coalesce(p_initial_release_amount, 0)
       + coalesce(p_held_amount, p_net_amount)
       = coalesce(p_seller_net_amount, 0);
$function$;

CREATE OR REPLACE FUNCTION public.immutable_text_array_join(arr text[])
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT COALESCE(array_to_string(arr, ' '), '');
$function$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_listing_offers_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.offered_price := COALESCE(NEW.offered_price, NEW.offer_amount, 0);
  NEW.offer_amount := COALESCE(NEW.offer_amount, NEW.offered_price, 0);
  NEW.counter_price := COALESCE(NEW.counter_price, NEW.counter_amount);
  NEW.counter_amount := COALESCE(NEW.counter_amount, NEW.counter_price);
  NEW.note := COALESCE(NEW.note, NEW.message);
  NEW.message := COALESCE(NEW.message, NEW.note);
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_raw_username TEXT;
  v_username TEXT;
  v_clean_id TEXT;
BEGIN
  PERFORM set_config('app.internal_ledger_op', 'true', true);
  v_clean_id := substr(replace(NEW.id::text, '-', ''), 1, 6);

  v_raw_username := regexp_replace(
    lower(COALESCE(
      NULLIF(btrim(NEW.raw_user_meta_data->>'username'), ''),
      NULLIF(btrim(NEW.raw_user_meta_data->>'user_name'), ''),
      NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
      'trader_' || v_clean_id
    )),
    '[^a-z0-9_-]', '', 'g'
  );

  IF length(v_raw_username) < 3 THEN
    v_raw_username := 'trader_' || v_clean_id;
  END IF;
  v_raw_username := left(v_raw_username, 24);

  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE lower(username) = lower(v_raw_username) AND id <> NEW.id
  ) THEN
    v_username := left(v_raw_username, 17) || '_' || v_clean_id;
  ELSE
    v_username := v_raw_username;
  END IF;

  IF lower(v_username) = ANY (ARRAY[
       'admin','administrator','support','help','helpdesk','escrow',
       'efootballmarket','efm','official','staff','team','moderator','mod',
       'system','root','owner','seller','buyer','payments','billing',
       'security','verify','verified','dispute','customer','service',
       'customercare','marketplace']) THEN
    v_username := 'trader_' || v_clean_id;
  END IF;

  BEGIN
    INSERT INTO public.profiles (
      id, username, first_name, last_name, phone_number, country, email, role
    )
    VALUES (
      NEW.id,
      v_username,
      COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'first_name'), ''), NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(COALESCE(NEW.email, 'Trader'), '@', 1), 'Trader'),
      COALESCE(NEW.raw_user_meta_data->>'last_name', ''),
      COALESCE(NEW.raw_user_meta_data->>'phone_number', ''),
      'KEN',
      NEW.email,
      'user'
    )
    ON CONFLICT (id) DO UPDATE
    SET email = COALESCE(EXCLUDED.email, public.profiles.email);
  EXCEPTION WHEN unique_violation THEN
    INSERT INTO public.profiles (
      id, username, first_name, last_name, phone_number, country, email, role
    )
    VALUES (
      NEW.id,
      'trader_' || substr(replace(NEW.id::text, '-', ''), 1, 10),
      COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'first_name'), ''), 'Trader'),
      COALESCE(NEW.raw_user_meta_data->>'last_name', ''),
      COALESCE(NEW.raw_user_meta_data->>'phone_number', ''),
      'KEN',
      NEW.email,
      'user'
    )
    ON CONFLICT (id) DO NOTHING;
  END;

  INSERT INTO public.user_roles (user_id, role_id)
  VALUES (NEW.id, 'buyer')
  ON CONFLICT (user_id, role_id) DO NOTHING;

  RETURN NEW;
END;
$function$;

-- 3. Harden profiles trigger on BEFORE INSERT OR UPDATE
CREATE OR REPLACE FUNCTION public.protect_sensitive_profile_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_jwt_role text := coalesce(auth.role(), '');
BEGIN
  IF v_jwt_role = 'service_role'
     OR (v_jwt_role = '' AND session_user IN ('postgres', 'supabase_admin', 'supabase_auth_admin')) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.role := 'user';
    NEW.available_balance := 0.00;
    NEW.escrow_balance := 0.00;
    NEW.is_verified_seller := false;
    NEW.seller_rating := 0.00;
    NEW.total_reviews_count := 0;
    NEW.completed_sales_count := 0;
    NEW.is_suspended := false;
    NEW.seller_tier := 'new';
    NEW.seller_tier_updated_at := NULL;
    NEW.recall_claims_count := 0;
    NEW.confirmed_recall_count := 0;
    RETURN NEW;
  END IF;

  IF public.is_admin_user() THEN
    IF NEW.available_balance IS DISTINCT FROM OLD.available_balance
       OR NEW.escrow_balance IS DISTINCT FROM OLD.escrow_balance THEN
      RAISE EXCEPTION 'Wallet balances must be changed through an authorized money-action RPC.';
    END IF;
    RETURN NEW;
  END IF;

  NEW.role := OLD.role;
  NEW.available_balance := OLD.available_balance;
  NEW.escrow_balance := OLD.escrow_balance;
  NEW.is_verified_seller := OLD.is_verified_seller;
  NEW.seller_rating := OLD.seller_rating;
  NEW.total_reviews_count := OLD.total_reviews_count;
  NEW.completed_sales_count := OLD.completed_sales_count;
  NEW.is_suspended := OLD.is_suspended;
  NEW.seller_tier := OLD.seller_tier;
  NEW.seller_tier_updated_at := OLD.seller_tier_updated_at;
  NEW.recall_claims_count := OLD.recall_claims_count;
  NEW.confirmed_recall_count := OLD.confirmed_recall_count;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_protect_profile_sensitive_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_sensitive_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_sensitive_profile_fields();

-- 4. Fix conversation_members RLS & Realtime on messages
DROP POLICY IF EXISTS "Users can view own conversation memberships" ON public.conversation_members;
CREATE POLICY "Users can view own conversation memberships"
  ON public.conversation_members
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;
END $$;

-- 5. Tighten RLS policies & add listing sensitive-field guard trigger
CREATE OR REPLACE FUNCTION public.protect_sensitive_listing_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_jwt_role text := coalesce(auth.role(), '');
BEGIN
  IF v_jwt_role = 'service_role'
     OR (v_jwt_role = '' AND session_user IN ('postgres', 'supabase_admin')) THEN
    RETURN NEW;
  END IF;

  IF public.is_admin_user() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.is_featured := false;
    NEW.verification_status := 'unverified';
    NEW.verified_at := NULL;
    NEW.verified_strength := NULL;
    NEW.verification_notes := NULL;
    NEW.reserved_order_id := NULL;
    NEW.reserved_until := NULL;
    NEW.favorites_count := 0;
    NEW.views_count := 0;
    IF NEW.status NOT IN ('draft', 'pending_review', 'published') THEN
      NEW.status := 'pending_review';
    END IF;
    RETURN NEW;
  END IF;

  NEW.seller_id := OLD.seller_id;
  NEW.is_featured := OLD.is_featured;
  NEW.verification_status := OLD.verification_status;
  NEW.verified_at := OLD.verified_at;
  NEW.verified_strength := OLD.verified_strength;
  NEW.verification_notes := OLD.verification_notes;
  NEW.reserved_order_id := OLD.reserved_order_id;
  NEW.reserved_until := OLD.reserved_until;
  NEW.favorites_count := OLD.favorites_count;
  NEW.views_count := OLD.views_count;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('in_escrow', 'sold') THEN
      RAISE EXCEPTION 'Escrow or sold listings cannot change status directly.';
    END IF;
    IF NEW.status IN ('in_escrow', 'sold') THEN
      RAISE EXCEPTION 'Listings can enter escrow or sold only through checkout settlement.';
    END IF;
    IF OLD.status = 'pending_review' AND NEW.status = 'published' THEN
      RAISE EXCEPTION 'Pending review listings cannot be self-published.';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_protect_listing_sensitive_fields ON public.listings;
CREATE TRIGGER trg_protect_listing_sensitive_fields
  BEFORE INSERT OR UPDATE ON public.listings
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_sensitive_listing_fields();

DROP POLICY IF EXISTS "Admins have full CRUD access" ON public.listings;
DROP POLICY IF EXISTS "Published or party listings viewable" ON public.listings;
DROP POLICY IF EXISTS "Sellers can insert their own listings" ON public.listings;
DROP POLICY IF EXISTS "Sellers can manage own listings" ON public.listings;
DROP POLICY IF EXISTS "Sellers can update their own listings" ON public.listings;
DROP POLICY IF EXISTS "Sellers can view own listings of any status" ON public.listings;
DROP POLICY IF EXISTS "Sellers manage own listings" ON public.listings;
DROP POLICY IF EXISTS "Sellers can insert own listings" ON public.listings;
DROP POLICY IF EXISTS "Sellers and admins can update listings" ON public.listings;
DROP POLICY IF EXISTS "Admins can delete non-escrow listings" ON public.listings;

CREATE POLICY "Published or party listings viewable"
  ON public.listings
  FOR SELECT
  TO public
  USING (
    ((status)::text = 'published'::text AND deleted_at IS NULL)
    OR (auth.uid() IS NOT NULL AND seller_id = auth.uid())
    OR (auth.uid() IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.listing_id = listings.id
        AND (o.buyer_id = auth.uid() OR o.seller_id = auth.uid())
    ))
    OR public.is_admin_user()
  );

CREATE POLICY "Sellers can insert own listings"
  ON public.listings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = seller_id
    AND (status)::text IN ('draft', 'pending_review', 'published')
  );

CREATE POLICY "Sellers and admins can update listings"
  ON public.listings
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = seller_id OR public.is_admin_user())
  WITH CHECK (auth.uid() = seller_id OR public.is_admin_user());

CREATE POLICY "Admins can delete non-escrow listings"
  ON public.listings
  FOR DELETE
  TO authenticated
  USING (public.is_admin_user() AND (status)::text NOT IN ('in_escrow', 'sold'));

-- account_deliveries
DROP POLICY IF EXISTS "Account credentials strictly visible to order parties" ON public.account_deliveries;
DROP POLICY IF EXISTS "Order parties can update deliveries" ON public.account_deliveries;
DROP POLICY IF EXISTS "Sellers can insert credentials" ON public.account_deliveries;
DROP POLICY IF EXISTS "Sellers can update active delivery credentials" ON public.account_deliveries;

CREATE POLICY "Account credentials strictly visible to order parties"
  ON public.account_deliveries
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders
      WHERE orders.id = account_deliveries.order_id
        AND (orders.buyer_id = auth.uid() OR orders.seller_id = auth.uid())
    )
    OR public.is_admin_user()
  );

CREATE POLICY "Sellers can insert credentials"
  ON public.account_deliveries
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.orders
      WHERE orders.id = account_deliveries.order_id
        AND orders.seller_id = auth.uid()
        AND (orders.status)::text IN ('escrow_locked', 'seller_delivered')
    )
    OR public.is_admin_user()
  );

CREATE POLICY "Sellers can update active delivery credentials"
  ON public.account_deliveries
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders
      WHERE orders.id = account_deliveries.order_id
        AND orders.seller_id = auth.uid()
        AND (orders.status)::text IN ('escrow_locked', 'seller_delivered')
    )
    OR public.is_admin_user()
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.orders
      WHERE orders.id = account_deliveries.order_id
        AND orders.seller_id = auth.uid()
        AND (orders.status)::text IN ('escrow_locked', 'seller_delivered')
    )
    OR public.is_admin_user()
  );

-- tournaments
DROP POLICY IF EXISTS "Authenticated users can create tournaments" ON public.tournaments;
CREATE POLICY "Authenticated users can create tournaments"
  ON public.tournaments
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND created_by = auth.uid());

-- tournament_participants
DROP POLICY IF EXISTS "Moderators and admins can manage participants" ON public.tournament_participants;
DROP POLICY IF EXISTS "Admins can manage tournament participants" ON public.tournament_participants;
CREATE POLICY "Admins can manage tournament participants"
  ON public.tournament_participants
  FOR ALL
  TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());

-- news_articles
DROP POLICY IF EXISTS "Admins can manage news" ON public.news_articles;
CREATE POLICY "Admins can manage news"
  ON public.news_articles
  FOR ALL
  TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());

-- seller_withdrawals
DROP POLICY IF EXISTS "Sellers and admins can view withdrawals" ON public.seller_withdrawals;
DROP POLICY IF EXISTS "Sellers can view own withdrawals" ON public.seller_withdrawals;
CREATE POLICY "Sellers and admins can view withdrawals"
  ON public.seller_withdrawals
  FOR SELECT
  TO authenticated
  USING (auth.uid() = seller_id OR public.is_admin_user());

-- 6. Revoke excess anon / authenticated table privileges (preserving column-level grants)
REVOKE INSERT, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON public.profiles FROM anon, authenticated;
REVOKE UPDATE ON public.profiles FROM anon;
REVOKE INSERT ON public.reviews FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON public.reviews FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON public.tournament_participants FROM anon, authenticated;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.relname AS tbl
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relname NOT IN ('profiles', 'reviews', 'tournament_participants')
  LOOP
    EXECUTE format(
      'REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.%I FROM anon, authenticated',
      r.tbl
    );
  END LOOP;
END $$;

REVOKE ALL ON TABLE
  public.account_deliveries,
  public.account_recall_claims,
  public.audit_logs,
  public.availability_pings,
  public.conversation_members,
  public.conversations,
  public.disputes,
  public.escrow_accounts,
  public.favorites,
  public.listing_offers,
  public.messages,
  public.notifications,
  public.orders,
  public.reports,
  public.saved_searches,
  public.seller_withdrawals,
  public.tournament_payments,
  public.user_roles,
  public.wanted_requests
FROM anon;

REVOKE INSERT, UPDATE, DELETE ON TABLE
  public.listings,
  public.listing_images,
  public.news_articles,
  public.roles,
  public.scammer_reports,
  public.tournament_matches,
  public.tournaments
FROM anon;

REVOKE INSERT, UPDATE, DELETE ON TABLE
  public.account_recall_claims,
  public.audit_logs,
  public.conversation_members,
  public.conversations,
  public.disputes,
  public.escrow_accounts,
  public.orders,
  public.reports,
  public.roles,
  public.saved_searches,
  public.scammer_reports,
  public.seller_withdrawals,
  public.user_roles,
  public.wanted_requests
FROM authenticated;

REVOKE DELETE ON TABLE
  public.account_deliveries,
  public.listings
FROM authenticated;

REVOKE INSERT, DELETE ON TABLE
  public.availability_pings,
  public.listing_offers,
  public.notifications
FROM authenticated;

REVOKE UPDATE ON TABLE
  public.favorites
FROM authenticated;

REVOKE UPDATE, DELETE ON TABLE
  public.messages,
  public.tournament_payments
FROM authenticated;

-- 7. Covering indexes for all 37 unindexed foreign keys
CREATE INDEX IF NOT EXISTS idx_account_recall_claims_resolved_by ON public.account_recall_claims (resolved_by);
CREATE INDEX IF NOT EXISTS idx_availability_pings_buyer_id ON public.availability_pings (buyer_id);
CREATE INDEX IF NOT EXISTS idx_conversation_members_user_id ON public.conversation_members (user_id);
CREATE INDEX IF NOT EXISTS idx_conversations_order_id ON public.conversations (order_id);
CREATE INDEX IF NOT EXISTS idx_dispute_evidence_dispute_id ON public.dispute_evidence (dispute_id);
CREATE INDEX IF NOT EXISTS idx_dispute_evidence_uploaded_by ON public.dispute_evidence (uploaded_by);
CREATE INDEX IF NOT EXISTS idx_disputes_assigned_to ON public.disputes (assigned_to);
CREATE INDEX IF NOT EXISTS idx_disputes_opened_by ON public.disputes (opened_by);
CREATE INDEX IF NOT EXISTS idx_escrow_transactions_performed_by ON public.escrow_transactions (performed_by);
CREATE INDEX IF NOT EXISTS idx_listing_credentials_seller_id ON public.listing_credentials (seller_id);
CREATE INDEX IF NOT EXISTS idx_listing_fingerprints_seller_id ON public.listing_fingerprints (seller_id);
CREATE INDEX IF NOT EXISTS idx_login_history_user_id ON public.login_history (user_id);
CREATE INDEX IF NOT EXISTS idx_messages_sender_id ON public.messages (sender_id);
CREATE INDEX IF NOT EXISTS idx_news_articles_author_id ON public.news_articles (author_id);
CREATE INDEX IF NOT EXISTS idx_payment_receipts_issued_to ON public.payment_receipts (issued_to);
CREATE INDEX IF NOT EXISTS idx_reports_reporter_id ON public.reports (reporter_id);
CREATE INDEX IF NOT EXISTS idx_reports_reviewed_by ON public.reports (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_reviews_reviewer_id ON public.reviews (reviewer_id);
CREATE INDEX IF NOT EXISTS idx_saved_searches_user_id ON public.saved_searches (user_id);
CREATE INDEX IF NOT EXISTS idx_scammer_reports_reviewed_by ON public.scammer_reports (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_seller_verification_requests_reviewed_by ON public.seller_verification_requests (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_seller_verifications_reviewed_by ON public.seller_verifications (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_seller_verifications_seller_id ON public.seller_verifications (seller_id);
CREATE INDEX IF NOT EXISTS idx_seller_withdrawals_reviewed_by ON public.seller_withdrawals (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_system_settings_updated_by ON public.system_settings (updated_by);
CREATE INDEX IF NOT EXISTS idx_tournament_matches_next_match_id ON public.tournament_matches (next_match_id);
CREATE INDEX IF NOT EXISTS idx_tournament_matches_player1_user_id ON public.tournament_matches (player1_user_id);
CREATE INDEX IF NOT EXISTS idx_tournament_matches_player2_user_id ON public.tournament_matches (player2_user_id);
CREATE INDEX IF NOT EXISTS idx_tournament_matches_winner_user_id ON public.tournament_matches (winner_user_id);
CREATE INDEX IF NOT EXISTS idx_tournament_payments_user_id ON public.tournament_payments (user_id);
CREATE INDEX IF NOT EXISTS idx_tournaments_created_by ON public.tournaments (created_by);
CREATE INDEX IF NOT EXISTS idx_tournaments_winner_user_id ON public.tournaments (winner_user_id);
CREATE INDEX IF NOT EXISTS idx_user_invitations_inviter_id ON public.user_invitations (inviter_id);
CREATE INDEX IF NOT EXISTS idx_user_invitations_joined_user_id ON public.user_invitations (joined_user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role_id ON public.user_roles (role_id);
CREATE INDEX IF NOT EXISTS idx_wanted_requests_user_id ON public.wanted_requests (user_id);
CREATE INDEX IF NOT EXISTS idx_whatsapp_channel_post_queue_created_by ON public.whatsapp_channel_post_queue (created_by);

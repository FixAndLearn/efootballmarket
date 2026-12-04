-- Security, RLS, column privacy, storage isolation, and system_settings RPC integration fixes
BEGIN;

-- 1. Revoke direct SELECT on whistleblower contact and buyer phone from anon/authenticated
REVOKE SELECT (reporter_contact) ON TABLE public.scammer_reports FROM anon, authenticated;
REVOKE SELECT (buyer_phone) ON TABLE public.wanted_requests FROM anon, authenticated;

-- 2. Lock down listings INSERT moderation bypass (non-admins can only insert draft or pending_review)
DROP POLICY IF EXISTS "Sellers can insert own listings" ON public.listings;
CREATE POLICY "Sellers can insert own listings"
  ON public.listings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (auth.uid() = seller_id AND status::text IN ('draft', 'pending_review'))
    OR public.is_admin_user()
  );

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
    IF NEW.status NOT IN ('draft', 'pending_review') THEN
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

-- 3. Restrict direct client UPDATE/DELETE on tournaments & tournament_matches, and guard funded tournaments
DROP POLICY IF EXISTS "Hosts and admins can delete tournaments" ON public.tournaments;
DROP POLICY IF EXISTS "Hosts and admins can update tournaments" ON public.tournaments;
CREATE POLICY "Admins can update tournaments"
  ON public.tournaments
  FOR UPDATE
  TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());
CREATE POLICY "Admins can delete tournaments"
  ON public.tournaments
  FOR DELETE
  TO authenticated
  USING (public.is_admin_user());

DROP POLICY IF EXISTS "Moderators and admins can manage matches" ON public.tournament_matches;
CREATE POLICY "Admins can manage tournament matches"
  ON public.tournament_matches
  FOR ALL
  TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());

CREATE OR REPLACE FUNCTION public.guard_tournament_funded_mutations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_has_activity boolean := false;
BEGIN
  SELECT (
    coalesce(OLD.registered_count, 0) > 0
    OR EXISTS (
      SELECT 1 FROM public.tournament_participants tp
      WHERE tp.tournament_id = OLD.id
    )
    OR EXISTS (
      SELECT 1 FROM public.tournament_payments tpay
      WHERE tpay.tournament_id = OLD.id
    )
  ) INTO v_has_activity;

  IF TG_OP = 'DELETE' THEN
    IF v_has_activity THEN
      RAISE EXCEPTION 'Cannot delete tournament with participant or payment activity.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND v_has_activity THEN
    IF NEW.entry_fee_kes IS DISTINCT FROM OLD.entry_fee_kes
       OR NEW.prize_pool_kes IS DISTINCT FROM OLD.prize_pool_kes
       OR NEW.max_players IS DISTINCT FROM OLD.max_players
       OR NEW.payout_split IS DISTINCT FROM OLD.payout_split THEN
      RAISE EXCEPTION 'Tournament financial terms and capacity cannot be altered once registrations or payments exist.';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_tournament_funded_mutations ON public.tournaments;
CREATE TRIGGER trg_guard_tournament_funded_mutations
  BEFORE UPDATE OR DELETE ON public.tournaments
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_tournament_funded_mutations();

-- 4. Enforce live system_settings.min_withdrawal_amount inside request_seller_withdrawal RPC
CREATE OR REPLACE FUNCTION public.request_seller_withdrawal(
  p_seller_id uuid,
  p_amount numeric,
  p_phone_number text,
  p_request_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_existing public.seller_withdrawals%ROWTYPE;
  v_withdrawal public.seller_withdrawals%ROWTYPE;
  v_balance_after numeric;
  v_reused boolean := false;
  v_min_withdrawal numeric := 200;
  v_setting_raw text;
BEGIN
  IF p_seller_id IS NULL OR p_amount IS NULL OR p_request_key IS NULL
     OR btrim(p_request_key) = '' OR length(p_request_key) > 512 THEN
    RAISE EXCEPTION 'Seller, amount, and request key are required.';
  END IF;

  SELECT value #>> '{}' INTO v_setting_raw
  FROM public.system_settings
  WHERE key = 'min_withdrawal_amount'
  LIMIT 1;

  IF v_setting_raw IS NOT NULL AND v_setting_raw ~ '^\d+(\.\d+)?$' THEN
    v_min_withdrawal := greatest(10, least(50000, v_setting_raw::numeric));
  END IF;

  IF p_amount < v_min_withdrawal OR p_amount > 250000 THEN
    RAISE EXCEPTION 'Withdrawal amount must be between KES % and KES 250,000.', v_min_withdrawal;
  END IF;

  IF p_phone_number IS NULL OR p_phone_number !~ '^254[17][0-9]{8}$' THEN
    RAISE EXCEPTION 'A valid Kenyan M-Pesa phone number is required.';
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = p_seller_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Seller profile not found.';
  END IF;

  IF coalesce(v_profile.is_suspended, false) THEN
    RAISE EXCEPTION 'Account is suspended. Withdrawals are disabled.';
  END IF;

  SELECT * INTO v_existing
  FROM public.seller_withdrawals
  WHERE seller_id = p_seller_id
    AND request_key = p_request_key
    AND (
      created_at >= now() - interval '5 minutes'
      OR status IN ('pending', 'processing')
    )
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.amount <> p_amount OR v_existing.phone_number <> p_phone_number THEN
      RAISE EXCEPTION 'This withdrawal request key was already used with different details.';
    END IF;
    v_withdrawal := v_existing;
    v_reused := true;
    v_balance_after := coalesce(v_profile.available_balance, 0);
  ELSE
    IF coalesce(v_profile.available_balance, 0) < p_amount THEN
      RAISE EXCEPTION 'Insufficient available balance.';
    END IF;

    PERFORM set_config('app.internal_ledger_op', 'true', true);
    UPDATE public.profiles
    SET
      available_balance = coalesce(available_balance, 0) - p_amount,
      updated_at = now()
    WHERE id = p_seller_id
    RETURNING available_balance INTO v_balance_after;

    INSERT INTO public.seller_withdrawals (
      seller_id,
      amount,
      payout_method,
      phone_number,
      status,
      request_key
    ) VALUES (
      p_seller_id,
      p_amount,
      'mpesa',
      p_phone_number,
      'pending',
      p_request_key
    )
    RETURNING * INTO v_withdrawal;
  END IF;

  RETURN jsonb_build_object(
    'id', v_withdrawal.id,
    'seller_id', v_withdrawal.seller_id,
    'amount', v_withdrawal.amount,
    'payout_method', v_withdrawal.payout_method,
    'phone_number', v_withdrawal.phone_number,
    'status', v_withdrawal.status,
    'created_at', v_withdrawal.created_at,
    'updated_at', v_withdrawal.updated_at,
    'available_balance_after', v_balance_after,
    'idempotent', v_reused
  );
END;
$function$;

-- 5. Harden profiles columns (authenticated) and storage.objects (listing-images)
REVOKE SELECT (first_name, last_name, role, is_suspended) ON TABLE public.profiles FROM authenticated;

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

  IF NEW.phone_number IS DISTINCT FROM OLD.phone_number AND NEW.phone_number IS NOT NULL THEN
    NEW.phone_number := left(btrim(NEW.phone_number), 24);
    IF NEW.phone_number <> '' AND NEW.phone_number !~ '^\+?[0-9\s-]{9,20}$' THEN
      RAISE EXCEPTION 'Invalid phone number format.';
    END IF;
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

DROP POLICY IF EXISTS "Authenticated upload listing images" ON storage.objects;
CREATE POLICY "Authenticated upload own folder listing images"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'listing-images'
    AND (storage.foldername(name))[1] = (auth.uid())::text
  );

DROP POLICY IF EXISTS "Users and admins delete own listing images" ON storage.objects;
CREATE POLICY "Users and admins delete own listing images"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'listing-images'
    AND (
      (storage.foldername(name))[1] = (auth.uid())::text
      OR public.is_admin_user()
    )
  );

COMMIT;

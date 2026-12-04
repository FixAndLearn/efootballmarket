-- Operator-attested listing history clearance. A clearance never alters prior
-- orders, payments or receipts and expires after 15 minutes. It is only useful
-- to the opt-in v3 checkout below; the deployed v2 guard remains unchanged.
-- External evidence is not cryptographically verified by the database: the
-- authorized operator is responsible for checking the referenced records.
BEGIN;
CREATE TABLE public.listing_checkout_clearances_v3 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid NOT NULL,
  actor_id uuid NOT NULL, history_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON public.listing_checkout_clearances_v3(listing_id, created_at DESC, id DESC);
CREATE TABLE public.listing_checkout_authorizations_v3 (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE RESTRICT,
  listing_id uuid NOT NULL, clearance_id uuid REFERENCES public.listing_checkout_clearances_v3(id) ON DELETE RESTRICT,
  history_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.listing_checkout_clearances_v3 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listing_checkout_authorizations_v3 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.listing_checkout_clearances_v3, public.listing_checkout_authorizations_v3 FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.listing_checkout_clearances_v3, public.listing_checkout_authorizations_v3 TO service_role;

CREATE OR REPLACE FUNCTION public.lock_listing_checkout_history_v3(p_listing_id uuid, p_exclude_order uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
BEGIN
  PERFORM 1 FROM public.listings WHERE id=p_listing_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found.'; END IF;
  PERFORM o.id FROM public.orders o WHERE (o.listing_id=p_listing_id OR o.swap_buyer_listing_id=p_listing_id)
    AND (p_exclude_order IS NULL OR o.id <> p_exclude_order) ORDER BY o.id FOR UPDATE;
  PERFORM p.id FROM public.payments p JOIN public.orders o ON o.id=p.order_id
    WHERE (o.listing_id=p_listing_id OR o.swap_buyer_listing_id=p_listing_id)
      AND (p_exclude_order IS NULL OR o.id <> p_exclude_order) ORDER BY p.id FOR UPDATE OF p;
  PERFORM e.id FROM public.escrow_accounts e JOIN public.orders o ON o.id=e.order_id
    WHERE (o.listing_id=p_listing_id OR o.swap_buyer_listing_id=p_listing_id)
      AND (p_exclude_order IS NULL OR o.id <> p_exclude_order) ORDER BY e.id FOR UPDATE OF e;
END;
$function$;

-- Includes all columns, not only current statuses, so any new or edited old
-- order, attempt, escrow or evidence invalidates the decision. UTC makes the
-- serialization independent of each PostgREST connection's timezone.
CREATE OR REPLACE FUNCTION public.listing_checkout_history_hash_v3(p_listing_id uuid, p_exclude_order uuid DEFAULT NULL)
RETURNS text LANGUAGE sql SECURITY DEFINER STABLE
SET search_path TO 'pg_catalog','public','pg_temp' SET timezone TO 'UTC'
AS $function$
  SELECT encode(sha256(convert_to(jsonb_build_object(
    'orders', coalesce((SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) FROM public.orders o
      WHERE (o.listing_id=p_listing_id OR o.swap_buyer_listing_id=p_listing_id)
        AND (p_exclude_order IS NULL OR o.id<>p_exclude_order)), '[]'::jsonb),
    'payments', coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.payments p
      JOIN public.orders o ON o.id=p.order_id WHERE (o.listing_id=p_listing_id OR o.swap_buyer_listing_id=p_listing_id)
        AND (p_exclude_order IS NULL OR o.id<>p_exclude_order)), '[]'::jsonb),
    'escrows', coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM public.escrow_accounts e
      JOIN public.orders o ON o.id=e.order_id WHERE (o.listing_id=p_listing_id OR o.swap_buyer_listing_id=p_listing_id)
        AND (p_exclude_order IS NULL OR o.id<>p_exclude_order)), '[]'::jsonb),
    'receipts', coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.receipt_number) FROM public.mpesa_settlement_receipts r
      JOIN public.payments p ON p.id::text=r.entity_id AND r.source='marketplace' JOIN public.orders o ON o.id=p.order_id
      WHERE (o.listing_id=p_listing_id OR o.swap_buyer_listing_id=p_listing_id)
        AND (p_exclude_order IS NULL OR o.id<>p_exclude_order)), '[]'::jsonb),
    'observations', coalesce((SELECT jsonb_agg(to_jsonb(v) ORDER BY v.id) FROM public.listing_payment_review_observations v
      WHERE v.listing_id=p_listing_id AND (p_exclude_order IS NULL OR v.order_id<>p_exclude_order)), '[]'::jsonb)
  )::text,'UTF8')),'hex');
$function$;

CREATE OR REPLACE FUNCTION public.review_listing_checkout_clearance_v3(p_listing_id uuid, p_actor_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' SET timezone TO 'UTC'
AS $function$
DECLARE v_listing public.listings%ROWTYPE; v_order public.orders%ROWTYPE; v_payment public.payments%ROWTYPE;
  v_now timestamptz := now(); v_id uuid;
BEGIN
  IF coalesce(auth.role(),'') <> 'service_role' OR p_listing_id IS NULL OR p_actor_id IS NULL THEN RAISE EXCEPTION 'Authorized operator required.'; END IF;
  PERFORM public.lock_listing_checkout_history_v3(p_listing_id,NULL);
  SELECT * INTO v_listing FROM public.listings WHERE id=p_listing_id;
  IF v_listing.status IS DISTINCT FROM 'published' OR v_listing.deleted_at IS NOT NULL OR v_listing.reserved_order_id IS NOT NULL THEN
    RAISE EXCEPTION 'Listing is not available for review.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.orders WHERE listing_id=p_listing_id OR swap_buyer_listing_id=p_listing_id) THEN
    RAISE EXCEPTION 'A clearance is not required for a listing without history.';
  END IF;
  FOR v_order IN SELECT * FROM public.orders WHERE listing_id=p_listing_id OR swap_buyer_listing_id=p_listing_id ORDER BY id LOOP
    IF v_order.status IS DISTINCT FROM 'cancelled' OR v_order.order_type IS DISTINCT FROM 'purchase'
       OR v_order.swap_buyer_listing_id IS NOT NULL OR upper(btrim(coalesce(v_order.currency,''))) <> 'KES' THEN
      RAISE EXCEPTION 'Every prior order must be a cancelled purchase; other cases require separate resolution.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.escrow_accounts e WHERE e.order_id=v_order.id
      AND (e.escrow_state IS DISTINCT FROM 'pending' OR coalesce(e.held_amount,0) <> 0
           OR coalesce(e.initial_release_amount,0) <> 0 OR e.initial_released_at IS NOT NULL
           OR e.released_at IS NOT NULL OR e.completed_at IS NOT NULL OR e.refunded_at IS NOT NULL
           OR e.delivered_at IS NOT NULL OR e.swap_buyer_delivered_at IS NOT NULL
           OR e.swap_seller_confirmed_at IS NOT NULL OR e.swap_buyer_confirmed_at IS NOT NULL)) THEN
      RAISE EXCEPTION 'A prior escrow may contain money or a release.';
    END IF;
    -- A buyer must explicitly commit not to pay using old Till details. A
    -- statement absence alone cannot establish that a future transfer won't arrive.
    IF NOT EXISTS (SELECT 1 FROM public.listing_payment_review_observations a WHERE a.listing_id=p_listing_id AND a.order_id=v_order.id
      AND a.payment_id IS NULL AND a.evidence_source='customer_report' AND a.reported_outcome='no_future_payment'
      AND NOT EXISTS (SELECT 1 FROM public.listing_payment_review_observations newer
        WHERE newer.listing_id=a.listing_id AND newer.order_id=a.order_id
          AND newer.payment_id IS NOT DISTINCT FROM a.payment_id AND newer.evidence_source='customer_report'
          AND newer.sequence_id>a.sequence_id)
      AND a.order_state->>'digest'=encode(sha256(convert_to(to_jsonb(v_order)::text,'UTF8')),'hex')) THEN
      RAISE EXCEPTION 'Buyer confirmation is missing or stale.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.listing_payment_review_observations a WHERE a.listing_id=p_listing_id AND a.order_id=v_order.id
      AND a.payment_id IS NULL AND a.evidence_source='merchant_statement' AND a.reported_outcome='no_matching_credit'
      AND NOT EXISTS (SELECT 1 FROM public.listing_payment_review_observations newer
        WHERE newer.listing_id=a.listing_id AND newer.order_id=a.order_id
          AND newer.payment_id IS NOT DISTINCT FROM a.payment_id AND newer.evidence_source='merchant_statement'
          AND newer.sequence_id>a.sequence_id)
      AND a.coverage_start <= (v_order.created_at AT TIME ZONE 'Africa/Nairobi')::date
      AND a.coverage_end >= (v_now AT TIME ZONE 'Africa/Nairobi')::date
      AND a.created_at >= v_now - interval '24 hours'
      AND a.order_state->>'digest'=encode(sha256(convert_to(to_jsonb(v_order)::text,'UTF8')),'hex')) THEN
      RAISE EXCEPTION 'Current statement coverage is missing or stale.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.listing_payment_review_observations a WHERE a.listing_id=p_listing_id AND a.order_id=v_order.id AND a.reported_outcome='settled') THEN
      RAISE EXCEPTION 'A reported settlement requires separate resolution.';
    END IF;
    FOR v_payment IN SELECT * FROM public.payments WHERE order_id=v_order.id ORDER BY id LOOP
      IF v_payment.status='completed' OR v_payment.mpesa_receipt_number IS NOT NULL
        OR coalesce(v_payment.raw_callback->>'buyer_submitted_receipt','') <> ''
        OR coalesce(v_payment.raw_callback->>'receipt_code','') <> ''
        OR EXISTS (SELECT 1 FROM public.mpesa_settlement_receipts r WHERE r.source='marketplace' AND r.entity_id=v_payment.id::text) THEN
        RAISE EXCEPTION 'Prior payment or receipt requires separate resolution.';
      END IF;
      IF (v_payment.status='failed' AND v_payment.checkout_request_id IS NULL
              AND v_payment.merchant_request_id IS NULL AND v_payment.result_desc='Provider request was not started.'
              AND (v_payment.raw_callback IS NULL OR v_payment.raw_callback='{}'::jsonb)) IS NOT TRUE
         AND NOT EXISTS (SELECT 1 FROM public.listing_payment_review_observations a
           WHERE a.listing_id=p_listing_id AND a.order_id=v_order.id AND a.payment_id=v_payment.id
             AND a.evidence_source='provider_record' AND a.reported_outcome IN ('final_cancellation_no_charge','final_failure_no_charge')
      AND NOT EXISTS (SELECT 1 FROM public.listing_payment_review_observations newer
        WHERE newer.listing_id=a.listing_id AND newer.order_id=a.order_id
          AND newer.payment_id IS NOT DISTINCT FROM a.payment_id AND newer.evidence_source='provider_record'
          AND newer.sequence_id>a.sequence_id)
             AND a.payment_state->>'digest'=encode(sha256(convert_to(to_jsonb(v_payment)::text,'UTF8')),'hex')
             AND a.payment_state->>'status'=v_payment.status
             AND a.payment_state->>'checkout_request_id' IS NOT DISTINCT FROM v_payment.checkout_request_id
             AND a.payment_state->>'merchant_request_id' IS NOT DISTINCT FROM v_payment.merchant_request_id
             AND (a.payment_state->>'amount')::numeric IS NOT DISTINCT FROM v_payment.amount
             AND a.payment_state->>'mpesa_receipt_number' IS NOT DISTINCT FROM v_payment.mpesa_receipt_number) THEN
        RAISE EXCEPTION 'Final provider evidence is missing or stale for a prior attempt.';
      END IF;
    END LOOP;
  END LOOP;
  INSERT INTO public.listing_checkout_clearances_v3(listing_id,actor_id,history_hash,expires_at)
    VALUES (p_listing_id,p_actor_id,public.listing_checkout_history_hash_v3(p_listing_id,NULL),least(v_now+interval '15 minutes', (((v_now AT TIME ZONE 'Africa/Nairobi')::date + 1)::timestamp AT TIME ZONE 'Africa/Nairobi'))) RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

-- The caller holds the listing lock; a history-less listing remains eligible.
CREATE OR REPLACE FUNCTION public.listing_checkout_allowed_v3(p_listing_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE v_listing public.listings%ROWTYPE; v_clearance public.listing_checkout_clearances_v3%ROWTYPE;
BEGIN
  IF coalesce(auth.role(),'') <> 'service_role' THEN RAISE EXCEPTION 'Service role required.'; END IF;
  PERFORM public.lock_listing_checkout_history_v3(p_listing_id,NULL);
  SELECT * INTO v_listing FROM public.listings WHERE id=p_listing_id;
  IF v_listing.status IS DISTINCT FROM 'published' OR v_listing.deleted_at IS NOT NULL OR v_listing.reserved_order_id IS NOT NULL THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.orders WHERE listing_id=p_listing_id OR swap_buyer_listing_id=p_listing_id) THEN RETURN true; END IF;
  SELECT * INTO v_clearance FROM public.listing_checkout_clearances_v3 WHERE listing_id=p_listing_id
    ORDER BY created_at DESC,id DESC LIMIT 1;
  RETURN FOUND AND v_clearance.expires_at>now() AND v_clearance.history_hash=public.listing_checkout_history_hash_v3(p_listing_id,NULL);
END;
$function$;

REVOKE ALL ON FUNCTION public.lock_listing_checkout_history_v3(uuid,uuid), public.listing_checkout_history_hash_v3(uuid,uuid), public.review_listing_checkout_clearance_v3(uuid,uuid), public.listing_checkout_allowed_v3(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_listing_checkout_clearance_v3(uuid,uuid), public.listing_checkout_allowed_v3(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.create_protected_purchase_order_v3(
  p_listing_id uuid,
  p_buyer_id uuid,
  p_order_number text,
  p_total_amount numeric,
  p_platform_fee numeric,
  p_buyer_phone text,
  p_offer_id uuid DEFAULT NULL,
  p_hold_minutes integer DEFAULT 30
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_listing public.listings%ROWTYPE;
  v_offer public.listing_offers%ROWTYPE;
  v_policy jsonb;
  v_pct numeric;
  v_fee numeric;
  v_cap numeric;
  v_offer_phone text;
  v_order_id uuid;
  v_history_hash text;
  v_clearance_id uuid;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required for protected checkout.';
  END IF;
  IF p_listing_id IS NULL OR p_buyer_id IS NULL OR p_order_number IS NULL
     OR p_order_number !~ '^EFM-[A-Z0-9-]{5,26}$'
     OR p_total_amount IS NULL OR p_total_amount < 100
     OR round(p_total_amount, 2) <> p_total_amount
     OR p_platform_fee IS NULL
     OR p_hold_minutes IS NULL OR p_hold_minutes < 1 OR p_hold_minutes > 240 THEN
    RAISE EXCEPTION 'Invalid protected checkout parameters.';
  END IF;

  SELECT * INTO v_listing FROM public.listings
    WHERE id = p_listing_id FOR UPDATE;
  IF NOT FOUND OR v_listing.status <> 'published'
     OR v_listing.deleted_at IS NOT NULL
     OR v_listing.reserved_order_id IS NOT NULL THEN
    RETURN NULL;
  END IF;
  IF v_listing.seller_id = p_buyer_id THEN
    RAISE EXCEPTION 'Seller cannot purchase their own listing.';
  END IF;
  -- A cancelled legacy order may have exposed Manual Till details without
  -- recording an attempt; no status or timeout proves the statement clear.
  IF NOT public.listing_checkout_allowed_v3(p_listing_id) THEN RETURN NULL; END IF;
  v_history_hash := public.listing_checkout_history_hash_v3(p_listing_id, NULL);
  IF EXISTS (SELECT 1 FROM public.orders o WHERE o.listing_id = p_listing_id OR o.swap_buyer_listing_id = p_listing_id) THEN
    SELECT id INTO v_clearance_id FROM public.listing_checkout_clearances_v3
      WHERE listing_id=p_listing_id ORDER BY created_at DESC,id DESC LIMIT 1;
  END IF;
  IF upper(btrim(coalesce(v_listing.currency, ''))) <> 'KES' THEN
    RAISE EXCEPTION 'Only verified KES listings can use protected checkout.';
  END IF;

  IF p_offer_id IS NULL THEN
    IF p_total_amount IS DISTINCT FROM v_listing.price THEN
      RAISE EXCEPTION 'Listing price changed before checkout.';
    END IF;
  ELSE
    SELECT * INTO v_offer FROM public.listing_offers
      WHERE id = p_offer_id AND listing_id = p_listing_id FOR SHARE;
    IF NOT FOUND OR v_offer.status <> 'accepted'
       OR v_offer.seller_id IS DISTINCT FROM v_listing.seller_id
       OR v_offer.expires_at IS NULL OR v_offer.expires_at <= now()
       OR p_total_amount IS DISTINCT FROM coalesce(v_offer.offered_price, v_offer.offer_amount)
       OR p_total_amount >= v_listing.price
       OR btrim(coalesce(v_offer.note, '') || ' ' || coalesce(v_offer.message, '')) LIKE '[SWAP PROPOSAL]%' THEN
      RAISE EXCEPTION 'Accepted cash offer changed before checkout.';
    END IF;
    IF v_offer.buyer_id IS NOT NULL THEN
      IF v_offer.buyer_id <> p_buyer_id THEN
        RAISE EXCEPTION 'Accepted offer belongs to a different buyer.';
      END IF;
    ELSE
      v_offer_phone := regexp_replace(coalesce(v_offer.buyer_phone, ''), '[^0-9]', '', 'g');
      IF v_offer_phone ~ '^0[17][0-9]{8}$' THEN
        v_offer_phone := '254' || substr(v_offer_phone, 2);
      END IF;
      IF v_offer_phone !~ '^254[17][0-9]{8}$'
         OR v_offer_phone IS DISTINCT FROM p_buyer_phone THEN
        RAISE EXCEPTION 'Accepted offer phone does not match the buyer.';
      END IF;
    END IF;
  END IF;

  SELECT value INTO v_policy FROM public.system_settings
    WHERE key = 'platform_fee_percent' FOR SHARE;
  IF NOT FOUND OR jsonb_typeof(v_policy) NOT IN ('number', 'string')
     OR (v_policy #>> '{}') !~ '^[0-9]+(\.[0-9]+)?$' THEN
    RAISE EXCEPTION 'Database fee policy is unavailable.';
  END IF;
  v_pct := (v_policy #>> '{}')::numeric;
  IF v_pct < 0 OR v_pct > 25 THEN
    RAISE EXCEPTION 'Database fee policy is out of range.';
  END IF;
  IF v_pct = 0 THEN
    v_fee := 0;
  ELSE
    v_cap := greatest(500, round(10000 * v_pct / 100));
    v_fee := least(v_cap, greatest(50, round(p_total_amount * v_pct / 100)));
  END IF;
  IF p_platform_fee IS DISTINCT FROM v_fee OR v_fee >= p_total_amount THEN
    RAISE EXCEPTION 'Checkout fee changed before the order was created.';
  END IF;

  INSERT INTO public.orders (
    order_number, listing_id, buyer_id, seller_id, total_amount,
    platform_fee, seller_net_amount, currency, status, order_type,
    checkout_protocol_version
  ) VALUES (
    p_order_number, p_listing_id, p_buyer_id, v_listing.seller_id,
    p_total_amount, v_fee, p_total_amount - v_fee, 'KES',
    'payment_pending', 'purchase', 2
  ) RETURNING id INTO v_order_id;

  INSERT INTO public.listing_checkout_authorizations_v3(order_id,listing_id,clearance_id,history_hash)
    VALUES (v_order_id,p_listing_id,v_clearance_id,v_history_hash);

  UPDATE public.listings SET reserved_order_id = v_order_id,
    reserved_until = now() + make_interval(mins => p_hold_minutes), updated_at = now()
    WHERE id = p_listing_id;

  INSERT INTO public.escrow_accounts (
    order_id, buyer_id, seller_id, gross_amount, fee_amount,
    net_amount, currency, escrow_state
  ) VALUES (
    v_order_id, p_buyer_id, v_listing.seller_id, p_total_amount, v_fee,
    p_total_amount - v_fee, 'KES', 'pending'
  );
  RETURN v_order_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_protected_purchase_order_v3(uuid,uuid,text,numeric,numeric,text,uuid,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_protected_purchase_order_v3(uuid,uuid,text,numeric,numeric,text,uuid,integer) TO service_role;

-- A resumable v3 order cannot use v2's zero-history test. Refresh its hold
-- only while its attested snapshot is still valid and review has not expired.
CREATE OR REPLACE FUNCTION public.reserve_protected_purchase_checkout_v3(p_listing_id uuid,p_order_id uuid,p_hold_minutes integer DEFAULT 30)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE v_auth public.listing_checkout_authorizations_v3%ROWTYPE; v_clear public.listing_checkout_clearances_v3%ROWTYPE; v_rows integer;
BEGIN
  IF coalesce(auth.role(),'') <> 'service_role' THEN RAISE EXCEPTION 'Service role required.'; END IF;
  IF p_listing_id IS NULL OR p_order_id IS NULL OR p_hold_minutes IS NULL OR p_hold_minutes NOT BETWEEN 1 AND 240 THEN
    RAISE EXCEPTION 'Invalid protected reservation parameters.';
  END IF;
  SELECT * INTO v_auth FROM public.listing_checkout_authorizations_v3 WHERE order_id=p_order_id AND listing_id=p_listing_id;
  IF NOT FOUND THEN RETURN public.reserve_protected_purchase_checkout_v2(p_listing_id,p_order_id,p_hold_minutes); END IF;
  PERFORM public.lock_listing_checkout_history_v3(p_listing_id,p_order_id);
  IF v_auth.history_hash IS DISTINCT FROM public.listing_checkout_history_hash_v3(p_listing_id,p_order_id) THEN RETURN false; END IF;
  IF v_auth.clearance_id IS NOT NULL THEN
    SELECT * INTO v_clear FROM public.listing_checkout_clearances_v3 WHERE id=v_auth.clearance_id;
    IF NOT FOUND OR v_clear.expires_at<=now() THEN RETURN false; END IF;
  END IF;
  UPDATE public.listings l SET reserved_order_id=p_order_id,
    reserved_until=now()+make_interval(mins=>p_hold_minutes),updated_at=now()
    WHERE l.id=p_listing_id AND l.status='published' AND l.deleted_at IS NULL
      AND (l.reserved_order_id IS NULL OR l.reserved_order_id=p_order_id)
      AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id=p_order_id AND o.listing_id=l.id
        AND o.status='payment_pending' AND o.order_type='purchase' AND o.checkout_protocol_version=2
        AND o.swap_buyer_listing_id IS NULL AND o.seller_id=l.seller_id);
  GET DIAGNOSTICS v_rows=ROW_COUNT;
  RETURN v_rows=1;
END;
$function$;
REVOKE ALL ON FUNCTION public.reserve_protected_purchase_checkout_v3(uuid,uuid,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_protected_purchase_checkout_v3(uuid,uuid,integer) TO service_role;

-- This trigger rechecks the prior history under locks before recording the first
-- attempt. It cannot protect against a later external Till transfer; that is why
-- explicit buyer and provider evidence is mandatory and a late change causes
-- settlement to stop for reconciliation rather than silently completing a sale.
CREATE OR REPLACE FUNCTION public.guard_listing_history_v3()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE v_auth public.listing_checkout_authorizations_v3%ROWTYPE; v_clear public.listing_checkout_clearances_v3%ROWTYPE; v_order_id uuid;
BEGIN
  IF TG_TABLE_NAME='payments' THEN v_order_id:=NEW.order_id; ELSE
    IF NOT (OLD.status='payment_pending' AND NEW.status='escrow_locked') THEN RETURN NEW; END IF;
    v_order_id:=NEW.id;
  END IF;
  SELECT * INTO v_auth FROM public.listing_checkout_authorizations_v3 WHERE order_id=v_order_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  PERFORM public.lock_listing_checkout_history_v3(v_auth.listing_id,v_order_id);
  IF v_auth.history_hash IS DISTINCT FROM public.listing_checkout_history_hash_v3(v_auth.listing_id,v_order_id) THEN
    RAISE EXCEPTION 'Prior listing history changed; no new payment or automatic settlement is permitted.';
  END IF;
  IF TG_TABLE_NAME='payments' AND v_auth.clearance_id IS NOT NULL THEN
    SELECT * INTO v_clear FROM public.listing_checkout_clearances_v3 WHERE id=v_auth.clearance_id;
    IF NOT FOUND OR v_clear.expires_at<=now() THEN RAISE EXCEPTION 'Listing history review expired; no payment was started.'; END IF;
  END IF;
  RETURN NEW;
END;
$function$;
-- Receipts use a polymorphic entity_id rather than a foreign key. Serialize
-- their insertion/remapping/deletion with reviews that lock the payment row.
CREATE OR REPLACE FUNCTION public.lock_marketplace_receipt_payment_v3()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
BEGIN
  PERFORM p.id FROM public.payments p WHERE
    (TG_OP <> 'INSERT' AND OLD.source='marketplace' AND p.id::text=OLD.entity_id)
    OR (TG_OP <> 'DELETE' AND NEW.source='marketplace' AND p.id::text=NEW.entity_id)
    ORDER BY p.id FOR UPDATE;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER aa_lock_marketplace_receipt_payment_v3 BEFORE INSERT OR UPDATE OR DELETE ON public.mpesa_settlement_receipts
 FOR EACH ROW EXECUTE FUNCTION public.lock_marketplace_receipt_payment_v3();
REVOKE ALL ON FUNCTION public.lock_marketplace_receipt_payment_v3() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER aa_guard_listing_history_v3_payment BEFORE INSERT ON public.payments
 FOR EACH ROW EXECUTE FUNCTION public.guard_listing_history_v3();
CREATE TRIGGER aa_guard_listing_history_v3_settlement BEFORE UPDATE OF status ON public.orders
 FOR EACH ROW EXECUTE FUNCTION public.guard_listing_history_v3();
REVOKE ALL ON FUNCTION public.guard_listing_history_v3() FROM PUBLIC, anon, authenticated;
COMMIT;

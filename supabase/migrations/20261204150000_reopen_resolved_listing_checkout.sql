-- Reopen checkout for listings whose prior history is fully resolved.
-- Owner authorization 2026-12-04: "REOPEN PAUSED FLOWS NOW" + marketplace still
-- showing "Prior Checkout Under Reconciliation" on reconciled listings.
--
-- The 2026-12-02 pause (20261202114315_safe_scheduled_decisions.sql) made BOTH
-- create_protected_purchase_order_v2 and reserve_protected_purchase_checkout_v2
-- refuse ANY listing that had even one prior order, including long-cancelled
-- purchases with no money. That blunt rule stranded published listings whose
-- only history was cancelled, zero-money checkouts. The known ambiguous Manual
-- Till cases were reconciled on 2026-12-04 (docs/money-reconciliation-2026-12-04.md).
--
-- This migration replaces the blanket "any prior order" test with a precise
-- predicate: a prior order blocks re-checkout ONLY if it is still live or could
-- still carry money. A cancelled purchase whose escrow is cancelled/zero and
-- whose payments are failed/cancelled with no receipt (or a claimed receipt the
-- Escrow Desk reconciled as no_transfer_found) no longer blocks a fresh checkout.
--
-- It does NOT weaken: the reservation lock, the published/not-deleted gate, the
-- swap pause (any swap order still blocks), provider-confirmed settlement, the
-- escrow release guards, or the opt-in v3 operator-attested clearance path.

BEGIN;

-- ---------------------------------------------------------------------------
-- Shared predicate. TRUE when the listing has prior history that must block a
-- new checkout. p_exclude_order lets the resume path ignore the order being
-- resumed. A prior order blocks when ANY of:
--   * it is not a cancelled purchase (still live, completed, refunded, disputed,
--     or any swap involvement);
--   * its escrow holds money or shows any release/delivery/confirmation;
--   * a payment is non-terminal (pending/processing/completed), carries a real
--     M-Pesa receipt, has a marketplace settlement receipt, or carries a buyer
--     claimed receipt that has NOT been reconciled as no_transfer_found.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.listing_history_blocks_checkout(
  p_listing_id uuid,
  p_exclude_order uuid DEFAULT NULL
)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.orders o
    WHERE (o.listing_id = p_listing_id OR o.swap_buyer_listing_id = p_listing_id)
      AND (p_exclude_order IS NULL OR o.id <> p_exclude_order)
      AND (
        o.status IS DISTINCT FROM 'cancelled'
        OR o.order_type IS DISTINCT FROM 'purchase'
        OR o.swap_buyer_listing_id IS NOT NULL
        OR EXISTS (
          SELECT 1 FROM public.escrow_accounts e
          WHERE e.order_id = o.id
            AND (
              e.escrow_state NOT IN ('pending', 'cancelled')
              OR coalesce(e.held_amount, 0) <> 0
              OR coalesce(e.initial_release_amount, 0) <> 0
              OR e.initial_released_at IS NOT NULL
              OR e.released_at IS NOT NULL
              OR e.completed_at IS NOT NULL
              OR e.refunded_at IS NOT NULL
              OR e.delivered_at IS NOT NULL
              OR e.swap_buyer_delivered_at IS NOT NULL
              OR e.swap_seller_confirmed_at IS NOT NULL
              OR e.swap_buyer_confirmed_at IS NOT NULL
            )
        )
        OR EXISTS (
          SELECT 1 FROM public.payments p
          WHERE p.order_id = o.id
            AND (
              p.status NOT IN ('failed', 'cancelled')
              OR p.mpesa_receipt_number IS NOT NULL
              OR EXISTS (
                SELECT 1 FROM public.mpesa_settlement_receipts r
                WHERE r.source = 'marketplace' AND r.entity_id = p.id::text
              )
              OR (
                (coalesce(p.raw_callback->>'buyer_submitted_receipt', '') <> ''
                 OR coalesce(p.raw_callback->>'receipt_code', '') <> '')
                AND coalesce(p.raw_callback->'statement_reconciliation'->>'outcome', '')
                    <> 'no_transfer_found'
              )
            )
        )
      )
  );
$function$;
REVOKE ALL ON FUNCTION public.listing_history_blocks_checkout(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.listing_history_blocks_checkout(uuid, uuid)
  TO service_role;

-- ---------------------------------------------------------------------------
-- Read-only display check used by the listing and checkout pages so the UI and
-- the atomic RPC share one source of truth. It does not lock; the authoritative
-- create/reserve RPCs below hold the listing lock and re-check under it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.listing_checkout_allowed_v2(p_listing_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE v_listing public.listings%ROWTYPE;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required.';
  END IF;
  SELECT * INTO v_listing FROM public.listings WHERE id = p_listing_id;
  IF NOT FOUND OR v_listing.status IS DISTINCT FROM 'published'
     OR v_listing.deleted_at IS NOT NULL OR v_listing.reserved_order_id IS NOT NULL THEN
    RETURN false;
  END IF;
  RETURN NOT public.listing_history_blocks_checkout(p_listing_id);
END;
$function$;
REVOKE ALL ON FUNCTION public.listing_checkout_allowed_v2(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.listing_checkout_allowed_v2(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- create_protected_purchase_order_v2: identical to the deployed version except
-- the blanket "any prior order" refusal is replaced by the precise predicate.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_protected_purchase_order_v2(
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
  -- Only unresolved prior history blocks a new checkout. A cancelled purchase
  -- with a zero-money escrow and no live/receipted payment (or a claimed receipt
  -- the Escrow Desk reconciled as no_transfer_found) is safe to re-check-out.
  IF public.listing_history_blocks_checkout(p_listing_id) THEN
    RETURN NULL;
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
REVOKE ALL ON FUNCTION public.create_protected_purchase_order_v2(uuid,uuid,text,numeric,numeric,text,uuid,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_protected_purchase_order_v2(uuid,uuid,text,numeric,numeric,text,uuid,integer)
  TO service_role;

-- ---------------------------------------------------------------------------
-- reserve_protected_purchase_checkout_v2: identical to the deployed version
-- except the "no other prior order" requirement is replaced by the precise
-- predicate, excluding the order being resumed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reserve_protected_purchase_checkout_v2(
  p_listing_id uuid,
  p_order_id uuid,
  p_hold_minutes integer DEFAULT 30
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE v_rows integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required for protected checkout.';
  END IF;
  IF p_listing_id IS NULL OR p_order_id IS NULL
     OR p_hold_minutes IS NULL OR p_hold_minutes < 1 OR p_hold_minutes > 240 THEN
    RAISE EXCEPTION 'Invalid protected reservation parameters.';
  END IF;
  PERFORM 1 FROM public.listings WHERE id = p_listing_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.listings l
  SET reserved_order_id = p_order_id,
      reserved_until = now() + make_interval(mins => p_hold_minutes),
      updated_at = now()
  WHERE l.id = p_listing_id AND l.status = 'published' AND l.deleted_at IS NULL
    AND (l.reserved_order_id IS NULL OR l.reserved_order_id = p_order_id)
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = p_order_id AND o.listing_id = l.id
        AND o.status = 'payment_pending' AND o.order_type = 'purchase'
        AND o.checkout_protocol_version = 2
        AND o.swap_buyer_listing_id IS NULL AND o.seller_id = l.seller_id
    )
    AND NOT public.listing_history_blocks_checkout(l.id, p_order_id);
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$function$;
REVOKE ALL ON FUNCTION public.reserve_protected_purchase_checkout_v2(uuid,uuid,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_protected_purchase_checkout_v2(uuid,uuid,integer)
  TO service_role;

COMMIT;

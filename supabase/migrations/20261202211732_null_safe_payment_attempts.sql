-- Preserve the deployed settlement guard, but count NULL/unknown provider
-- evidence as a possible attempt, never as a proven pre-provider failure.
BEGIN;
-- Production was guarded against the first hash; the second is the source
-- produced by the checked-in predecessor migration in a fresh test database.
DO $guard$
BEGIN
  IF encode(sha256(convert_to(pg_get_functiondef('public.guard_purchase_settlement_reservation()'::regprocedure),'UTF8')),'hex') NOT IN (
    '55d3cc176c74d245eac6f8e720f5c8b25a81fae6375a7f4093b29f27873b3542',
    '8955d4d4c7a55d9f2d62d67549d60b5eda572467d3c1338486f15f8f3ca713b5'
  ) THEN RAISE EXCEPTION 'The settlement guard changed since review; refusing to replace it.'; END IF;
END;
$guard$;
CREATE OR REPLACE FUNCTION public.guard_purchase_settlement_reservation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE v_possible_attempts integer;
BEGIN
  IF OLD.status = 'payment_pending' AND NEW.status = 'escrow_locked' THEN
    -- Legacy swap top-ups must not settle only the seller's listing. The
    -- callback can arrive long after the app paused new STK requests.
    IF OLD.order_type IS DISTINCT FROM 'purchase'
       OR NEW.order_type IS DISTINCT FROM 'purchase'
       OR NEW.swap_buyer_listing_id IS NOT NULL THEN
      RAISE EXCEPTION 'Swap top-up needs an atomic dual-listing settlement; reconcile the provider transfer.';
    END IF;
    -- Even a single recorded legacy STK attempt does not prove Manual Till
    -- details were never shown before it. Leave the listing/order awaiting
    -- statement-backed review rather than treating an absent Till receipt as
    -- evidence the buyer was not also charged offline.
    IF OLD.checkout_protocol_version IS DISTINCT FROM 2
       OR NEW.checkout_protocol_version IS DISTINCT FROM 2 THEN
      RAISE EXCEPTION 'Legacy checkout may have an unrecorded Till transfer; automatic settlement is paused.';
    END IF;
    -- The live settlement RPC updates its payment BEFORE the order status.
    -- Read the attempts inside that same transaction, while the RPC holds
    -- this order row's FOR UPDATE lock. If an earlier "failed" provider call
    -- and a newer prompt could both charge, neither can be chosen by an old
    -- callback, status poll, or application version. Only a demonstrably
    -- pre-provider failure is ignorable.
    SELECT count(*) INTO v_possible_attempts FROM public.payments p
    WHERE p.order_id = NEW.id AND (
      p.status = 'failed' AND p.checkout_request_id IS NULL
      AND p.merchant_request_id IS NULL
      AND p.result_desc = 'Provider request was not started.'
      AND (p.raw_callback IS NULL OR p.raw_callback = '{}'::jsonb)
    ) IS NOT TRUE;
    IF v_possible_attempts <> 1 THEN
      RAISE EXCEPTION 'Multiple or missing payment attempts require statement-backed reconciliation before settlement.';
    END IF;
    IF NOT EXISTS (
       SELECT 1 FROM public.listings l
       WHERE l.id = NEW.listing_id AND l.reserved_order_id = NEW.id
         AND l.status = 'published' AND l.deleted_at IS NULL
         AND l.seller_id = NEW.seller_id
    ) THEN
      RAISE EXCEPTION 'Checkout reservation no longer belongs to this payment order; reconcile the provider transfer.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_purchase_settlement_reservation() FROM PUBLIC, anon, authenticated;
COMMIT;

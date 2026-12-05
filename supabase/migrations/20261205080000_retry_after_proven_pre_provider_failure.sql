-- Allow a fresh STK intent after a PROVEN pre-provider failure.
--
-- guard_new_payment_order_status refused a second payment intent whenever ANY
-- payments row existed for the order. The application (isProvenPreProviderFailure)
-- and the settlement guard (guard_purchase_settlement_reservation) both already
-- treat a failed row with no provider identifiers, the exact "Provider request
-- was not started." description and an empty callback as ignorable: no request
-- ever reached M-Pesa, so nothing can settle from it. The insert guard did not
-- share that predicate, so once a pre-provider fault was persisted the buyer
-- could never create another intent: every retry raised "An earlier payment
-- attempt may still settle" and the STK prompt never arrived again.
--
-- This replaces only the "earlier attempt may still settle" conjunct with the
-- SAME proven-pre-provider-failure predicate used by the settlement guard. Every
-- other protection is unchanged: the order must still be a payment_pending
-- purchase, the listing must still hold this order's own active reservation, the
-- seller must match, swap top-ups stay paused, and a legacy (non-v2) order still
-- needs the exact MANUAL-CLAIM receipt shape. Any row that is NOT a proven
-- pre-provider failure (a live/processing attempt, a provider identifier, a
-- receipt, a buyer claim, or any other callback) still blocks a second intent.
BEGIN;

CREATE OR REPLACE FUNCTION public.guard_new_payment_order_status()
RETURNS trigger LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_is_legacy_claim boolean;
BEGIN
  IF NEW.order_id IS NULL THEN RAISE EXCEPTION 'Payment order is required.'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = NEW.order_id FOR UPDATE;
  IF NOT FOUND OR v_order.status IS DISTINCT FROM 'payment_pending' THEN
    RAISE EXCEPTION 'Payment intent requires an order still awaiting payment.';
  END IF;
  IF v_order.order_type IS DISTINCT FROM 'purchase'
     OR v_order.swap_buyer_listing_id IS NOT NULL THEN
    RAISE EXCEPTION 'Swap top-up payment intents are paused.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.listings l
    WHERE l.id = v_order.listing_id AND l.status = 'published'
      AND l.deleted_at IS NULL AND l.reserved_order_id = v_order.id
      AND l.seller_id = v_order.seller_id
  ) THEN
    RAISE EXCEPTION 'Purchase payment intent requires its own active listing reservation.';
  END IF;
  -- A proven pre-provider failure never reached M-Pesa (no checkout/merchant ID,
  -- the exact not-started description, empty callback) and cannot settle, so it
  -- does not block a fresh intent. This is the identical predicate the settlement
  -- guard uses to count possible attempts. Anything else may still settle and
  -- keeps the order locked to a single intent until the Escrow Desk reconciles it.
  IF EXISTS (
    SELECT 1 FROM public.payments p
    WHERE p.order_id = NEW.order_id
      AND (
        p.status = 'failed' AND p.checkout_request_id IS NULL
        AND p.merchant_request_id IS NULL
        AND p.result_desc = 'Provider request was not started.'
        AND (p.raw_callback IS NULL OR p.raw_callback = '{}'::jsonb)
      ) IS NOT TRUE
  ) THEN
    RAISE EXCEPTION 'An earlier payment attempt may still settle; no second payment intent is allowed.';
  END IF;
  v_is_legacy_claim :=
    NEW.status = 'pending' AND NEW.payment_method = 'mpesa'
    AND NEW.checkout_request_id = 'MANUAL-CLAIM-' || v_order.order_number
    AND NEW.merchant_request_id = NEW.checkout_request_id
    AND NEW.raw_callback->>'verification_state' = 'awaiting_statement_reconciliation'
    AND (NEW.raw_callback->>'buyer_submitted_receipt') ~ '^[A-Z0-9]{10}$'
    AND (NEW.raw_callback->>'buyer_submitted_receipt') ~ '[A-Z]'
    AND (NEW.raw_callback->>'buyer_submitted_receipt') ~ '[0-9]'
    AND NEW.raw_callback->>'submitted_by' = v_order.buyer_id::text
    AND NEW.amount = v_order.total_amount
    AND upper(btrim(NEW.currency)) = 'KES';
  IF v_order.checkout_protocol_version IS DISTINCT FROM 2
     AND coalesce(v_is_legacy_claim, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Legacy checkout cannot start a new provider payment; submit an existing receipt claim or contact the Escrow Desk.';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_new_payment_order_status ON public.payments;
CREATE TRIGGER trg_guard_new_payment_order_status
  BEFORE INSERT ON public.payments FOR EACH ROW
  EXECUTE FUNCTION public.guard_new_payment_order_status();

COMMIT;

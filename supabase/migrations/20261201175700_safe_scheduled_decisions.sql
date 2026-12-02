-- Checkout and scheduled decisions must be transactional and conservative
-- when payment or delivery evidence is ambiguous. Apply only after an
-- isolated live-schema rehearsal and payment reconciliation review. The new
-- protected-checkout RPC is intentionally absent from older databases so the
-- new app fails closed if deployed before this migration. No existing rows
-- are intentionally modified by this DDL.
BEGIN;

-- New orders from an older deployment use the default protocol 1. It may
-- expose Manual Till instructions without persisting an attempt, so a later
-- saved status cannot justify reusing it for a new STK prompt. Only the
-- atomic checkout RPC below can create protocol 2 orders. The marker changes
-- no old order status, ownership, reservation, or payment record.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS checkout_protocol_version smallint NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION public.guard_checkout_protocol_version()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.checkout_protocol_version IS DISTINCT FROM OLD.checkout_protocol_version THEN
    RAISE EXCEPTION 'Checkout protocol marker is immutable; an older order cannot be upgraded after Till instructions were shown.';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS trg_guard_checkout_protocol_version ON public.orders;
CREATE TRIGGER trg_guard_checkout_protocol_version
  BEFORE UPDATE OF checkout_protocol_version ON public.orders FOR EACH ROW
  EXECUTE FUNCTION public.guard_checkout_protocol_version();
REVOKE ALL ON FUNCTION public.guard_checkout_protocol_version()
  FROM PUBLIC, anon, authenticated;

-- Stop older app instances at their pre-payment reservation RPC. Their
-- checkout prepared an order before reserving it and could show Manual Till
-- instructions after this call. Returning false is safer than letting a
-- legacy client reuse a protected v2 order or start a new unrecorded Till
-- transfer during the migration/app rollout overlap. Old callback settlement
-- remains available only subject to the guards below.
CREATE OR REPLACE FUNCTION public.reserve_listing_for_checkout(
  p_listing_id uuid,
  p_order_id uuid,
  p_hold_minutes integer DEFAULT 30
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required for checkout reservation.';
  END IF;
  RETURN false;
END;
$function$;
REVOKE ALL ON FUNCTION public.reserve_listing_for_checkout(uuid,uuid,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_listing_for_checkout(uuid,uuid,integer)
  TO service_role;

-- Versioned re-reservation is only for a protocol-2 order. Even its own hold
-- cannot be refreshed after ANY competing order (including a cancelled or
-- expired legacy order with no receipt row). Lock the listing first; an
-- existing order can never acquire another listing's reservation. The
-- application still refuses to issue another STK or Till attempt on reuse.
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
    AND NOT EXISTS (
      SELECT 1 FROM public.orders previous
      WHERE previous.id <> p_order_id
        AND (previous.listing_id = l.id OR previous.swap_buyer_listing_id = l.id)
    );
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$function$;
REVOKE ALL ON FUNCTION public.reserve_protected_purchase_checkout_v2(uuid,uuid,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_protected_purchase_checkout_v2(uuid,uuid,integer)
  TO service_role;

-- New checkouts create the purchase order, hold and pending escrow ledger in
-- ONE transaction. Creating a pending order before reserving it could make
-- two concurrent callers block each other forever once competing orders are
-- correctly fail-closed. The listing row's FOR UPDATE lock also conflicts with
-- the FK KEY SHARE lock from an old instance that inserts an order first.
-- Return NULL on a genuine competing checkout; errors roll back all three
-- writes. A buyer cannot set price/fee directly: verify the currently accepted
-- offer (or current listing price) and the current database fee schedule.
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
  -- A cancelled legacy order may have exposed Manual Till details without
  -- recording an attempt; no status or timeout proves the statement clear.
  IF EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.listing_id = p_listing_id OR o.swap_buyer_listing_id = p_listing_id
  ) THEN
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

-- The provider-settlement RPC locks the listing but only checks "published".
-- A late STK callback could therefore settle an order after its hold was
-- reassigned. Check ownership while the listing is still reserved, before the
-- existing AFTER UPDATE trigger clears that reservation. An ambiguous late
-- payment then requires a human refund/reconciliation, not a second sale.
-- Swap settlement needs a separate atomic two-listing flow and is paused in
-- the app; this purchase guard does not pretend to solve swaps.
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
    WHERE p.order_id = NEW.id AND NOT (
      p.status = 'failed' AND p.checkout_request_id IS NULL
      AND p.merchant_request_id IS NULL
      AND p.result_desc = 'Provider request was not started.'
      AND (p.raw_callback IS NULL OR p.raw_callback = '{}'::jsonb)
    );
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
DROP TRIGGER IF EXISTS trg_guard_purchase_settlement_reservation ON public.orders;
CREATE TRIGGER trg_guard_purchase_settlement_reservation
  BEFORE UPDATE OF status ON public.orders FOR EACH ROW
  EXECUTE FUNCTION public.guard_purchase_settlement_reservation();
REVOKE ALL ON FUNCTION public.guard_purchase_settlement_reservation()
  FROM PUBLIC, anon, authenticated;

-- A partial unique index catches two concurrently active rows and causes
-- the migration to abort if legacy data already has multiple active intents.
-- It does NOT cover an older provider attempt marked "failed" which can still
-- charge late, so the trigger below forbids any second row after migration.
CREATE UNIQUE INDEX IF NOT EXISTS payments_one_active_attempt_per_order_v2
  ON public.payments(order_id) WHERE status IN ('pending', 'processing');

-- New payment intents must belong to a protocol-2 order. Older app instances
-- must not issue another STK after their prior Manual Till instructions could
-- have been shown without a payment row. The one exception is an unverified
-- receipt CLAIM on a pending legacy order: it records existing evidence but
-- cannot initiate a provider call or unlock escrow. Never permit a second row
-- (including after a provider "failure" with IDs). The order row lock
-- serializes other inserts and settlement/cancellation status transitions.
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
  IF EXISTS (SELECT 1 FROM public.payments p WHERE p.order_id = NEW.order_id) THEN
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

-- Credential upserts must lock the order before changing the vault. The
-- release RPC also locks the order first. Without this shared lock a seller
-- could replace the vault after the release guard's read but before payout,
-- or after the status changes with a stale pre-upsert application read.
-- The buyer_confirmed_at metadata write after a successful purchase release
-- is deliberately excluded; it does not replace credentials or delivered_at.
CREATE OR REPLACE FUNCTION public.guard_active_vault_delivery()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE v_status text; v_type text;
BEGIN
  SELECT o.status, o.order_type INTO v_status, v_type
    FROM public.orders o WHERE o.id = NEW.order_id FOR UPDATE;
  -- The old app may still attempt a vault upsert while deployments overlap.
  -- Existing swap vault records remain readable, but new/updated deliveries
  -- must wait until both listing transfers can be settled atomically.
  IF NOT FOUND OR v_type IS DISTINCT FROM 'purchase'
     OR NEW.delivery_side IS DISTINCT FROM 'seller'
     OR v_status NOT IN ('escrow_locked', 'seller_delivered') THEN
    RAISE EXCEPTION 'Order is no longer in an active delivery state; vault replacement refused.';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.order_id IS DISTINCT FROM OLD.order_id
                          OR NEW.delivery_side IS DISTINCT FROM OLD.delivery_side) THEN
    RAISE EXCEPTION 'Vault delivery ownership cannot change.';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS trg_active_vault_delivery ON public.account_deliveries;
CREATE TRIGGER trg_active_vault_delivery
  BEFORE INSERT OR UPDATE OF encrypted_konami_email, encrypted_konami_password,
    encrypted_backup_codes, transfer_instructions, delivered_at, order_id, delivery_side
  ON public.account_deliveries FOR EACH ROW
  EXECUTE FUNCTION public.guard_active_vault_delivery();
REVOKE ALL ON FUNCTION public.guard_active_vault_delivery()
  FROM PUBLIC, anon, authenticated;

-- The live payout RPC has no dual-listing swap branch. Even with two
-- deliveries and confirmations it would credit seller proceeds and mark only
-- the seller's listing sold. No swap escrow may transition to a release state
-- until an atomic two-listing settlement/refund protocol is separately built
-- and rehearsed. For purchases, only the buyer's initial 80/20 confirmation
-- is enabled: it needs the current seller vault delivery and no open dispute.
-- A full one-shot payout, dispute dismissal, claim rejection, or final 20%
-- release (including an old cron with p_performed_by NULL) is NOT safe yet.
-- The legacy remainder RPC bypasses the deadline for staff/scheduled callers
-- and cannot prove statement/claim reconciliation; even an elapsed deadline
-- is insufficient. Fail closed at the write boundary until a reviewed,
-- versioned final-release protocol is available. A refund_pending decision
-- likewise requires a real held purchase reserve; an already-completed order
-- with nothing held cannot be labelled as payable from escrow. The exception
-- rolls back any preceding seller-balance and escrow-transaction writes in
-- the RPC.
CREATE OR REPLACE FUNCTION public.guard_escrow_release_proof()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE v_order_type text; v_order_status text;
BEGIN
  IF NEW.escrow_state IS NOT DISTINCT FROM OLD.escrow_state
     OR NEW.escrow_state NOT IN ('recall_window', 'completed', 'refund_pending') THEN
    RETURN NEW;
  END IF;
  SELECT o.order_type, o.status INTO v_order_type, v_order_status
    FROM public.orders o WHERE o.id = NEW.order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Financial decision requires a linked order.'; END IF;
  IF NEW.escrow_state = 'refund_pending' THEN
    -- A late dispute on an already-completed purchase has no held remainder.
    -- The old dispute RPC can still mark it refund_pending, falsely implying
    -- an M-Pesa refund is funded. Claims on a positive 20% hold and pre-release
    -- purchase disputes may park their real reserve for a MANUAL refund.
    IF v_order_type IS DISTINCT FROM 'purchase'
       OR v_order_status IS DISTINCT FROM 'disputed'
       OR OLD.escrow_state IS DISTINCT FROM 'disputed'
       OR NEW.net_amount IS DISTINCT FROM OLD.net_amount
       OR NEW.held_amount IS DISTINCT FROM OLD.held_amount
       OR NEW.initial_release_amount IS DISTINCT FROM OLD.initial_release_amount
       OR OLD.completed_at IS NOT NULL
       OR NOT (
         (coalesce(OLD.held_amount, 0) > 0
           AND OLD.held_amount <= OLD.net_amount)
         OR (coalesce(OLD.initial_release_amount, 0) = 0
           AND coalesce(OLD.net_amount, 0) > 0
           AND OLD.released_at IS NULL AND OLD.completed_at IS NULL)
       ) THEN
      RAISE EXCEPTION 'Refund decision has no protected purchase held reserve; escalate for manual reconciliation.';
    END IF;
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.disputes d
             WHERE d.order_id = NEW.order_id AND d.status IN ('open', 'under_review')) THEN
    RAISE EXCEPTION 'Release is blocked by an open dispute.';
  END IF;
  IF v_order_type = 'swap' THEN
    RAISE EXCEPTION 'Swap payout is paused until both listings settle atomically.';
  ELSIF v_order_type IS DISTINCT FROM 'purchase' THEN
    RAISE EXCEPTION 'Unknown order type; release refused.';
  END IF;
  IF NEW.escrow_state = 'completed' THEN
    RAISE EXCEPTION 'Direct or final seller payout is paused pending statement-backed recall and ledger reconciliation.';
  END IF;
  -- Only the buyer's initial, verified purchase confirmation may open a
  -- recall hold. The legacy dispute-resolution RPC can otherwise credit 80%
  -- on a dismissal before the current delivery has been verified.
  IF OLD.escrow_state NOT IN ('seller_delivered', 'buyer_reviewing')
     OR v_order_status IS DISTINCT FROM OLD.escrow_state
     OR OLD.delivered_at IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.account_deliveries d
       WHERE d.order_id = NEW.order_id AND d.delivery_side = 'seller'
         AND d.delivered_at = OLD.delivered_at
     ) THEN
    RAISE EXCEPTION 'Current seller delivery is required before purchase release.';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS trg_escrow_release_proof ON public.escrow_accounts;
CREATE TRIGGER trg_escrow_release_proof
  BEFORE UPDATE OF escrow_state ON public.escrow_accounts FOR EACH ROW
  EXECUTE FUNCTION public.guard_escrow_release_proof();
REVOKE ALL ON FUNCTION public.guard_escrow_release_proof() FROM PUBLIC, anon, authenticated;

-- A B2C initiation may have reached Safaricom even if our HTTP call timed
-- out or attaching its ConversationID failed. The old review RPC can restore
-- the seller's available balance from "processing", and the old queue-timeout
-- callback calls the same restoration path. Both would allow the money to be
-- withdrawn twice. Even a pending legacy row may be a reverted, unrecorded
-- attempt: no new withdrawal reservation or provider dispatch is safe across
-- old/new app overlap. Pause them at the write boundary and in the app, so
-- sellers are not promised a payout and their available balance is not newly
-- reserved during this freeze. Keep all unverified rejection/manual-completion
-- decisions parked. Previously processing payouts may still be completed on
-- a verified B2C callback with a recorded provider transaction ID; never
-- overwrite a captured identifier with a different callback's identifier.
-- Any preceding available-balance credit from an old RPC is in the same DB
-- transaction: an exception here rolls it back.
CREATE OR REPLACE FUNCTION public.guard_ambiguous_seller_payout()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'New withdrawals are paused until payout reconciliation is safe; available funds remain unreserved.';
  END IF;
  IF (OLD.b2c_conversation_id IS NOT NULL
      AND NEW.b2c_conversation_id IS DISTINCT FROM OLD.b2c_conversation_id)
     OR (OLD.b2c_originator_conversation_id IS NOT NULL
      AND NEW.b2c_originator_conversation_id IS DISTINCT FROM OLD.b2c_originator_conversation_id)
     OR (OLD.b2c_transaction_id IS NOT NULL
      AND NEW.b2c_transaction_id IS DISTINCT FROM OLD.b2c_transaction_id) THEN
    RAISE EXCEPTION 'Payout provider identifiers cannot be replaced; reconcile the statement.';
  END IF;
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  IF NEW.status = 'rejected' OR (OLD.status = 'processing' AND NEW.status = 'pending') THEN
    RAISE EXCEPTION 'Payout failure or timeout is not proof no transfer occurred; hold the reserved amount for statement reconciliation.';
  END IF;
  IF NEW.status = 'processing' THEN
    RAISE EXCEPTION 'New B2C payout dispatches are paused; reconcile any older pending request before a new transfer.';
  END IF;
  IF NEW.status = 'completed'
     AND (OLD.status IS DISTINCT FROM 'processing'
       OR nullif(btrim(NEW.b2c_transaction_id), '') IS NULL
       OR NEW.payout_method IS DISTINCT FROM 'mpesa') THEN
    RAISE EXCEPTION 'Payout completion requires a processing B2C request and its confirmed provider transaction ID.';
  END IF;
  IF OLD.status IN ('completed', 'rejected') THEN
    RAISE EXCEPTION 'Terminal payout states cannot be reopened.';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS trg_guard_ambiguous_seller_payout ON public.seller_withdrawals;
CREATE TRIGGER trg_guard_ambiguous_seller_payout
  BEFORE INSERT OR UPDATE ON public.seller_withdrawals FOR EACH ROW
  EXECUTE FUNCTION public.guard_ambiguous_seller_payout();
REVOKE ALL ON FUNCTION public.guard_ambiguous_seller_payout()
  FROM PUBLIC, anon, authenticated;

-- Reserve the once-only prompt BEFORE making any external call. A transaction
-- advisory lock serializes two Vercel cron invocations; older audit entries
-- (including historical duplicates) remain valid suppression markers. If
-- delivery later fails, leave this marker for an operator to investigate
-- rather than blindly sending another WhatsApp/email tomorrow.
CREATE OR REPLACE FUNCTION public.claim_order_review_prompt(p_order_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_status text;
  v_updated_at timestamptz;
  v_claim_id uuid;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required for review prompts.';
  END IF;
  IF p_order_id IS NULL THEN RAISE EXCEPTION 'Order is required.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('review-prompt:' || p_order_id::text, 0));
  SELECT status, updated_at INTO v_status, v_updated_at
    FROM public.orders WHERE id = p_order_id FOR UPDATE SKIP LOCKED;
  IF NOT FOUND OR v_status NOT IN ('recall_window', 'completed')
     OR v_updated_at IS NULL OR v_updated_at > now() - interval '3 hours' THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.reviews WHERE order_id = p_order_id)
     OR EXISTS (SELECT 1 FROM public.audit_logs
                WHERE resource_id = p_order_id::text
                  AND action IN ('ORDER_SELLER_RATING', 'ORDER_REVIEW_PROMPTED')) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.audit_logs(action, resource_type, resource_id, changes)
    VALUES ('ORDER_REVIEW_PROMPTED', 'orders', p_order_id::text,
            '{"state":"claimed","delivered":false,"channels":[]}'::jsonb)
    RETURNING id INTO v_claim_id;
  RETURN v_claim_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_order_review_prompt(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_order_review_prompt(uuid) TO service_role;

COMMIT;

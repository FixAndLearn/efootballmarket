-- Reopen guarded seller withdrawals and the final escrow remainder release.
-- Owner authorization 2026-12-04: "REOPEN PAUSED FLOWS NOW".
--
-- The 2026-12-02 pause (20261202114315_safe_scheduled_decisions.sql) installed
-- blanket guards while ambiguous Till/B2C transfers were reconciled. That
-- reconciliation is complete (see docs/money-reconciliation-2026-12-04.md) and
-- the atomic money RPCs (request/review/finalize seller withdrawal,
-- release_escrow_remainder) are verified safe. This migration replaces the
-- blanket pauses with precise rules that ONLY admit those atomic, guarded
-- paths. It does not weaken provider-identifier immutability, terminal-state
-- finality, the swap dual-listing gate, or the refund/delivery guards.
--
-- Swap settlement stays paused: there is still no atomic dual-listing
-- settlement protocol, so guard_escrow_release_proof's swap branch is kept.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Seller withdrawal guard.
--    INSERT  : only request_seller_withdrawal (sets app.internal_ledger_op)
--              may create a pending mpesa request with a reserved balance.
--    UPDATE  : provider identifiers are immutable once captured; terminal
--              states are final; pending->processing (dispatch),
--              pending->rejected (never-dispatched restore) and
--              pending/processing->completed (with a real M-Pesa reference)
--              are admitted. processing->pending and processing->rejected
--              stay blocked: a timeout/failure is not proof no transfer
--              occurred, so in-flight reserves are held for statement review.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_ambiguous_seller_payout()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'pending'
       OR NEW.payout_method IS DISTINCT FROM 'mpesa'
       OR NEW.amount IS NULL OR NEW.amount <= 0
       OR nullif(btrim(NEW.request_key), '') IS NULL
       OR coalesce(current_setting('app.internal_ledger_op', true), '') <> 'true' THEN
      RAISE EXCEPTION 'Withdrawal requests must be created by request_seller_withdrawal with an atomically reserved balance.';
    END IF;
    RETURN NEW;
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

  IF OLD.status IN ('completed', 'rejected') THEN
    RAISE EXCEPTION 'Terminal payout states cannot be reopened.';
  END IF;

  IF NEW.status = 'processing' THEN
    IF OLD.status IS DISTINCT FROM 'pending' OR NEW.reviewed_by IS NULL THEN
      RAISE EXCEPTION 'Only a pending request may be dispatched for B2C, with a reviewer.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status = 'rejected' THEN
    IF OLD.status IS DISTINCT FROM 'pending' OR NEW.reviewed_by IS NULL THEN
      RAISE EXCEPTION 'Only a never-dispatched pending request may be rejected; reconcile in-flight payouts against the statement.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status = 'completed' THEN
    IF NEW.payout_method IS DISTINCT FROM 'mpesa'
       OR nullif(btrim(NEW.b2c_transaction_id), '') IS NULL
       OR OLD.status NOT IN ('pending', 'processing')
       OR (OLD.status = 'pending' AND NEW.reviewed_by IS NULL) THEN
      RAISE EXCEPTION 'Payout completion requires a confirmed M-Pesa transaction reference on an in-flight or manually reviewed request.';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Unsupported withdrawal status transition; reconcile against the provider statement.';
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_ambiguous_seller_payout ON public.seller_withdrawals;
CREATE TRIGGER trg_guard_ambiguous_seller_payout
  BEFORE INSERT OR UPDATE ON public.seller_withdrawals FOR EACH ROW
  EXECUTE FUNCTION public.guard_ambiguous_seller_payout();
REVOKE ALL ON FUNCTION public.guard_ambiguous_seller_payout()
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Atomic manual completion. The operator has already sent the M-Pesa
--    transfer externally and records its real receipt. Status and reference
--    move together so a completed payout always carries proof. Only a pending
--    (never-dispatched) request may be completed manually; an in-flight B2C
--    request settles through the provider callback instead.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_seller_withdrawal_manual(
  p_withdrawal_id uuid,
  p_reviewed_by uuid,
  p_reference text,
  p_note text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_w public.seller_withdrawals%ROWTYPE;
  v_ref text;
  v_rows integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required for manual payout completion.';
  END IF;
  IF p_withdrawal_id IS NULL OR p_reviewed_by IS NULL THEN
    RAISE EXCEPTION 'Withdrawal ID and reviewer are required.';
  END IF;

  v_ref := upper(regexp_replace(coalesce(p_reference, ''), '[^A-Za-z0-9_-]', '', 'g'));
  IF length(v_ref) < 4 OR length(v_ref) > 64 THEN
    RAISE EXCEPTION 'A valid M-Pesa transaction reference (4-64 characters) is required.';
  END IF;

  SELECT * INTO v_w FROM public.seller_withdrawals WHERE id = p_withdrawal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Withdrawal not found.'; END IF;

  IF v_w.status = 'completed' THEN
    RETURN jsonb_build_object('id', v_w.id, 'seller_id', v_w.seller_id, 'amount', v_w.amount,
      'phone_number', v_w.phone_number, 'status', 'completed', 'previous_status', 'completed',
      'changed', false, 'reference', v_w.b2c_transaction_id);
  END IF;
  IF v_w.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Only a pending request may be marked paid manually; in-flight B2C payouts settle via the provider callback.';
  END IF;

  UPDATE public.seller_withdrawals
     SET status = 'completed',
         b2c_transaction_id = v_ref,
         reviewed_by = p_reviewed_by,
         failure_reason = NULL,
         updated_at = now()
   WHERE id = v_w.id AND status = 'pending';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'Withdrawal state changed during manual completion.'; END IF;

  INSERT INTO public.audit_logs (actor_id, action, resource_type, resource_id, changes)
  VALUES (p_reviewed_by, 'WITHDRAWAL_MANUAL_COMPLETED', 'seller_withdrawals', v_w.id::text,
          jsonb_build_object('seller_id', v_w.seller_id, 'amount', v_w.amount,
                             'reference', v_ref, 'note', p_note));

  RETURN jsonb_build_object('id', v_w.id, 'seller_id', v_w.seller_id, 'amount', v_w.amount,
    'phone_number', v_w.phone_number, 'status', 'completed', 'previous_status', 'pending',
    'changed', true, 'reference', v_ref);
END;
$function$;
REVOKE ALL ON FUNCTION public.complete_seller_withdrawal_manual(uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_seller_withdrawal_manual(uuid, uuid, text, text)
  TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Final escrow remainder release. The blanket "final seller payout is
--    paused" branch is replaced with a precise gate that admits ONLY the
--    atomic release_escrow_remainder RPC (it sets app.internal_ledger_op):
--    purchase order, recall_window -> completed, recall deadline elapsed,
--    a positive held reserve, and no open account-recovery claim or dispute.
--    Admins can no longer release before the deadline; the swap gate, the
--    refund-reserve guard and the current-delivery guard are unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_escrow_release_proof()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE v_order_type text; v_order_status text;
BEGIN
  IF NEW.escrow_state IS NOT DISTINCT FROM OLD.escrow_state OR NEW.escrow_state NOT IN ('recall_window', 'completed', 'refund_pending') THEN RETURN NEW; END IF;
  SELECT o.order_type, o.status INTO v_order_type, v_order_status FROM public.orders o WHERE o.id = NEW.order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Financial decision requires a linked order.'; END IF;
  IF NEW.escrow_state = 'refund_pending' THEN
    IF v_order_type IS DISTINCT FROM 'purchase' OR v_order_status IS DISTINCT FROM 'disputed' OR OLD.escrow_state IS DISTINCT FROM 'disputed' OR NEW.net_amount IS DISTINCT FROM OLD.net_amount OR NEW.held_amount IS DISTINCT FROM OLD.held_amount OR NEW.initial_release_amount IS DISTINCT FROM OLD.initial_release_amount OR OLD.completed_at IS NOT NULL OR NOT ((coalesce(OLD.held_amount, 0) > 0 AND OLD.held_amount <= OLD.net_amount) OR (coalesce(OLD.initial_release_amount, 0) = 0 AND coalesce(OLD.net_amount, 0) > 0 AND OLD.released_at IS NULL AND OLD.completed_at IS NULL)) THEN RAISE EXCEPTION 'Refund decision has no protected purchase held reserve; escalate for manual reconciliation.'; END IF;
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = NEW.order_id AND d.status IN ('open', 'under_review')) THEN RAISE EXCEPTION 'Release is blocked by an open dispute.'; END IF;
  IF v_order_type = 'swap' THEN RAISE EXCEPTION 'Swap payout is paused until both listings settle atomically.'; ELSIF v_order_type IS DISTINCT FROM 'purchase' THEN RAISE EXCEPTION 'Unknown order type; release refused.'; END IF;
  IF NEW.escrow_state = 'completed' THEN
    IF OLD.escrow_state IS DISTINCT FROM 'recall_window'
       OR v_order_status IS DISTINCT FROM 'recall_window'
       OR NEW.recall_deadline IS NULL OR NEW.recall_deadline > now()
       OR coalesce(OLD.held_amount, 0) <= 0
       OR coalesce(current_setting('app.internal_ledger_op', true), '') <> 'true'
       OR EXISTS (SELECT 1 FROM public.account_recall_claims c WHERE c.order_id = NEW.order_id AND c.status IN ('open', 'investigating')) THEN
      RAISE EXCEPTION 'Final seller payout requires the atomic recall-window release after the deadline with no open claim.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.escrow_state NOT IN ('seller_delivered', 'buyer_reviewing') OR v_order_status IS DISTINCT FROM OLD.escrow_state OR OLD.delivered_at IS NULL OR NOT EXISTS (SELECT 1 FROM public.account_deliveries d WHERE d.order_id = NEW.order_id AND d.delivery_side = 'seller' AND d.delivered_at = OLD.delivered_at) THEN RAISE EXCEPTION 'Current seller delivery is required before purchase release.'; END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_escrow_release_proof ON public.escrow_accounts;
CREATE TRIGGER trg_escrow_release_proof
  BEFORE UPDATE OF escrow_state ON public.escrow_accounts FOR EACH ROW
  EXECUTE FUNCTION public.guard_escrow_release_proof();
REVOKE ALL ON FUNCTION public.guard_escrow_release_proof()
  FROM PUBLIC, anon, authenticated;

COMMIT;

-- ============================================================================
-- CASE 1 (KES 1,400, order EFM-MWZKQL81-713) — outcome: TRANSFER VERIFIED PAID
-- ============================================================================
-- USE ONLY AFTER the Till statement / Paywave dashboard confirms the KES 1,400
-- actually reached Till 1572931 around 2026-11-28 01:50 EAT from 254794400365.
--
-- What this does:
--   * Closes the pending payment as 'cancelled' (terminal state consistent with
--     the already-cancelled order; the payments enum has no 'refunded' state).
--   * Records the statement-backed disposition in raw_callback (claim preserved)
--     + an audit row + a buyer notification.
--   * NEVER marks a payment completed, NEVER inserts a settlement receipt,
--     NEVER moves wallet balances or touches the listing.
--
-- The external refund itself (if disposition = 'refund') must ALREADY have been
-- sent and verified before running this: you record reality, not intent.
--
-- DRY RUN BY DEFAULT: the final line is ROLLBACK. Review the dry-run output,
-- then replace ROLLBACK with COMMIT to apply. Aborts if any state changed.
-- ============================================================================
BEGIN;

DO $$
DECLARE
  -- ===================== OPERATOR INPUTS (required) =========================
  v_statement_ref text := 'REPLACE_WITH_TILL_STATEMENT_REFERENCE'; -- statement tx id of the verified KES 1,400 credit
  v_disposition   text := 'REPLACE_refund_or_owner_test_retained'; -- 'refund' | 'owner_test_retained'
  v_refund_ref    text := 'REPLACE_WITH_REFUND_RECEIPT';           -- M-Pesa refund receipt; REQUIRED for 'refund'
  v_operator_note text := '';                                      -- optional extra context
  -- ==========================================================================
  v_payment_id uuid := '751ec525-8f03-4820-8899-04e3e005ddbd';
  v_order_id   uuid := '613f9deb-d5c8-49ad-a980-976747f6022e';
  v_escrow_id  uuid := '33b4486a-b732-4df7-831d-bc018b0863c7';
  v_operator   uuid := '703a311e-7526-48e7-b2c8-606000a1c916'; -- marketadmin (super_admin)
  v_buyer      uuid := '6e80aefa-895f-408e-9dcc-882891a8a88e'; -- twomanacconly
  v_pay   public.payments%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_esc   public.escrow_accounts%ROWTYPE;
  v_recon jsonb;
  v_desc  text;
  v_notice text;
BEGIN
  -- Operator-input guards: refuse to run with placeholders.
  IF v_statement_ref LIKE 'REPLACE%' OR length(btrim(v_statement_ref)) < 4 THEN
    RAISE EXCEPTION 'Enter the Till statement reference for the verified KES 1,400 credit.';
  END IF;
  IF v_disposition NOT IN ('refund', 'owner_test_retained') THEN
    RAISE EXCEPTION 'Set v_disposition to refund or owner_test_retained.';
  END IF;
  IF v_disposition = 'refund' THEN
    v_refund_ref := upper(btrim(v_refund_ref));
    IF v_refund_ref LIKE 'REPLACE%' OR v_refund_ref !~ '^[A-Z0-9_-]{4,64}$' THEN
      RAISE EXCEPTION 'Enter the exact M-Pesa refund receipt (already sent and verified) before recording a refund.';
    END IF;
  END IF;

  -- Fail-closed state assertions (row-locked).
  SELECT * INTO v_pay FROM public.payments WHERE id = v_payment_id FOR UPDATE;
  IF NOT FOUND OR v_pay.status <> 'pending' THEN
    RAISE EXCEPTION 'Payment % is no longer pending; state changed — re-review before acting.', v_payment_id;
  END IF;
  IF v_pay.order_id <> v_order_id OR v_pay.amount <> 1400.00 THEN
    RAISE EXCEPTION 'Payment identity/amount mismatch; refusing to write.';
  END IF;
  IF v_pay.raw_callback->>'buyer_submitted_receipt' IS DISTINCT FROM 'UYYFFHIIK' THEN
    RAISE EXCEPTION 'The stored buyer claim changed; re-review before acting.';
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = v_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.status <> 'cancelled' THEN
    RAISE EXCEPTION 'Order is not cancelled; re-review before acting.';
  END IF;
  SELECT * INTO v_esc FROM public.escrow_accounts WHERE id = v_escrow_id FOR UPDATE;
  IF NOT FOUND OR v_esc.escrow_state <> 'cancelled' OR coalesce(v_esc.held_amount, 0) <> 0 THEN
    RAISE EXCEPTION 'Escrow is not a zero-held cancelled row; re-review before acting.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.mpesa_settlement_receipts
    WHERE entity_id::text = v_payment_id::text OR receipt_number = 'UYYFFHIIK'
  ) THEN
    RAISE EXCEPTION 'A settlement receipt already exists; this script is only for un-settled claims.';
  END IF;

  v_recon := jsonb_build_object(
    'statement_reconciliation', jsonb_build_object(
      'verified', true,
      'statement_reference', btrim(v_statement_ref),
      'verified_amount', 1400.00,
      'currency', 'KES',
      'disposition', v_disposition,
      'refund_reference', CASE WHEN v_disposition = 'refund' THEN v_refund_ref ELSE NULL END,
      'operator_note', nullif(btrim(v_operator_note), ''),
      'reconciled_by', v_operator,
      'reconciled_at', now()
    )
  );

  v_desc := CASE WHEN v_disposition = 'refund'
    THEN 'Statement-verified Till payment; order cancelled before escrow funding; KES 1400 returned to buyer, refund receipt ' || v_refund_ref
    ELSE 'Statement-verified owner test payment; order cancelled before escrow funding; funds retained in Till by owner decision (test transaction)'
  END;

  UPDATE public.payments
     SET status = 'cancelled',
         result_desc = v_desc,
         raw_callback = coalesce(raw_callback, '{}'::jsonb) || v_recon
   WHERE id = v_payment_id AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Concurrent change on the payment row; aborting.';
  END IF;

  INSERT INTO public.audit_logs
    (id, actor_id, action, resource_type, resource_id, changes, created_at, admin_id)
  VALUES
    (gen_random_uuid(), v_operator, 'payment_statement_reconciliation', 'payment', v_payment_id::text,
     jsonb_build_object('order_id', v_order_id, 'order_number', 'EFM-MWZKQL81-713',
                        'outcome', 'verified_paid', 'evidence', v_recon->'statement_reconciliation'),
     now(), v_operator);

  v_notice := CASE WHEN v_disposition = 'refund'
    THEN 'Your KES 1,400 payment for order EFM-MWZKQL81-713 was verified against the Till statement. The order had been cancelled before escrow was funded, so the full KES 1,400 was returned to you (refund receipt ' || v_refund_ref || '). No platform fee was kept. The squad is still listed if you want to check out again.'
    ELSE 'Statement reconciliation for order EFM-MWZKQL81-713 is complete: the KES 1,400 test payment was verified and, as an owner test transaction, retained in the Till by owner decision. The order remains cancelled and no escrow was funded.'
  END;

  INSERT INTO public.notifications
    (id, recipient_id, type, title, message, action_url, is_read, created_at)
  VALUES
    (gen_random_uuid(), v_buyer, 'order_update',
     'Payment reconciled — EFM-MWZKQL81-713', v_notice,
     '/orders/' || v_order_id::text, false, now());
END $$;

ROLLBACK; -- DRY RUN. Replace this line with COMMIT only after reviewing the evidence and the operator inputs.

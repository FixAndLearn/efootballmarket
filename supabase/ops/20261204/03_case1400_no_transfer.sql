-- ============================================================================
-- CASE 1 (KES 1,400, order EFM-MWZKQL81-713) — outcome: NO TRANSFER FOUND
-- ============================================================================
-- USE ONLY AFTER checking the Till 1572931 statement for 2026-11-28 (window
-- 01:30–03:00 EAT, ideally the whole day) AND the Paywave dashboard for
-- FCID2811202601503125251, and finding NO KES 1,400 credit / no receipt
-- UYYFFHIIK. The statement-check summary must be written below.
--
-- What this does:
--   * Closes the pending payment as 'failed' with the reconciliation note.
--   * Preserves the buyer's original claim untouched (evidence appended only).
--   * Audit row + buyer notification (no funds received; do not pay again).
--   * NEVER touches the order, escrow, listing, wallets or settlement receipts.
--
-- DRY RUN BY DEFAULT: the final line is ROLLBACK. Review, then replace with
-- COMMIT to apply. Aborts if any state changed since the 2026-12-04 review.
-- ============================================================================
BEGIN;

DO $$
DECLARE
  -- ===================== OPERATOR INPUT (required) ==========================
  v_statement_note text := 'REPLACE_WITH_STATEMENT_CHECK_SUMMARY';
  -- Example: 'Till 1572931 statement 2026-11-28 00:00-23:59 EAT reviewed; no
  -- KES 1400 credit from 254794400365; receipt UYYFFHIIK absent; Paywave
  -- FCID2811202601503125251 shows no successful collection.'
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
BEGIN
  IF v_statement_note LIKE 'REPLACE%' OR length(btrim(v_statement_note)) < 20 THEN
    RAISE EXCEPTION 'Write the statement-check summary (what was checked, which window, what was found) before closing this claim.';
  END IF;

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
    RAISE EXCEPTION 'A settlement receipt exists — money may actually have settled. Do NOT mark failed; re-review.';
  END IF;

  v_recon := jsonb_build_object(
    'statement_reconciliation', jsonb_build_object(
      'verified', false,
      'outcome', 'no_transfer_found',
      'statement_check', btrim(v_statement_note),
      'reconciled_by', v_operator,
      'reconciled_at', now()
    )
  );

  UPDATE public.payments
     SET status = 'failed',
         result_desc = 'Statement reconciliation: no matching Till transfer for claimed receipt UYYFFHIIK (KES 1400). Order already cancelled; no funds received.',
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
                        'outcome', 'no_transfer_found', 'evidence', v_recon->'statement_reconciliation'),
     now(), v_operator);

  INSERT INTO public.notifications
    (id, recipient_id, type, title, message, action_url, is_read, created_at)
  VALUES
    (gen_random_uuid(), v_buyer, 'order_update',
     'Payment review closed — EFM-MWZKQL81-713',
     'Escrow Desk reconciliation found no Till transfer matching receipt UYYFFHIIK (KES 1,400) for order EFM-MWZKQL81-713, and the order is cancelled. No funds were received, so no refund is due. If you believe this is wrong, contact support with your full M-Pesa confirmation message. Do not pay again for this cancelled order.',
     '/orders/' || v_order_id::text, false, now());
END $$;

ROLLBACK; -- DRY RUN. Replace this line with COMMIT only after reviewing the evidence and the statement-check summary.

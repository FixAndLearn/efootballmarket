-- ============================================================================
-- CASE 1 (KES 400, order EFM-MXA5FHWU-568) — prompt delivered, owner cancelled
-- ============================================================================
-- USE ONLY AFTER checking the Till 1572931 statement (window: 2026-12-05
-- 08:00–10:00 EAT, and Dec 5 onward for any later manual transfer) AND the
-- Paywave dashboard for FCID0512202611484012894, and finding NO KES 400 credit
-- from +254794400365. The statement-check summary must be written below.
--
-- What this does:
--   * Closes the pending STK intent as 'failed' with the reconciliation note.
--   * Order payment_pending -> cancelled and escrow pending -> cancelled.
--   * Audit rows + buyer notification. Listing untouched (published).
--   * NEVER moves wallet balances, never creates settlement receipts.
--
-- DRY RUN BY DEFAULT: the final line is ROLLBACK. Replace with COMMIT only
-- after reviewing the dry-run and the statement-check summary.
-- ============================================================================
BEGIN;

DO $$
DECLARE
  -- ===================== OPERATOR INPUT (required) ==========================
  v_statement_note text := 'REPLACE_WITH_STATEMENT_CHECK_SUMMARY';
  -- Example: 'Till 1572931 statement 2026-12-05 00:00 EAT - 2026-12-06 reviewed;
  -- no KES 400 credit from 254794400365; the owner confirms the STK prompt
  -- (FCID0512202611484012894) was delivered on 2026-12-05 and cancelled at
  -- the phone; Paywave shows no successful collection.'
  -- ==========================================================================
  v_payment_id uuid := '2d48296f-a6b4-4e4f-af55-b430cbb5764e';
  v_order_id   uuid := '3dcbaa84-b2e3-4d73-8bcb-3767cf8a6c52';
  v_escrow_id  uuid := '7c0f8fc4-96f2-4d4e-8684-158b73a3663e';
  v_listing_id uuid := 'f8ea8dc6-606c-4c25-98cc-77ec0d83598c';
  v_operator   uuid := '703a311e-7526-48e7-b2c8-606000a1c916'; -- marketadmin, also the buyer
  v_buyer      uuid := '703a311e-7526-48e7-b2c8-606000a1c916';
  v_checkout   text := 'FCID0512202611484012894';
  v_pay   public.payments%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_esc   public.escrow_accounts%ROWTYPE;
  v_list  public.listings%ROWTYPE;
  v_recon jsonb;
BEGIN
  IF v_statement_note LIKE 'REPLACE%' OR length(btrim(v_statement_note)) < 20 THEN
    RAISE EXCEPTION 'Write the statement-check summary (what was checked, which window, what was found) before closing this claim.';
  END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = v_payment_id FOR UPDATE;
  IF NOT FOUND OR v_pay.status <> 'pending' THEN
    RAISE EXCEPTION 'Payment % is no longer pending; state changed — re-review.', v_payment_id;
  END IF;
  IF v_pay.order_id <> v_order_id OR v_pay.amount <> 400.00
     OR v_pay.checkout_request_id IS DISTINCT FROM v_checkout THEN
    RAISE EXCEPTION 'Payment identity/amount/checkout mismatch; refusing to write.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.mpesa_settlement_receipts WHERE entity_id::text = v_payment_id::text) THEN
    RAISE EXCEPTION 'A settlement receipt exists — money may actually have settled. Do NOT mark failed; re-review.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.status <> 'payment_pending' OR v_order.buyer_id <> v_buyer
     OR v_order.total_amount <> 400.00 OR v_order.order_type <> 'purchase'
     OR v_order.checkout_protocol_version <> 2 THEN
    RAISE EXCEPTION 'Order state/identity/amount/protocol mismatch; re-review.';
  END IF;

  SELECT * INTO v_esc FROM public.escrow_accounts WHERE id = v_escrow_id FOR UPDATE;
  IF NOT FOUND OR v_esc.order_id <> v_order_id OR v_esc.escrow_state <> 'pending'
     OR coalesce(v_esc.held_amount, 0) <> 0 OR coalesce(v_esc.initial_release_amount, 0) <> 0
     OR v_esc.released_at IS NOT NULL OR v_esc.refunded_at IS NOT NULL THEN
    RAISE EXCEPTION 'Escrow is not an unfunded pending row; re-review.';
  END IF;

  SELECT * INTO v_list FROM public.listings WHERE id = v_listing_id FOR UPDATE;
  IF NOT FOUND OR v_list.status <> 'published'
     OR (v_list.reserved_order_id IS NOT NULL AND v_list.reserved_order_id <> v_order_id) THEN
    RAISE EXCEPTION 'Listing state changed (another checkout may hold it); re-review.';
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
         result_desc = 'Statement reconciliation: prompt FCID0512202611484012894 delivered but cancelled by the user; no matching Till transfer. No funds received.',
         raw_callback = coalesce(raw_callback, '{}'::jsonb) || v_recon
   WHERE id = v_payment_id AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Concurrent change on the payment row; aborting.';
  END IF;

  UPDATE public.orders
     SET status = 'cancelled', updated_at = now()
   WHERE id = v_order_id AND status = 'payment_pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Concurrent change on the order row; aborting.';
  END IF;

  UPDATE public.escrow_accounts
     SET escrow_state = 'cancelled', updated_at = now()
   WHERE id = v_escrow_id AND escrow_state = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Concurrent change on the escrow row; aborting.';
  END IF;

  INSERT INTO public.audit_logs
    (id, actor_id, action, resource_type, resource_id, changes, created_at, admin_id)
  VALUES
    (gen_random_uuid(), v_operator, 'order_cancelled_after_reconciliation', 'orders', v_order_id::text,
     jsonb_build_object('order_number', 'EFM-MXA5FHWU-568', 'escrow_id', v_escrow_id,
                        'listing_id', v_listing_id, 'payment_id', v_payment_id, 'evidence', v_recon),
     now(), v_operator);

  INSERT INTO public.audit_logs
    (id, actor_id, action, resource_type, resource_id, changes, created_at, admin_id)
  VALUES
    (gen_random_uuid(), v_operator, 'payment_statement_reconciliation', 'payment', v_payment_id::text,
     jsonb_build_object('order_id', v_order_id, 'order_number', 'EFM-MXA5FHWU-568',
                        'outcome', 'no_transfer_found', 'evidence', v_recon->'statement_reconciliation'),
     now(), v_operator);

  INSERT INTO public.notifications
    (id, recipient_id, type, title, message, action_url, is_read, created_at)
  VALUES
    (gen_random_uuid(), v_buyer, 'order_update',
     'Payment review closed — EFM-MXA5FHWU-568',
     'Escrow Desk reconciliation found no Till transfer for the KES 400 STK prompt you cancelled (order EFM-MXA5FHWU-568). The order and escrow are cancelled and no funds were taken. If you believe a transfer went through, contact support with the full M-Pesa message immediately — do not pay again for this order.',
     '/orders/' || v_order_id::text, false, now());
END $$;

ROLLBACK; -- DRY RUN. Replace this line with COMMIT only after reviewing the evidence and the statement-check summary.

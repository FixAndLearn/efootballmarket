-- ============================================================================
-- CASE 3 (KES 200, order EFM-MX9JINXP-641) — abandoned before any attempt
-- ============================================================================
-- USE ONLY AFTER checking the Till 1572931 statement (window: 2026-12-04
-- 22:00 EAT → 2026-12-06, and any later manual transfer) and finding NO
-- KES 200 credit from +254794400365 for this checkout. A missing payment row
-- does NOT by itself disprove a manual Till transfer — the statement check is
-- mandatory; write its summary below.
--
-- What this does:
--   * Order payment_pending -> cancelled and escrow pending -> cancelled.
--   * Audit row + buyer notification. Listing untouched (published).
--   * Refuses to run if ANY payment row has appeared for this order.
--   * NEVER moves wallet balances, never creates payments or receipts.
--
-- DRY RUN BY DEFAULT: the final line is ROLLBACK. Replace with COMMIT only
-- after reviewing the dry-run and the statement-check summary.
-- ============================================================================
BEGIN;

DO $$
DECLARE
  -- ===================== OPERATOR INPUT (required) ==========================
  v_statement_note text := 'REPLACE_WITH_STATEMENT_CHECK_SUMMARY';
  -- Example: 'Till 1572931 statement 2026-12-04 22:00 EAT - 2026-12-06 reviewed;
  -- no KES 200 credit from 254794400365; owner confirms the 22:13 EAT checkout
  -- was abandoned with no manual transfer.'
  -- ==========================================================================
  v_order_id   uuid := 'dae0f4a7-2606-43b1-a07b-6fee5b57e678';
  v_escrow_id  uuid := 'c681f88d-28fb-4bd4-8c86-e7b7a344ef6f';
  v_listing_id uuid := 'f25f97e5-94dc-4b5e-93af-613ee5457f98';
  v_operator   uuid := '703a311e-7526-48e7-b2c8-606000a1c916'; -- marketadmin (super_admin), also the buyer
  v_buyer      uuid := '703a311e-7526-48e7-b2c8-606000a1c916';
  v_order public.orders%ROWTYPE;
  v_esc   public.escrow_accounts%ROWTYPE;
  v_list  public.listings%ROWTYPE;
  v_recon jsonb;
BEGIN
  IF v_statement_note LIKE 'REPLACE%' OR length(btrim(v_statement_note)) < 20 THEN
    RAISE EXCEPTION 'Write the statement-check summary (what was checked, which window, what was found) before cancelling.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.status <> 'payment_pending' OR v_order.buyer_id <> v_buyer
     OR v_order.total_amount <> 200.00 OR v_order.order_type <> 'purchase'
     OR v_order.checkout_protocol_version <> 2 THEN
    RAISE EXCEPTION 'Order state/identity/amount/protocol mismatch; re-review.';
  END IF;

  -- No payment attempt was ever recorded; money may not have moved at all.
  IF EXISTS (SELECT 1 FROM public.payments WHERE order_id = v_order_id) THEN
    RAISE EXCEPTION 'A payment row now exists for this order; a provider attempt may settle — re-review, do not cancel.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.mpesa_settlement_receipts WHERE entity_id::text = v_order_id::text) THEN
    RAISE EXCEPTION 'A settlement receipt references this order; re-review, do not cancel.';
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
    'outcome', 'abandoned_checkout_cancelled',
    'statement_check', btrim(v_statement_note),
    'payment_rows', 0,
    'reconciled_by', v_operator,
    'reconciled_at', now()
  );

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
     jsonb_build_object('order_number', 'EFM-MX9JINXP-641', 'escrow_id', v_escrow_id,
                        'listing_id', v_listing_id, 'evidence', v_recon),
     now(), v_operator);

  INSERT INTO public.notifications
    (id, recipient_id, type, title, message, action_url, is_read, created_at)
  VALUES
    (gen_random_uuid(), v_buyer, 'order_update',
     'Checkout closed — EFM-MX9JINXP-641',
     'The abandoned KES 200 checkout for order EFM-MX9JINXP-641 is cancelled with no transfer found on the Till 1572931 statement. No funds were taken and the listing stays published. If you believe a transfer went through, contact support with the full M-Pesa message immediately.',
     '/orders/' || v_order_id::text, false, now());
END $$;

ROLLBACK; -- DRY RUN. Replace this line with COMMIT only after reviewing the evidence and the statement-check summary.

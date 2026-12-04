-- ============================================================================
-- CASE 2 (KES 1,100, order EFM-MX4WP1U1-299) — cancel abandoned checkout
-- ============================================================================
-- USE ONLY AFTER confirming NO KES 1,100 transfer reached Till 1572931 for this
-- checkout (Till statement 2026-12-01 19:00 EAT through 2026-12-02; the buyer is
-- the owner's own marketadmin account, phone +254794400365). A missing payment
-- row does NOT by itself disprove a manual Till transfer — the statement check
-- is mandatory and its summary must be written below.
--
-- What this does:
--   * Order payment_pending -> cancelled and escrow pending -> cancelled,
--     atomically, with row locks and full state assertions.
--   * Audit row + buyer notification.
--   * Listing untouched: it is published with no reservation; the
--     sync_listing_reservation trigger is a no-op safety net.
--   * NEVER moves wallet balances, never creates payments or receipts.
--
-- DRY RUN BY DEFAULT: the final line is ROLLBACK. Review, then replace with
-- COMMIT to apply. Aborts if any state changed since the 2026-12-04 review.
-- ============================================================================
BEGIN;

DO $$
DECLARE
  -- ===================== OPERATOR INPUT (required) ==========================
  v_statement_note text := 'REPLACE_WITH_STATEMENT_CHECK_SUMMARY';
  -- Example: 'Till 1572931 statement 2026-12-01 19:00 EAT - 2026-12-02 reviewed;
  -- no KES 1100 credit from +254794400365; owner confirms abandoned test
  -- checkout with no manual transfer.'
  -- ==========================================================================
  v_order_id   uuid := '00fb9005-e8f5-4fd7-923a-64c12a6bab35';
  v_escrow_id  uuid := 'ee812cca-9752-45e7-8ddd-55a16a068eb6';
  v_listing_id uuid := 'ea667c18-b873-4eba-8141-bbdcb95195e8';
  v_operator   uuid := '703a311e-7526-48e7-b2c8-606000a1c916'; -- marketadmin (super_admin), also the buyer
  v_order public.orders%ROWTYPE;
  v_esc   public.escrow_accounts%ROWTYPE;
  v_list  public.listings%ROWTYPE;
  v_recon jsonb;
BEGIN
  IF v_statement_note LIKE 'REPLACE%' OR length(btrim(v_statement_note)) < 20 THEN
    RAISE EXCEPTION 'Write the statement-check summary (what was checked, which window, what was found) before cancelling.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.status <> 'payment_pending' THEN
    RAISE EXCEPTION 'Order % is no longer payment_pending; state changed — re-review before acting.', v_order_id;
  END IF;
  IF v_order.buyer_id <> v_operator OR v_order.total_amount <> 1100.00
     OR v_order.order_type <> 'purchase' OR v_order.checkout_protocol_version <> 1 THEN
    RAISE EXCEPTION 'Order identity/amount/type/protocol mismatch; refusing to write.';
  END IF;

  -- No payment attempt was ever recorded, and nothing may have settled.
  IF EXISTS (SELECT 1 FROM public.payments WHERE order_id = v_order_id) THEN
    RAISE EXCEPTION 'A payment row now exists for this order; a provider attempt may settle — re-review, do not cancel.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.mpesa_settlement_receipts WHERE entity_id::text = v_order_id::text) THEN
    RAISE EXCEPTION 'A settlement receipt references this order; re-review, do not cancel.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.listing_payment_review_observations WHERE order_id = v_order_id) THEN
    RAISE EXCEPTION 'Payment-review observations exist for this order; re-review before cancelling.';
  END IF;

  SELECT * INTO v_esc FROM public.escrow_accounts WHERE id = v_escrow_id FOR UPDATE;
  IF NOT FOUND OR v_esc.order_id <> v_order_id OR v_esc.escrow_state <> 'pending'
     OR coalesce(v_esc.held_amount, 0) <> 0 OR coalesce(v_esc.initial_release_amount, 0) <> 0
     OR v_esc.released_at IS NOT NULL OR v_esc.refunded_at IS NOT NULL THEN
    RAISE EXCEPTION 'Escrow is not an unfunded pending row; re-review before acting.';
  END IF;

  SELECT * INTO v_list FROM public.listings WHERE id = v_listing_id FOR UPDATE;
  IF NOT FOUND OR v_list.status <> 'published'
     OR (v_list.reserved_order_id IS NOT NULL AND v_list.reserved_order_id <> v_order_id) THEN
    RAISE EXCEPTION 'Listing state changed (another checkout may hold it); re-review before acting.';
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
     jsonb_build_object('order_number', 'EFM-MX4WP1U1-299', 'escrow_id', v_escrow_id,
                        'listing_id', v_listing_id, 'evidence', v_recon),
     now(), v_operator);

  INSERT INTO public.notifications
    (id, recipient_id, type, title, message, action_url, is_read, created_at)
  VALUES
    (gen_random_uuid(), v_order.buyer_id, 'order_update',
     'Checkout closed — EFM-MX4WP1U1-299',
     'Checkout EFM-MX4WP1U1-299 (KES 1,100) was closed as abandoned after statement-backed reconciliation found no payment. No funds were moved. The squad was not sold and remains listed; a fresh checkout can be started if still wanted.',
     '/orders/' || v_order_id::text, false, now());
END $$;

ROLLBACK; -- DRY RUN. Replace this line with COMMIT only after reviewing the evidence and the statement-check summary.

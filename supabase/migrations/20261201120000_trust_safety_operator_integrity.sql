-- Operator safety: verified fraud reports no longer expose raw phone/evidence
-- through direct PostgREST reads; seller trust review becomes a single database
-- transaction; financial queue totals cannot silently stop at API row limits.
-- No customer rows are rewritten by this migration.
BEGIN;

ALTER TABLE public.scammer_reports
  ADD COLUMN IF NOT EXISTS public_summary text,
  ADD COLUMN IF NOT EXISTS review_reason text;
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'scammer_reports_public_summary_length_check'
                 AND conrelid = 'public.scammer_reports'::regclass) THEN
    ALTER TABLE public.scammer_reports ADD CONSTRAINT scammer_reports_public_summary_length_check
      CHECK (public_summary IS NULL OR char_length(public_summary) BETWEEN 30 AND 500);
  END IF;
END $do$;

-- Previous releases granted column-level SELECT to anon/authenticated. A table-
-- level REVOKE alone does not remove those grants: explicitly revoke EACH
-- column as well, including the raw phone, evidence and reporter contact.
REVOKE SELECT ON TABLE public.scammer_reports FROM PUBLIC, anon, authenticated;
REVOKE SELECT (
  id, phone_number, username_alias, platform_source, incident_summary,
  public_summary, review_reason, amount_scammed_kes, evidence_notes, reporter_contact,
  verified_status, reviewed_by, created_at, updated_at
) ON TABLE public.scammer_reports FROM PUBLIC, anon, authenticated;
-- The public API is the sole sanitized reader; a future accidental table
-- grant must not revive direct access to historical raw evidence.
DROP POLICY IF EXISTS "Public read verified scammer reports" ON public.scammer_reports;

-- Publication, removal and audit happen in the SAME transaction. A failed
-- audit write aborts the status change; unpublished evidence stays private.
CREATE OR REPLACE FUNCTION public.audit_scammer_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp AS $function$
BEGIN
  IF NEW.verified_status = OLD.verified_status THEN RETURN NEW; END IF;
  IF NOT (
    (OLD.verified_status = 'pending' AND NEW.verified_status IN ('verified', 'dismissed')) OR
    (OLD.verified_status = 'verified' AND NEW.verified_status = 'appealed_removed')
  ) THEN RAISE EXCEPTION 'Invalid incident review transition.'; END IF;
  IF NEW.reviewed_by IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = NEW.reviewed_by AND p.is_suspended IS NOT TRUE
      AND (p.role IN ('admin', 'super_admin') OR EXISTS (
        SELECT 1 FROM public.user_roles ur WHERE ur.user_id = p.id AND ur.role_id IN ('admin', 'super_admin')
      ))
  ) THEN RAISE EXCEPTION 'An active administrator must review incidents.'; END IF;
  IF NEW.verified_status = 'verified' THEN
    IF char_length(btrim(coalesce(NEW.evidence_notes, ''))) < 20 OR
       char_length(btrim(coalesce(NEW.public_summary, ''))) < 30
    THEN RAISE EXCEPTION 'Verified incidents require evidence and a separate public summary.'; END IF;
  ELSIF char_length(btrim(coalesce(NEW.review_reason, ''))) < 10 THEN
    RAISE EXCEPTION 'Dismissals and removals require a reason.';
  END IF;
  INSERT INTO public.audit_logs(actor_id, action, resource_type, resource_id, changes)
    VALUES (NEW.reviewed_by, 'SCAMMER_REPORT_MODERATED', 'scammer_reports', NEW.id::text,
      jsonb_build_object('from_status', OLD.verified_status, 'to_status', NEW.verified_status));
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS trg_scammer_review_audit ON public.scammer_reports;
CREATE TRIGGER trg_scammer_review_audit
  AFTER UPDATE OF verified_status ON public.scammer_reports
  FOR EACH ROW EXECUTE FUNCTION public.audit_scammer_review();
REVOKE ALL ON FUNCTION public.audit_scammer_review() FROM PUBLIC, anon, authenticated;

-- Do not leave the seller's needs-info request open while creating another.
CREATE UNIQUE INDEX IF NOT EXISTS seller_verification_requests_one_active_per_seller_idx
  ON public.seller_verification_requests(seller_id)
  WHERE status IN ('pending', 'under_review', 'needs_info');
DROP INDEX IF EXISTS public.seller_verification_requests_one_open_per_seller_idx;

CREATE OR REPLACE FUNCTION public.apply_efm_trust_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp AS $function$
DECLARE
  v_actor uuid;
  v_title text;
  v_message text;
  v_rows integer;
BEGIN
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF NEW.seller_id IS DISTINCT FROM OLD.seller_id THEN
    RAISE EXCEPTION 'A trust request cannot change seller.';
  END IF;
  IF NOT (
    (OLD.status = 'pending' AND NEW.status IN ('under_review', 'needs_info', 'approved', 'rejected')) OR
    (OLD.status = 'under_review' AND NEW.status IN ('needs_info', 'approved', 'rejected')) OR
    (OLD.status = 'needs_info' AND NEW.status IN ('pending', 'under_review', 'approved', 'rejected')) OR
    (OLD.status = 'approved' AND NEW.status = 'revoked')
  ) THEN
    RAISE EXCEPTION 'Invalid trust review transition.';
  END IF;

  IF OLD.status = 'needs_info' AND NEW.status = 'pending' THEN
    -- Only the server's seller-resubmission path uses this transition. Retain
    -- the previous reviewer note; do not send a duplicate notice to the seller.
    IF NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by THEN
      RAISE EXCEPTION 'A seller response cannot change the reviewer.';
    END IF;
    v_actor := NEW.seller_id;
  ELSE
    IF NEW.reviewed_by IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = NEW.reviewed_by
        AND p.is_suspended IS NOT TRUE AND
        (p.role IN ('admin', 'super_admin') OR EXISTS (
           SELECT 1 FROM public.user_roles ur WHERE ur.user_id = p.id AND ur.role_id IN ('admin', 'super_admin')
        ))
    ) THEN
      RAISE EXCEPTION 'An active administrator must review this request.';
    END IF;
    v_actor := NEW.reviewed_by;
    IF NEW.status = 'approved' AND char_length(btrim(coalesce(NEW.admin_note, ''))) < 20 THEN
      RAISE EXCEPTION 'Approval requires a recorded contact and live-check note.';
    END IF;
    IF NEW.status IN ('needs_info', 'rejected', 'revoked')
       AND char_length(btrim(coalesce(NEW.admin_note, ''))) < 10 THEN
      RAISE EXCEPTION 'A decision requires an explanatory note.';
    END IF;
  END IF;

  IF NEW.status = 'approved' THEN
    UPDATE public.profiles SET is_efm_trust_verified = true, efm_trust_verified_at = now()
      WHERE id = NEW.seller_id AND is_suspended IS NOT TRUE AND is_efm_trust_verified = false;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN RAISE EXCEPTION 'Seller badge is already active or the profile is ineligible.'; END IF;
  ELSIF NEW.status = 'revoked' THEN
    UPDATE public.profiles SET is_efm_trust_verified = false, efm_trust_verified_at = NULL
      WHERE id = NEW.seller_id AND is_efm_trust_verified = true;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN RAISE EXCEPTION 'Seller badge is not active.'; END IF;
  END IF;

  IF NEW.status <> 'pending' THEN
    v_title := CASE NEW.status
      WHEN 'approved' THEN 'EFM Trust Check approved'
      WHEN 'needs_info' THEN 'One more detail needed for your Trust Check'
      WHEN 'rejected' THEN 'EFM Trust Check update'
      WHEN 'revoked' THEN 'EFM Trust Check removed'
      ELSE 'EFM Trust Check in review' END;
    v_message := CASE NEW.status
      WHEN 'approved' THEN 'Your EFM contact and live in-game check passed. Your public EFM Checked mark is now active; this is not a guarantee of every listing.'
      WHEN 'needs_info' THEN 'The reviewer needs more information. Sign in to read the note and update your existing request.'
      WHEN 'rejected' THEN 'Your request was not approved. Sign in to read the review note.'
      WHEN 'revoked' THEN 'Your EFM Checked mark was removed. Sign in to read the review note.'
      ELSE 'An administrator started reviewing your request.' END;
    INSERT INTO public.notifications(recipient_id, type, title, message, action_url, is_read)
      VALUES(NEW.seller_id, 'seller_verification', v_title, v_message, '/seller/verification', false);
  END IF;

  INSERT INTO public.audit_logs(actor_id, action, resource_type, resource_id, changes)
    VALUES(v_actor, CASE WHEN NEW.status = 'pending' THEN 'EFM_TRUST_SELLER_RESUBMITTED'
                  ELSE 'EFM_SELLER_TRUST_' || upper(NEW.status) END,
           'seller_verification_requests', NEW.id::text,
           jsonb_build_object('seller_id', NEW.seller_id, 'from_status', OLD.status, 'to_status', NEW.status));
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_efm_trust_review ON public.seller_verification_requests;
CREATE TRIGGER trg_efm_trust_review
  AFTER UPDATE OF status ON public.seller_verification_requests
  FOR EACH ROW EXECUTE FUNCTION public.apply_efm_trust_review();
REVOKE ALL ON FUNCTION public.apply_efm_trust_review() FROM PUBLIC, anon, authenticated;

-- Exact, service-only financial totals avoid the PostgREST default row cap.
CREATE OR REPLACE FUNCTION public.admin_queue_financial_totals()
RETURNS TABLE(pending_withdrawals bigint, pending_withdrawals_sum numeric,
              refund_pending bigint, refund_reserve_sum numeric)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $function$
  SELECT
    (SELECT count(*) FROM public.seller_withdrawals WHERE status IN ('pending', 'processing')),
    (SELECT coalesce(sum(amount), 0) FROM public.seller_withdrawals WHERE status IN ('pending', 'processing')),
    (SELECT count(*) FROM public.escrow_accounts WHERE escrow_state = 'refund_pending'),
    (SELECT coalesce(sum(CASE
      WHEN coalesce(held_amount, 0) > 0 THEN held_amount
      WHEN coalesce(initial_release_amount, 0) = 0 THEN net_amount
      ELSE 0 END), 0)
     FROM public.escrow_accounts WHERE escrow_state = 'refund_pending');
$function$;
REVOKE ALL ON FUNCTION public.admin_queue_financial_totals() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_queue_financial_totals() TO service_role;

-- A manual M-Pesa transfer is performed outside this database. After an
-- operator verifies its receipt, completing the internal ledger must be one
-- transaction: never mark escrow refunded while a reserve debit or audit fails.
-- Prevent the same receipt reference from being recorded for two orders.
CREATE UNIQUE INDEX IF NOT EXISTS audit_logs_manual_refund_reference_idx
  ON public.audit_logs ((changes ->> 'refund_reference'))
  WHERE action = 'ESCROW_MANUAL_REFUND_COMPLETED' AND changes ? 'refund_reference';

CREATE OR REPLACE FUNCTION public.complete_manual_buyer_refund(
  p_order_id uuid, p_admin_id uuid, p_refund_reference text, p_note text DEFAULT NULL
)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_escrow public.escrow_accounts%ROWTYPE;
  v_amount numeric;
  v_ref text := upper(btrim(coalesce(p_refund_reference, '')));
  v_rows integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required.';
  END IF;
  IF p_order_id IS NULL OR p_admin_id IS NULL OR v_ref !~ '^[A-Z0-9_-]{4,64}$'
     OR char_length(coalesce(p_note, '')) > 500 THEN
    RAISE EXCEPTION 'Invalid manual refund details.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = p_admin_id AND p.is_suspended IS NOT TRUE
      AND (p.role IN ('admin', 'super_admin') OR EXISTS (
        SELECT 1 FROM public.user_roles ur WHERE ur.user_id = p.id AND ur.role_id IN ('admin', 'super_admin')
      ))
  ) THEN RAISE EXCEPTION 'An active administrator must complete manual refunds.'; END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found.'; END IF;
  SELECT * INTO v_escrow FROM public.escrow_accounts WHERE order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Escrow account not found.'; END IF;
  IF v_order.status <> 'refunded' OR v_escrow.escrow_state <> 'refund_pending' THEN
    RAISE EXCEPTION 'Refund state changed; check the ledger before retrying.';
  END IF;
  IF v_escrow.buyer_id IS DISTINCT FROM v_order.buyer_id
     OR v_escrow.seller_id IS DISTINCT FROM v_order.seller_id
     OR NOT public.escrow_matches_order(v_escrow.net_amount, v_escrow.initial_release_amount,
                                       v_escrow.held_amount, v_order.seller_net_amount) THEN
    RAISE EXCEPTION 'Order and escrow ledger do not match.';
  END IF;
  -- Pre-release refunds have all net funds held; post-release recall claims
  -- return only the remaining hold. Never debit the released seller portion.
  v_amount := CASE WHEN coalesce(v_escrow.held_amount, 0) > 0 THEN v_escrow.held_amount
                   WHEN coalesce(v_escrow.initial_release_amount, 0) = 0 THEN v_escrow.net_amount
                   ELSE 0 END;
  IF v_amount <= 0 OR v_amount > v_escrow.net_amount THEN
    RAISE EXCEPTION 'No valid held reserve is available for this refund.';
  END IF;
  PERFORM set_config('app.internal_ledger_op', 'true', true);
  UPDATE public.profiles SET escrow_balance = escrow_balance - v_amount, updated_at = now()
    WHERE id = v_order.seller_id AND escrow_balance >= v_amount;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'Seller reserve is insufficient; refund ledger was not completed.'; END IF;

  UPDATE public.escrow_accounts SET escrow_state = 'refunded', refunded_at = now(), updated_at = now()
    WHERE id = v_escrow.id AND escrow_state = 'refund_pending';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'Escrow state changed; refund ledger was not completed.'; END IF;
  INSERT INTO public.escrow_transactions(escrow_id, action_type, amount, balance_after, performed_by, notes)
    VALUES(v_escrow.id, 'refund_to_buyer', v_amount, 0, p_admin_id,
      'Manual buyer refund completed (Ref: ' || v_ref || ')' ||
      CASE WHEN p_note IS NOT NULL AND btrim(p_note) <> '' THEN ' — ' || btrim(p_note) ELSE '' END);
  INSERT INTO public.notifications(recipient_id, type, title, message, action_url, is_read)
    VALUES(v_order.buyer_id, 'order_update', 'Refund Sent · Order #' || v_order.order_number,
      'Your refund for Order #' || v_order.order_number || ' has been sent manually (Ref: ' || v_ref || '). Check your M-Pesa messages.',
      '/orders/' || v_order.id, false);
  INSERT INTO public.audit_logs(actor_id, action, resource_type, resource_id, changes)
    VALUES(p_admin_id, 'ESCROW_MANUAL_REFUND_COMPLETED', 'escrow_accounts', v_escrow.id::text,
      jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number,
                         'refund_reference', v_ref, 'amount', v_amount, 'note', nullif(btrim(p_note), '')));
  RETURN v_amount;
END;
$function$;
REVOKE ALL ON FUNCTION public.complete_manual_buyer_refund(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_manual_buyer_refund(uuid, uuid, text, text) TO service_role;

-- The deployed claim RPC also accepts completed/zero-held orders. Do NOT
-- overwrite that money RPC by copying its body: put a service-only guard around
-- it and revoke direct service execution. Lock in the same order as the
-- underlying RPC so a concurrent reserve release cannot slip between the
-- positive-reserve check and the claim mutation. Legacy zero-held cases go to
-- support/finance, never to an unfulfillable automatic refund queue.
CREATE OR REPLACE FUNCTION public.open_reserved_account_recall_claim(
  p_order_id uuid, p_claimant_id uuid, p_description text,
  p_evidence_urls text[] DEFAULT '{}'::text[], p_konami_notice_reference text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_escrow public.escrow_accounts%ROWTYPE;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required.';
  END IF;
  IF p_order_id IS NULL OR p_claimant_id IS NULL THEN RAISE EXCEPTION 'Order and claimant are required.'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found.'; END IF;
  IF v_order.buyer_id <> p_claimant_id THEN RAISE EXCEPTION 'Only the order buyer may file a claim.'; END IF;
  SELECT * INTO v_escrow FROM public.escrow_accounts WHERE order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Escrow account not found.'; END IF;
  IF v_order.status <> 'recall_window' OR v_escrow.escrow_state <> 'recall_window'
     OR v_escrow.recall_deadline IS NULL OR v_escrow.recall_deadline <= now()
     OR coalesce(v_escrow.held_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'No active recovery window with a positive held reserve. Contact support.';
  END IF;
  IF v_escrow.buyer_id IS DISTINCT FROM v_order.buyer_id
     OR v_escrow.seller_id IS DISTINCT FROM v_order.seller_id
     OR NOT public.escrow_matches_order(v_escrow.net_amount, v_escrow.initial_release_amount,
                                       v_escrow.held_amount, v_order.seller_net_amount) THEN
    RAISE EXCEPTION 'Order and escrow ledger do not match.';
  END IF;
  RETURN public.open_account_recall_claim(p_order_id, p_claimant_id, p_description,
                                           p_evidence_urls, p_konami_notice_reference);
END;
$function$;

CREATE OR REPLACE FUNCTION public.resolve_reserved_account_recall_claim(
  p_claim_id uuid, p_admin_id uuid, p_outcome text, p_notes text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp AS $function$
DECLARE
  v_claim public.account_recall_claims%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_escrow public.escrow_accounts%ROWTYPE;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required.';
  END IF;
  IF p_claim_id IS NULL OR char_length(btrim(coalesce(p_notes, ''))) < 20 THEN
    RAISE EXCEPTION 'A claim and at least 20 characters of decision notes are required.';
  END IF;
  SELECT * INTO v_claim FROM public.account_recall_claims WHERE id = p_claim_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Claim not found.'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = v_claim.order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Claim order not found.'; END IF;
  SELECT * INTO v_escrow FROM public.escrow_accounts WHERE order_id = v_order.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Escrow account not found.'; END IF;
  IF v_claim.status NOT IN ('open', 'investigating')
     OR v_order.status <> 'disputed' OR v_escrow.escrow_state <> 'disputed' THEN
    RAISE EXCEPTION 'Claim or escrow is not in a claim-resolution state.';
  END IF;
  IF coalesce(v_claim.claimed_amount, 0) <= 0 OR coalesce(v_escrow.held_amount, 0) <= 0
     OR v_claim.claimed_amount IS DISTINCT FROM v_escrow.held_amount THEN
    RAISE EXCEPTION 'No matching held reserve for this claim. Contact support and finance.';
  END IF;
  IF v_escrow.buyer_id IS DISTINCT FROM v_order.buyer_id
     OR v_escrow.seller_id IS DISTINCT FROM v_order.seller_id
     OR v_claim.claimant_id IS DISTINCT FROM v_order.buyer_id
     OR NOT public.escrow_matches_order(v_escrow.net_amount, v_escrow.initial_release_amount,
                                       v_escrow.held_amount, v_order.seller_net_amount) THEN
    RAISE EXCEPTION 'Claim and escrow ledger do not match.';
  END IF;
  PERFORM public.resolve_account_recall_claim(p_claim_id, p_admin_id, p_outcome, p_notes);
END;
$function$;

REVOKE ALL ON FUNCTION public.open_account_recall_claim(uuid, uuid, text, text[], text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.resolve_account_recall_claim(uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.open_reserved_account_recall_claim(uuid, uuid, text, text[], text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_reserved_account_recall_claim(uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.open_reserved_account_recall_claim(uuid, uuid, text, text[], text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.resolve_reserved_account_recall_claim(uuid, uuid, text, text)
  TO service_role;

CREATE INDEX IF NOT EXISTS seller_withdrawals_open_amount_idx
  ON public.seller_withdrawals(status) INCLUDE (amount)
  WHERE status IN ('pending', 'processing');
CREATE INDEX IF NOT EXISTS account_recall_claims_open_created_idx
  ON public.account_recall_claims(created_at DESC, id DESC)
  WHERE status IN ('open', 'investigating');
CREATE INDEX IF NOT EXISTS scammer_reports_status_created_idx
  ON public.scammer_reports(verified_status, created_at DESC, id DESC);

COMMIT;

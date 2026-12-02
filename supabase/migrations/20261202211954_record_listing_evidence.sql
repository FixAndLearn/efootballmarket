-- Append-only operator observations. This migration DOES NOT clear a listing,
-- change an order/payment, or authorize another prompt. Evidence source is an
-- operator assertion, not independently verified proof of provider outcome.
BEGIN;
CREATE TABLE IF NOT EXISTS public.listing_payment_review_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sequence_id bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  listing_id uuid NOT NULL,
  order_id uuid NOT NULL,
  payment_id uuid,
  actor_id uuid NOT NULL,
  evidence_source text NOT NULL CHECK (evidence_source IN ('customer_report', 'provider_record', 'merchant_statement')),
  reported_outcome text NOT NULL CHECK (reported_outcome IN ('cancelled', 'failed', 'settled', 'no_matching_credit', 'no_future_payment', 'final_cancellation_no_charge', 'final_failure_no_charge', 'unknown')),
  evidence_reference text NOT NULL CHECK (evidence_reference ~ '^[A-Za-z0-9._:-]{5,100}$'),
  coverage_start date,
  coverage_end date,
  order_state jsonb NOT NULL,
  payment_state jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.listing_payment_review_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.listing_payment_review_observations FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.listing_payment_review_observations TO service_role;

CREATE OR REPLACE FUNCTION public.guard_listing_review_observation_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  RAISE EXCEPTION 'Listing payment review observations are append-only.';
END;
$function$;
DROP TRIGGER IF EXISTS trg_listing_review_observation_immutable ON public.listing_payment_review_observations;
CREATE TRIGGER trg_listing_review_observation_immutable BEFORE UPDATE OR DELETE
  ON public.listing_payment_review_observations FOR EACH ROW
  EXECUTE FUNCTION public.guard_listing_review_observation_immutable();
REVOKE ALL ON FUNCTION public.guard_listing_review_observation_immutable() FROM PUBLIC, anon, authenticated;

-- The caller must authenticate and authorize the human actor before invoking
-- this service-only RPC; never accept actor_id from an unauthenticated client.
-- Locks bind the observation to the exact order/payment state at recording
-- time. Another observation can correct an earlier one; neither permits reuse.
CREATE OR REPLACE FUNCTION public.record_listing_payment_observation(
  p_listing_id uuid, p_order_id uuid, p_payment_id uuid, p_actor_id uuid,
  p_evidence_source text, p_reported_outcome text, p_evidence_reference text,
  p_coverage_start date DEFAULT NULL, p_coverage_end date DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp' SET timezone TO 'UTC'
AS $function$
DECLARE v_order public.orders%ROWTYPE; v_payment public.payments%ROWTYPE; v_id uuid;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Service role required.'; END IF;
  IF p_listing_id IS NULL OR p_order_id IS NULL OR p_actor_id IS NULL
     OR p_evidence_source NOT IN ('customer_report', 'provider_record', 'merchant_statement')
     OR p_reported_outcome NOT IN ('cancelled', 'failed', 'settled', 'no_matching_credit', 'no_future_payment', 'final_cancellation_no_charge', 'final_failure_no_charge', 'unknown')
     OR coalesce(p_evidence_reference, '') !~ '^[A-Za-z0-9._:-]{5,100}$' THEN
    RAISE EXCEPTION 'Invalid observation.';
  END IF;
  IF p_evidence_source = 'provider_record' AND p_payment_id IS NULL THEN
    RAISE EXCEPTION 'Provider observations require a specific payment attempt.';
  END IF;
  IF p_evidence_source = 'customer_report' AND p_reported_outcome = 'no_future_payment' AND p_payment_id IS NOT NULL THEN
    RAISE EXCEPTION 'Buyer commitment is recorded against the entire order.';
  END IF;
  IF p_evidence_source <> 'customer_report' AND p_reported_outcome = 'no_future_payment' THEN
    RAISE EXCEPTION 'Only the buyer can commit not to pay an earlier checkout.';
  END IF;
  IF p_reported_outcome IN ('final_cancellation_no_charge','final_failure_no_charge') AND p_evidence_source <> 'provider_record' THEN
    RAISE EXCEPTION 'Only a provider record can support a final provider outcome.';
  END IF;
  IF p_evidence_source = 'merchant_statement' AND (p_coverage_start IS NULL OR p_coverage_end IS NULL OR p_coverage_start > p_coverage_end OR p_coverage_end > (now() AT TIME ZONE 'Africa/Nairobi')::date) THEN
    RAISE EXCEPTION 'Statement coverage dates are required.';
  END IF;
  IF p_evidence_source <> 'merchant_statement' AND (p_coverage_start IS NOT NULL OR p_coverage_end IS NOT NULL) THEN
    RAISE EXCEPTION 'Coverage dates apply only to merchant statements.';
  END IF;
  IF p_evidence_source = 'merchant_statement' AND p_reported_outcome NOT IN ('settled', 'no_matching_credit', 'unknown') THEN
    RAISE EXCEPTION 'A merchant statement alone does not establish provider cancellation or failure.';
  END IF;
  PERFORM 1 FROM public.listings WHERE id = p_listing_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found.'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id AND
    (listing_id = p_listing_id OR swap_buyer_listing_id = p_listing_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order is not linked to this listing.'; END IF;
  IF p_payment_id IS NOT NULL THEN
    SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id AND order_id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Payment is not linked to this order.'; END IF;
  END IF;
  INSERT INTO public.listing_payment_review_observations
    (listing_id, order_id, payment_id, actor_id, evidence_source, reported_outcome, evidence_reference, coverage_start, coverage_end, order_state, payment_state)
  VALUES (p_listing_id, p_order_id, p_payment_id, p_actor_id, p_evidence_source, p_reported_outcome, p_evidence_reference, p_coverage_start, p_coverage_end,
    jsonb_build_object('digest', encode(sha256(convert_to(to_jsonb(v_order)::text,'UTF8')),'hex'), 'status', v_order.status, 'total_amount', v_order.total_amount, 'currency', v_order.currency,
                       'checkout_protocol_version', v_order.checkout_protocol_version, 'updated_at', v_order.updated_at),
    CASE WHEN p_payment_id IS NULL THEN NULL ELSE jsonb_build_object('digest', encode(sha256(convert_to(to_jsonb(v_payment)::text,'UTF8')),'hex'), 'status', v_payment.status, 'amount', v_payment.amount,
      'checkout_request_id', v_payment.checkout_request_id, 'merchant_request_id', v_payment.merchant_request_id,
      'mpesa_receipt_number', v_payment.mpesa_receipt_number, 'result_code', v_payment.result_code,
      'completed_at', v_payment.completed_at) END)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.record_listing_payment_observation(uuid,uuid,uuid,uuid,text,text,text,date,date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_listing_payment_observation(uuid,uuid,uuid,uuid,text,text,text,date,date) TO service_role;
COMMIT;

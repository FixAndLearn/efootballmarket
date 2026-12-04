-- Permit Paywave Express as an authenticated, provider-status-queried M-Pesa
-- collection provider. No payment rows or balances are changed by this migration.
BEGIN;

ALTER TABLE public.mpesa_settlement_receipts
  DROP CONSTRAINT IF EXISTS mpesa_settlement_receipts_provider_check;
ALTER TABLE public.mpesa_settlement_receipts
  ADD CONSTRAINT mpesa_settlement_receipts_provider_check
  CHECK (provider IN ('safaricom', 'unifiedpay', 'paywave', 'legacy'));

ALTER TABLE public.mpesa_settlement_receipts
  DROP CONSTRAINT IF EXISTS mpesa_settlement_receipts_evidence_pair_check;
ALTER TABLE public.mpesa_settlement_receipts
  ADD CONSTRAINT mpesa_settlement_receipts_evidence_pair_check
  CHECK (
    (provider IN ('unifiedpay', 'paywave') AND verification_method = 'provider_status_query')
    OR (provider = 'safaricom' AND verification_method = 'authenticated_callback_and_status_query')
    OR (provider = 'legacy' AND verification_method = 'legacy')
  );

-- Patch only the known provider/evidence guards in the installed atomic RPCs.
-- Reuse each live function definition so all other audited settlement checks,
-- privileges, and side effects remain unchanged.
DO $migration$
DECLARE
  v_function record;
  v_definition text;
  v_count integer := 0;
  v_old_provider text := $find$p_provider NOT IN ('safaricom', 'unifiedpay')$find$;
  v_new_provider text := $replace$p_provider NOT IN ('safaricom', 'unifiedpay', 'paywave')$replace$;
  v_old_evidence text := $find$p_provider = 'unifiedpay' AND p_verification_method IS DISTINCT FROM 'provider_status_query'$find$;
  v_new_evidence text := $replace$p_provider IN ('unifiedpay', 'paywave') AND p_verification_method IS DISTINCT FROM 'provider_status_query'$replace$;
BEGIN
  FOR v_function IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND ((p.proname = 'settle_mpesa_marketplace_payment' AND p.pronargs = 8)
        OR (p.proname = 'settle_mpesa_tournament_payment' AND p.pronargs = 7))
  LOOP
    v_count := v_count + 1;
    v_definition := pg_get_functiondef(v_function.oid);

    IF position(v_old_provider IN v_definition) > 0
       AND position(v_old_evidence IN v_definition) > 0 THEN
      v_definition := replace(v_definition, v_old_provider, v_new_provider);
      v_definition := replace(v_definition, v_old_evidence, v_new_evidence);
      EXECUTE v_definition;
    ELSIF position(v_new_provider IN v_definition) = 0
       OR position(v_new_evidence IN v_definition) = 0 THEN
      RAISE EXCEPTION 'Unexpected settlement RPC definition: %', v_function.proname;
    END IF;
  END LOOP;

  IF v_count <> 2 THEN
    RAISE EXCEPTION 'Expected both settlement RPCs; found %', v_count;
  END IF;
END;
$migration$;

COMMIT;

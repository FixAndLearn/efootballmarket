-- Applied production safety guard (20261202114333): an STK prompt can still settle after our request
-- times out, its local row is marked failed, or the client gives up polling.
-- The old tournament route retries a five-minute-old request and the wallet
-- registration RPC did not inspect those M-Pesa attempts. Until a reviewed
-- provider-negative reconciliation and once-only initiation protocol exists,
-- do not issue a second prompt or debit the account balance for that entry.
-- Existing provider-confirmed settlement and free registration remain enabled.
BEGIN;

CREATE OR REPLACE FUNCTION public.pause_new_tournament_mpesa_requests()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  -- The old app falls back to tournament_runtime_state if its normalized
  -- insert fails. Guard BOTH stores: rejecting only one would still let the
  -- old instance contact M-Pesa and risk an untracked second charge.
  -- Separate statements are essential: the normalized table has no
  -- record_type field, and SQL expression evaluation is not short-circuited.
  IF TG_TABLE_NAME = 'tournament_payments' THEN
    RAISE EXCEPTION 'New tournament M-Pesa prompts are paused; reconcile earlier provider attempts before another payment.';
  ELSIF TG_TABLE_NAME = 'tournament_runtime_state' THEN
    IF NEW.record_type = 'payment' THEN
      RAISE EXCEPTION 'New tournament M-Pesa prompts are paused; reconcile earlier provider attempts before another payment.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_pause_new_tournament_mpesa_requests ON public.tournament_payments;
CREATE TRIGGER trg_pause_new_tournament_mpesa_requests
  BEFORE INSERT ON public.tournament_payments FOR EACH ROW
  EXECUTE FUNCTION public.pause_new_tournament_mpesa_requests();
DROP TRIGGER IF EXISTS trg_pause_new_tournament_shared_payments ON public.tournament_runtime_state;
CREATE TRIGGER trg_pause_new_tournament_shared_payments
  BEFORE INSERT ON public.tournament_runtime_state FOR EACH ROW
  EXECUTE FUNCTION public.pause_new_tournament_mpesa_requests();
REVOKE ALL ON FUNCTION public.pause_new_tournament_mpesa_requests()
  FROM PUBLIC, anon, authenticated;

-- The existing atomic wallet RPC locks the tournament, debits the profile,
-- then inserts the participant in one transaction. A rejected participant
-- insert rolls back that debit. Check BOTH normalized and fallback records,
-- INCLUDING failed/expired attempts: neither a timer nor an error string is
-- proof that the provider never collected funds. Do not change the existing
-- paid participant on unrelated updates.
CREATE OR REPLACE FUNCTION public.guard_tournament_wallet_after_mpesa_attempt()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.payment_method IS DISTINCT FROM 'wallet'
     OR NEW.payment_status IS DISTINCT FROM 'paid' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND OLD.payment_method IS NOT DISTINCT FROM NEW.payment_method
     AND OLD.payment_status IS NOT DISTINCT FROM NEW.payment_status
     AND OLD.tournament_id IS NOT DISTINCT FROM NEW.tournament_id
     AND OLD.user_id IS NOT DISTINCT FROM NEW.user_id
     AND lower(btrim(OLD.friend_id)) IS NOT DISTINCT FROM lower(btrim(NEW.friend_id)) THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.tournament_payments p
    WHERE p.tournament_id = NEW.tournament_id
      AND (p.user_id = NEW.user_id
           OR lower(btrim(p.friend_id)) = lower(btrim(NEW.friend_id)))
  ) OR EXISTS (
    SELECT 1 FROM public.tournament_runtime_state s
    WHERE s.record_type = 'payment'
      AND s.tournament_id = NEW.tournament_id::text
      AND (s.user_id = NEW.user_id::text
           OR lower(btrim(s.payload->>'friend_id')) = lower(btrim(NEW.friend_id)))
  ) THEN
    RAISE EXCEPTION 'A prior tournament M-Pesa request may still settle. Account-balance payment is paused for this entry; contact support to reconcile before paying again.';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_tournament_wallet_after_mpesa_attempt ON public.tournament_participants;
CREATE TRIGGER trg_guard_tournament_wallet_after_mpesa_attempt
  BEFORE INSERT OR UPDATE OF payment_method, payment_status, tournament_id, user_id, friend_id
  ON public.tournament_participants FOR EACH ROW
  EXECUTE FUNCTION public.guard_tournament_wallet_after_mpesa_attempt();
REVOKE ALL ON FUNCTION public.guard_tournament_wallet_after_mpesa_attempt()
  FROM PUBLIC, anon, authenticated;

COMMIT;

-- Preparation only: this DOES NOT remove the production pause on tournament
-- payment inserts and DOES NOT call a provider. The function will roll back
-- while trg_pause_new_tournament_mpesa_requests remains enabled. A later
-- release must separately review callbacks, old app instances and the pause.
BEGIN;

-- Normalize known Kenyan phone forms for duplicate-attempt comparisons. Unknown
-- numbers remain NULL; never treat two missing values as the same customer.
CREATE OR REPLACE FUNCTION public.tournament_payment_phone_key(p_phone text)
RETURNS text LANGUAGE sql IMMUTABLE
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN digits ~ '^254[17][0-9]{8}$' THEN digits
    WHEN digits ~ '^0[17][0-9]{8}$' THEN '254' || substr(digits, 2)
    ELSE NULL END
  FROM (SELECT regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') AS digits) p;
$function$;
REVOKE ALL ON FUNCTION public.tournament_payment_phone_key(text) FROM PUBLIC, anon, authenticated;

-- Wallet registration must also check the phone: a changed friend ID or a
-- different account does not prove an earlier STK request cannot still pay.
-- Preserve the old guard's restriction on any prior status and both ledgers.
CREATE OR REPLACE FUNCTION public.guard_tournament_wallet_after_mpesa_attempt()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.payment_method IS DISTINCT FROM 'wallet' OR NEW.payment_status IS DISTINCT FROM 'paid' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.payment_method IS NOT DISTINCT FROM NEW.payment_method
     AND OLD.payment_status IS NOT DISTINCT FROM NEW.payment_status
     AND OLD.tournament_id IS NOT DISTINCT FROM NEW.tournament_id
     AND OLD.user_id IS NOT DISTINCT FROM NEW.user_id
     AND lower(btrim(OLD.friend_id)) IS NOT DISTINCT FROM lower(btrim(NEW.friend_id))
     AND OLD.phone_number IS NOT DISTINCT FROM NEW.phone_number THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.tournament_payments p
     WHERE p.tournament_id = NEW.tournament_id AND
       (p.user_id = NEW.user_id OR lower(btrim(p.friend_id)) = lower(btrim(NEW.friend_id))
        OR public.tournament_payment_phone_key(p.phone_number) = public.tournament_payment_phone_key(NEW.phone_number)))
    OR EXISTS (SELECT 1 FROM public.tournament_runtime_state s
     WHERE s.record_type = 'payment' AND s.tournament_id = NEW.tournament_id::text AND
       (s.user_id = NEW.user_id::text OR lower(btrim(s.payload->>'friend_id')) = lower(btrim(NEW.friend_id))
        OR public.tournament_payment_phone_key(coalesce(nullif(s.phone_number, ''), s.payload->>'phone_number')) = public.tournament_payment_phone_key(NEW.phone_number))) THEN
    RAISE EXCEPTION 'A prior tournament M-Pesa request may still settle. Reconcile before paying again.';
  END IF;
  RETURN NEW;
END;
$function$;
-- Include phone_number in the existing trigger's update columns, so a changed
-- wallet phone cannot bypass the additional check.
DROP TRIGGER IF EXISTS trg_guard_tournament_wallet_after_mpesa_attempt ON public.tournament_participants;
CREATE TRIGGER trg_guard_tournament_wallet_after_mpesa_attempt
  BEFORE INSERT OR UPDATE OF payment_method, payment_status, tournament_id, user_id, friend_id, phone_number
  ON public.tournament_participants FOR EACH ROW
  EXECUTE FUNCTION public.guard_tournament_wallet_after_mpesa_attempt();
REVOKE ALL ON FUNCTION public.guard_tournament_wallet_after_mpesa_attempt() FROM PUBLIC, anon, authenticated;

-- Reserve an identity, a seat and a single durable pre-provider intent in one
-- transaction. No timeout releases the seat or authorizes another prompt.
-- A successful result authorizes at most ONE provider call by that invocation;
-- lost responses, errors and all later requests must reconcile, never retry.
CREATE OR REPLACE FUNCTION public.prepare_tournament_mpesa_intent_v3(
  p_tournament_id uuid, p_user_id uuid, p_gamer_tag text, p_friend_id text,
  p_phone_number text, p_expected_fee numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_t public.tournaments%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_payment public.tournament_payments%ROWTYPE;
  v_participant public.tournament_participants%ROWTYPE;
  v_snapshot jsonb;
  v_count integer;
  v_intent_id text := gen_random_uuid()::text;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required for tournament payment reservation.';
  END IF;
  IF p_tournament_id IS NULL OR p_user_id IS NULL
     OR p_gamer_tag IS NULL OR length(btrim(p_gamer_tag)) NOT BETWEEN 1 AND 60
     OR p_friend_id IS NULL OR length(btrim(p_friend_id)) NOT BETWEEN 1 AND 40
     OR p_phone_number IS NULL OR p_phone_number !~ '^254[17][0-9]{8}$'
     OR p_expected_fee IS NULL OR p_expected_fee <= 0
     OR p_expected_fee <> trunc(p_expected_fee) THEN
    RAISE EXCEPTION 'Invalid tournament payment reservation parameters.';
  END IF;

  -- All normalized registrations and payment/participant insert guards lock
  -- this parent. It also blocks shared payment inserts while checking history.
  SELECT * INTO v_t FROM public.tournaments WHERE id = p_tournament_id FOR UPDATE;
  IF NOT FOUND OR v_t.status <> 'registration_open' THEN
    RAISE EXCEPTION 'Tournament is not open for registration.';
  END IF;
  IF v_t.entry_fee_kes IS DISTINCT FROM p_expected_fee OR v_t.max_players < 1 THEN
    RAISE EXCEPTION 'Tournament price or capacity changed.';
  END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND OR coalesce(v_profile.is_suspended, false) THEN
    RAISE EXCEPTION 'An active member profile is required.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.tournament_participants p
      WHERE p.tournament_id = p_tournament_id AND
        (p.user_id = p_user_id OR lower(btrim(p.friend_id)) = lower(btrim(p_friend_id))))
     OR EXISTS (SELECT 1 FROM public.tournament_payments p
      WHERE p.tournament_id = p_tournament_id AND
        (p.user_id = p_user_id OR lower(btrim(p.friend_id)) = lower(btrim(p_friend_id))
         OR public.tournament_payment_phone_key(p.phone_number) = p_phone_number))
     OR EXISTS (SELECT 1 FROM public.tournament_runtime_state s
      WHERE s.record_type = 'payment' AND s.tournament_id = p_tournament_id::text AND
        (s.user_id = p_user_id::text OR lower(btrim(s.payload->>'friend_id')) = lower(btrim(p_friend_id))
         OR public.tournament_payment_phone_key(coalesce(nullif(s.phone_number, ''), s.payload->>'phone_number')) = p_phone_number)) THEN
    RAISE EXCEPTION 'An earlier entry or payment may exist. Do not pay again; contact support.';
  END IF;

  -- A legacy request for a *different* person can also settle late. Unless
  -- every such attempt already owns a normalized seat, a new prompt could
  -- consume the final seat and leave the earlier payer stranded. Do not use
  -- status, failure, or elapsed time as a reason to ignore any attempt.
  IF EXISTS (SELECT 1 FROM public.tournament_payments pay
      WHERE pay.tournament_id = p_tournament_id AND NOT EXISTS (
        SELECT 1 FROM public.tournament_participants part
        WHERE part.tournament_id = pay.tournament_id
          AND part.user_id IS NOT DISTINCT FROM pay.user_id
          AND lower(btrim(part.friend_id)) = lower(btrim(pay.friend_id))))
     OR EXISTS (SELECT 1 FROM public.tournament_runtime_state s
      WHERE s.record_type = 'payment' AND s.tournament_id = p_tournament_id::text AND NOT EXISTS (
        SELECT 1 FROM public.tournament_participants part
        WHERE part.tournament_id = p_tournament_id
          AND part.user_id::text IS NOT DISTINCT FROM coalesce(s.user_id, s.payload->>'user_id')
          AND lower(btrim(part.friend_id)) = lower(btrim(s.payload->>'friend_id')))) THEN
    RAISE EXCEPTION 'Earlier tournament payments without reserved seats require reconciliation.';
  END IF;

  -- A fallback snapshot can contain entries absent from the normalized ledger.
  -- Do not guess that those seats or identities are free. Reconcile first.
  SELECT s.payload INTO v_snapshot FROM public.tournament_runtime_state s
    WHERE s.record_type = 'tournament' AND s.record_id = p_tournament_id::text FOR UPDATE;
  IF FOUND THEN
    IF jsonb_typeof(v_snapshot->'participants') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Tournament snapshot is incomplete; reconcile before a new prompt.';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_snapshot->'participants') AS item
      WHERE NOT EXISTS (SELECT 1 FROM public.tournament_participants p
        WHERE p.tournament_id = p_tournament_id AND p.id::text = item->>'id'
          AND p.user_id::text IS NOT DISTINCT FROM item->>'user_id'
          AND lower(btrim(p.friend_id)) = lower(btrim(item->>'friend_id')))) THEN
      RAISE EXCEPTION 'Tournament snapshots disagree; reconcile before a new prompt.';
    END IF;
  END IF;

  SELECT count(*)::integer INTO v_count FROM public.tournament_participants
    WHERE tournament_id = p_tournament_id;
  IF v_t.registered_count IS DISTINCT FROM v_count THEN
    RAISE EXCEPTION 'Tournament capacity needs reconciliation before a new prompt.';
  END IF;
  IF v_count >= v_t.max_players THEN
    RAISE EXCEPTION 'Tournament is full.';
  END IF;

  INSERT INTO public.tournament_payments
    (tournament_id, user_id, gamer_tag, friend_id, phone_number, amount, checkout_request_id, status)
  VALUES (p_tournament_id, p_user_id, btrim(p_gamer_tag), btrim(p_friend_id), p_phone_number, p_expected_fee, v_intent_id, 'pending')
  RETURNING * INTO v_payment;
  INSERT INTO public.tournament_participants
    (tournament_id, user_id, gamer_tag, friend_id, phone_number, payment_status, payment_method, amount_paid, seed)
  VALUES (p_tournament_id, p_user_id, btrim(p_gamer_tag), btrim(p_friend_id), p_phone_number, 'pending', 'mpesa_stk', 0, v_count + 1)
  RETURNING * INTO v_participant;
  UPDATE public.tournaments SET registered_count = v_count + 1, updated_at = now()
    WHERE id = p_tournament_id;

  RETURN jsonb_build_object('payment', to_jsonb(v_payment), 'participant_id', v_participant.id);
END;
$function$;
REVOKE ALL ON FUNCTION public.prepare_tournament_mpesa_intent_v3(uuid,uuid,text,text,text,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_tournament_mpesa_intent_v3(uuid,uuid,text,text,text,numeric) TO service_role;
-- Closing registration, changing its entry fee or reducing capacity while an
-- unresolved request can still settle risks taking money for an unusable seat.
-- A failure/timeout is not terminal provider evidence. No bypass based on a
-- timer or client-controlled flag; resolution is a separate reviewed flow.
CREATE OR REPLACE FUNCTION public.guard_tournament_terms_with_unresolved_mpesa()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF (NEW.status IS DISTINCT FROM OLD.status
      OR NEW.entry_fee_kes IS DISTINCT FROM OLD.entry_fee_kes
      OR NEW.max_players IS DISTINCT FROM OLD.max_players)
     AND (EXISTS (SELECT 1 FROM public.tournament_payments p
             WHERE p.tournament_id = OLD.id AND p.status IS DISTINCT FROM 'completed')
       OR EXISTS (SELECT 1 FROM public.tournament_runtime_state s
             WHERE s.record_type = 'payment' AND s.tournament_id = OLD.id::text
               AND s.payload->>'status' IS DISTINCT FROM 'completed')) THEN
    RAISE EXCEPTION 'Tournament has an unresolved M-Pesa attempt; reconcile it before changing registration terms.';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS trg_guard_tournament_terms_with_unresolved_mpesa ON public.tournaments;
CREATE TRIGGER trg_guard_tournament_terms_with_unresolved_mpesa
  BEFORE UPDATE OF status, entry_fee_kes, max_players ON public.tournaments
  FOR EACH ROW EXECUTE FUNCTION public.guard_tournament_terms_with_unresolved_mpesa();
REVOKE ALL ON FUNCTION public.guard_tournament_terms_with_unresolved_mpesa() FROM PUBLIC, anon, authenticated;
COMMIT;

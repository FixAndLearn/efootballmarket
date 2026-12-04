-- Optional activation preparation. Old app instances and shared payment inserts
-- remain blocked. The HTTP route is feature-flagged off by default. Applying
-- this locally does not send a request or authorize automatic retries.
BEGIN;
CREATE TABLE public.tournament_mpesa_intents_v3 (
  payment_id uuid PRIMARY KEY REFERENCES public.tournament_payments(id) ON DELETE RESTRICT,
  participant_id uuid NOT NULL UNIQUE REFERENCES public.tournament_participants(id) ON DELETE RESTRICT,
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE RESTRICT,
  initial_checkout_request_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.tournament_mpesa_intents_v3 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tournament_mpesa_intents_v3 FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.tournament_mpesa_intents_v3 TO service_role;

CREATE OR REPLACE FUNCTION public.pause_new_tournament_mpesa_requests()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_TABLE_NAME = 'tournament_payments' THEN
    IF coalesce(auth.role(), '') = 'service_role'
       AND coalesce(current_setting('app.prepare_tournament_mpesa_v3', true), '') = 'true'
       AND NEW.status = 'pending' AND NEW.merchant_request_id IS NULL
       AND NEW.checkout_request_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'New tournament M-Pesa prompts are paused outside the protected reservation.';
  ELSIF TG_TABLE_NAME = 'tournament_runtime_state' AND NEW.record_type = 'payment' THEN
    RAISE EXCEPTION 'Shared tournament payment inserts are paused.';
  END IF;
  RETURN NEW;
END;
$function$;

-- Every normalized participant insertion, including an overlapping old app,
-- takes the same parent lock. This prevents a direct insert from overselling a
-- seat after the v3 capacity check. Existing unresolved attempts without seats
-- block new entries unless this insertion is that attempt's own settlement.
CREATE OR REPLACE FUNCTION public.guard_tournament_seat_insert_v3()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE v_t public.tournaments%ROWTYPE; v_count integer; v_snapshot jsonb;
  v_is_preparing boolean := coalesce(auth.role(), '') = 'service_role'
    AND coalesce(current_setting('app.prepare_tournament_mpesa_v3', true), '') = 'true';
  v_is_settling boolean := coalesce(auth.role(), '') = 'service_role'
    AND coalesce(current_setting('app.mpesa_settlement', true), '') = 'true';
BEGIN
  SELECT * INTO v_t FROM public.tournaments WHERE id=NEW.tournament_id FOR UPDATE;
  IF NOT FOUND OR v_t.status <> 'registration_open' THEN RAISE EXCEPTION 'Tournament registration is closed.'; END IF;
  IF lower(btrim(coalesce(NEW.payment_method,''))) LIKE 'mpesa%'
     AND NOT ((v_is_preparing AND NEW.payment_status = 'pending') OR (v_is_settling AND NEW.payment_status = 'paid')) THEN
    RAISE EXCEPTION 'M-Pesa seats require a protected reservation or provider settlement.';
  END IF;
  IF lower(btrim(coalesce(NEW.payment_method, ''))) = 'free' THEN
    IF v_t.entry_fee_kes <> 0 OR NEW.payment_status IS DISTINCT FROM 'exempt' OR NEW.amount_paid IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION 'Free entry does not match the tournament terms.';
    END IF;
  ELSIF lower(btrim(coalesce(NEW.payment_method, ''))) = 'wallet' THEN
    IF v_t.entry_fee_kes <= 0 OR NEW.payment_status IS DISTINCT FROM 'paid' OR NEW.amount_paid IS DISTINCT FROM v_t.entry_fee_kes THEN
      RAISE EXCEPTION 'Wallet entry does not match the tournament terms.';
    END IF;
  ELSIF lower(btrim(coalesce(NEW.payment_method, ''))) NOT LIKE 'mpesa%' THEN
    RAISE EXCEPTION 'Unsupported tournament payment method.';
  END IF;
  SELECT count(*)::integer INTO v_count FROM public.tournament_participants WHERE tournament_id=NEW.tournament_id;
  IF v_t.registered_count IS DISTINCT FROM v_count THEN RAISE EXCEPTION 'Tournament capacity requires reconciliation.'; END IF;
  IF v_count >= v_t.max_players THEN RAISE EXCEPTION 'Tournament is full.'; END IF;
  IF EXISTS (SELECT 1 FROM public.tournament_participants p WHERE p.tournament_id=NEW.tournament_id
       AND (p.user_id = NEW.user_id OR lower(btrim(p.friend_id)) = lower(btrim(NEW.friend_id)))) THEN
    RAISE EXCEPTION 'Tournament participant is already registered.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.tournament_payments pay WHERE pay.tournament_id=NEW.tournament_id
      AND NOT ((v_is_preparing OR v_is_settling) AND pay.user_id IS NOT DISTINCT FROM NEW.user_id
               AND lower(btrim(pay.friend_id)) = lower(btrim(NEW.friend_id)))
      AND NOT EXISTS (SELECT 1 FROM public.tournament_participants part WHERE part.tournament_id=pay.tournament_id
         AND part.user_id IS NOT DISTINCT FROM pay.user_id AND lower(btrim(part.friend_id))=lower(btrim(pay.friend_id))))
    OR EXISTS (SELECT 1 FROM public.tournament_runtime_state s WHERE s.record_type='payment' AND s.tournament_id=NEW.tournament_id::text
      AND NOT (v_is_settling AND coalesce(s.user_id,s.payload->>'user_id') IS NOT DISTINCT FROM NEW.user_id::text
               AND lower(btrim(s.payload->>'friend_id'))=lower(btrim(NEW.friend_id)))
      AND NOT EXISTS (SELECT 1 FROM public.tournament_participants part WHERE part.tournament_id=NEW.tournament_id
         AND part.user_id::text IS NOT DISTINCT FROM coalesce(s.user_id,s.payload->>'user_id')
         AND lower(btrim(part.friend_id))=lower(btrim(s.payload->>'friend_id')))) THEN
    RAISE EXCEPTION 'Earlier tournament payments without reserved seats require reconciliation.';
  END IF;
  SELECT payload INTO v_snapshot FROM public.tournament_runtime_state WHERE record_type='tournament' AND record_id=NEW.tournament_id::text FOR UPDATE;
  IF FOUND THEN
    IF jsonb_typeof(v_snapshot->'participants') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Tournament snapshot requires reconciliation.'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_snapshot->'participants') item WHERE NOT EXISTS (
      SELECT 1 FROM public.tournament_participants p WHERE p.tournament_id=NEW.tournament_id AND p.id::text=item->>'id'
        AND p.user_id::text IS NOT DISTINCT FROM item->>'user_id' AND lower(btrim(p.friend_id))=lower(btrim(item->>'friend_id')))) THEN
      RAISE EXCEPTION 'Tournament snapshots disagree; reconcile before registration.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER trg_guard_tournament_seat_insert_v3 BEFORE INSERT ON public.tournament_participants
  FOR EACH ROW EXECUTE FUNCTION public.guard_tournament_seat_insert_v3();
REVOKE ALL ON FUNCTION public.guard_tournament_seat_insert_v3() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_v3_tournament_reservation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE v_intent public.tournament_mpesa_intents_v3%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME = 'tournament_payments' THEN
    SELECT * INTO v_intent FROM public.tournament_mpesa_intents_v3 WHERE payment_id = OLD.id;
  ELSE
    SELECT * INTO v_intent FROM public.tournament_mpesa_intents_v3 WHERE participant_id = OLD.id;
  END IF;
  IF NOT FOUND THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Reserved tournament payment evidence cannot be deleted.'; END IF;
  IF TG_TABLE_NAME = 'tournament_payments' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.tournament_id IS DISTINCT FROM OLD.tournament_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.friend_id IS DISTINCT FROM OLD.friend_id
       OR NEW.gamer_tag IS DISTINCT FROM OLD.gamer_tag OR NEW.phone_number IS DISTINCT FROM OLD.phone_number
       OR NEW.amount IS DISTINCT FROM OLD.amount THEN
      RAISE EXCEPTION 'Reserved tournament payment identity and amount are immutable.';
    END IF;
    IF NEW.checkout_request_id IS DISTINCT FROM OLD.checkout_request_id
       OR NEW.merchant_request_id IS DISTINCT FROM OLD.merchant_request_id THEN
      IF OLD.status <> 'pending' OR OLD.checkout_request_id <> v_intent.initial_checkout_request_id
         OR OLD.merchant_request_id IS NOT NULL OR NEW.merchant_request_id IS NULL
         OR NEW.checkout_request_id IS NULL OR NEW.status <> 'pending'
         OR NEW.checkout_request_id = v_intent.initial_checkout_request_id
         OR NEW.checkout_request_id !~ '^[A-Za-z0-9_-]{1,80}$'
         OR NEW.merchant_request_id !~ '^[A-Za-z0-9_-]{1,80}$' THEN
        RAISE EXCEPTION 'Tournament provider references can be attached only once.';
      END IF;
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status
       AND NOT (coalesce(auth.role(), '') = 'service_role'
         AND coalesce(current_setting('app.mpesa_settlement', true), '') = 'true'
         AND OLD.status = 'pending' AND NEW.status = 'completed') THEN
      RAISE EXCEPTION 'Reserved tournament payments require provider settlement or separate reconciliation.';
    END IF;
  ELSE
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.tournament_id IS DISTINCT FROM OLD.tournament_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.friend_id IS DISTINCT FROM OLD.friend_id
       OR NEW.gamer_tag IS DISTINCT FROM OLD.gamer_tag OR NEW.phone_number IS DISTINCT FROM OLD.phone_number THEN
      RAISE EXCEPTION 'Reserved tournament participant identity is immutable.';
    END IF;
    IF (NEW.payment_status IS DISTINCT FROM OLD.payment_status
        OR NEW.payment_method IS DISTINCT FROM OLD.payment_method OR NEW.amount_paid IS DISTINCT FROM OLD.amount_paid)
       AND NOT (coalesce(auth.role(), '') = 'service_role'
         AND coalesce(current_setting('app.mpesa_settlement', true), '') = 'true'
         AND OLD.payment_status = 'pending' AND NEW.payment_status = 'paid'
         AND NEW.payment_method = 'mpesa_stk') THEN
      RAISE EXCEPTION 'Reserved participant requires provider settlement.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER trg_guard_v3_tournament_payment BEFORE UPDATE OR DELETE ON public.tournament_payments
  FOR EACH ROW EXECUTE FUNCTION public.guard_v3_tournament_reservation();
CREATE TRIGGER trg_guard_v3_tournament_participant BEFORE UPDATE OR DELETE ON public.tournament_participants
  FOR EACH ROW EXECUTE FUNCTION public.guard_v3_tournament_reservation();
REVOKE ALL ON FUNCTION public.guard_v3_tournament_reservation() FROM PUBLIC, anon, authenticated;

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

  -- Only this function may create a v3 intent while old instances stay paused.
  PERFORM set_config('app.prepare_tournament_mpesa_v3', 'true', true);
  INSERT INTO public.tournament_payments
    (tournament_id, user_id, gamer_tag, friend_id, phone_number, amount, checkout_request_id, status)
  VALUES (p_tournament_id, p_user_id, btrim(p_gamer_tag), btrim(p_friend_id), p_phone_number, p_expected_fee, v_intent_id, 'pending')
  RETURNING * INTO v_payment;
  INSERT INTO public.tournament_participants
    (tournament_id, user_id, gamer_tag, friend_id, phone_number, payment_status, payment_method, amount_paid, seed)
  VALUES (p_tournament_id, p_user_id, btrim(p_gamer_tag), btrim(p_friend_id), p_phone_number, 'pending', 'mpesa_stk', 0, v_count + 1)
  RETURNING * INTO v_participant;
  INSERT INTO public.tournament_mpesa_intents_v3(payment_id, participant_id, tournament_id, initial_checkout_request_id)
    VALUES (v_payment.id, v_participant.id, p_tournament_id, v_intent_id);
  PERFORM set_config('app.prepare_tournament_mpesa_v3', 'false', true);
  UPDATE public.tournaments SET registered_count = v_count + 1, updated_at = now()
    WHERE id = p_tournament_id;

  RETURN jsonb_build_object('payment', to_jsonb(v_payment), 'participant_id', v_participant.id);
END;
$function$;
REVOKE ALL ON FUNCTION public.prepare_tournament_mpesa_intent_v3(uuid,uuid,text,text,text,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_tournament_mpesa_intent_v3(uuid,uuid,text,text,text,numeric) TO service_role;
COMMIT;

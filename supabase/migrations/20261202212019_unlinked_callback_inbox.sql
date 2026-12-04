-- An authenticated early callback may race provider-reference attachment.
-- This inbox stores only opaque provider references and a reported outcome:
-- no phone, receipt, amount, secret, or callback body. It is NOT settlement
-- evidence and may not be used to infer payment ownership.
BEGIN;
CREATE TABLE public.unlinked_mpesa_callback_inbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider IN ('safaricom','unifiedpay','paywave')),
  checkout_request_id text NOT NULL DEFAULT '' CHECK (checkout_request_id ~ '^[A-Za-z0-9_-]{0,80}$'),
  merchant_request_id text NOT NULL DEFAULT '' CHECK (merchant_request_id ~ '^[A-Za-z0-9_-]{0,80}$'),
  reported_success boolean NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (checkout_request_id <> '' OR merchant_request_id <> ''),
  UNIQUE (provider,checkout_request_id,merchant_request_id,reported_success)
);
ALTER TABLE public.unlinked_mpesa_callback_inbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.unlinked_mpesa_callback_inbox FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.unlinked_mpesa_callback_inbox TO service_role;

CREATE OR REPLACE FUNCTION public.record_unlinked_mpesa_callback(
  p_provider text, p_checkout_id text, p_merchant_id text, p_reported_success boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE v_id uuid; v_checkout text := coalesce(p_checkout_id,''); v_merchant text := coalesce(p_merchant_id,'');
BEGIN
  IF coalesce(auth.role(),'') <> 'service_role' THEN RAISE EXCEPTION 'Service role required.'; END IF;
  IF p_provider IS NULL OR p_provider NOT IN ('safaricom','unifiedpay','paywave')
     OR p_reported_success IS NULL OR v_checkout !~ '^[A-Za-z0-9_-]{0,80}$'
     OR v_merchant !~ '^[A-Za-z0-9_-]{0,80}$' OR (v_checkout='' AND v_merchant='') THEN
    RAISE EXCEPTION 'Invalid unlinked callback reference.';
  END IF;
  INSERT INTO public.unlinked_mpesa_callback_inbox(provider,checkout_request_id,merchant_request_id,reported_success)
    VALUES (p_provider,v_checkout,v_merchant,p_reported_success) ON CONFLICT DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN SELECT id INTO v_id FROM public.unlinked_mpesa_callback_inbox
    WHERE provider=p_provider AND checkout_request_id=v_checkout AND merchant_request_id=v_merchant AND reported_success=p_reported_success; END IF;
  RETURN v_id;
END;
$function$;
-- Used before any tournament provider request to fail closed if the inbox
-- migration is absent or unreadable. It does not establish provider health.
CREATE OR REPLACE FUNCTION public.unlinked_callback_inbox_ready()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
BEGIN
  IF coalesce(auth.role(),'') <> 'service_role' THEN RAISE EXCEPTION 'Service role required.'; END IF;
  PERFORM id FROM public.unlinked_mpesa_callback_inbox LIMIT 1;
  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION public.unlinked_callback_inbox_ready() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unlinked_callback_inbox_ready() TO service_role;

CREATE TABLE public.unlinked_callback_review_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  callback_id uuid NOT NULL REFERENCES public.unlinked_mpesa_callback_inbox(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.unlinked_callback_review_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.unlinked_callback_review_attempts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.unlinked_callback_review_attempts TO service_role;
CREATE OR REPLACE FUNCTION public.record_unlinked_callback_review(p_callback_id uuid,p_actor_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE v_id uuid;
BEGIN
  IF coalesce(auth.role(),'') <> 'service_role' OR p_callback_id IS NULL OR p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authorized reviewer required.';
  END IF;
  INSERT INTO public.unlinked_callback_review_attempts(callback_id,actor_id) VALUES (p_callback_id,p_actor_id) RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.record_unlinked_callback_review(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_unlinked_callback_review(uuid,uuid) TO service_role;

REVOKE ALL ON FUNCTION public.record_unlinked_mpesa_callback(text,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_unlinked_mpesa_callback(text,text,text,boolean) TO service_role;
COMMIT;

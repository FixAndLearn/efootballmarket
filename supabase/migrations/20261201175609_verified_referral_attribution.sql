-- Record invitation delivery and first-signup attribution. No rewards are
-- granted. No existing accounts are retroactively attributed.
BEGIN;

ALTER TABLE public.user_invitations
  ADD COLUMN IF NOT EXISTS joined_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider_message_id text;
-- Do not backfill provider_accepted_at for legacy queued rows: only a
-- provider response with a message ID, followed by a persisted receipt,
-- can support an honest "emails sent" count. Never expose the provider ID.
CREATE UNIQUE INDEX IF NOT EXISTS user_invitations_provider_message_id_idx
  ON public.user_invitations(provider_message_id) WHERE provider_message_id IS NOT NULL;
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.user_invitations'::regclass
                 AND conname = 'user_invitations_receipt_requires_provider_id') THEN
    ALTER TABLE public.user_invitations ADD CONSTRAINT user_invitations_receipt_requires_provider_id
      CHECK (provider_accepted_at IS NULL OR nullif(btrim(provider_message_id), '') IS NOT NULL);
  END IF;
END $do$;

CREATE UNIQUE INDEX IF NOT EXISTS user_invitations_one_join_per_user_idx
  ON public.user_invitations(joined_user_id) WHERE joined_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS user_invitations_sent_recipient_idx
  ON public.user_invitations(inviter_id, lower(invitee_email), created_at DESC)
  WHERE joined_user_id IS NULL AND status = 'sent' AND invitee_email IS NOT NULL;

CREATE OR REPLACE FUNCTION public.record_verified_referral(
  p_joined_user_id uuid,
  p_inviter_id uuid,
  p_captured_at timestamptz,
  p_invitation_id uuid DEFAULT NULL
)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp AS $function$
DECLARE
  v_user auth.users%ROWTYPE;
  v_invitation public.user_invitations%ROWTYPE;
BEGIN
  -- This function is callable only by the server service role. In addition,
  -- enforce the role in the function body in case another grant is added.
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required.';
  END IF;
  IF p_joined_user_id IS NULL OR p_inviter_id IS NULL OR p_captured_at IS NULL
     OR p_joined_user_id = p_inviter_id THEN RETURN 'ineligible'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_joined_user_id::text, 53));
  IF EXISTS (SELECT 1 FROM public.user_invitations WHERE joined_user_id = p_joined_user_id) THEN
    RETURN 'already_recorded';
  END IF;
  SELECT * INTO v_user FROM auth.users WHERE id = p_joined_user_id;
  IF NOT FOUND OR v_user.deleted_at IS NOT NULL OR v_user.email IS NULL
     OR v_user.email_confirmed_at IS NULL
     OR p_captured_at < now() - interval '7 days' OR p_captured_at > now() + interval '5 seconds'
     OR p_captured_at > v_user.created_at + interval '5 seconds'
     OR v_user.created_at < p_captured_at - interval '7 days'
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_joined_user_id AND is_suspended IS NOT TRUE)
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_inviter_id AND is_suspended IS NOT TRUE)
     OR lower(v_user.email) = (SELECT lower(email) FROM public.profiles WHERE id = p_inviter_id)
  THEN RETURN 'ineligible'; END IF;

  IF p_invitation_id IS NOT NULL THEN
    SELECT * INTO v_invitation FROM public.user_invitations
      WHERE id = p_invitation_id AND inviter_id = p_inviter_id
        AND lower(invitee_email) = lower(v_user.email)
        AND status = 'sent' AND joined_user_id IS NULL
      FOR UPDATE;
    IF NOT FOUND THEN RETURN 'ineligible'; END IF;
  ELSE
    -- A shared username link can still close an email invitation for the same
    -- inviter/recipient, rather than counting the join as a second invite.
    SELECT * INTO v_invitation FROM public.user_invitations
      WHERE inviter_id = p_inviter_id AND lower(invitee_email) = lower(v_user.email)
        AND status = 'sent' AND joined_user_id IS NULL
      ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE;
  END IF;

  IF v_invitation.id IS NOT NULL THEN
    UPDATE public.user_invitations SET joined_user_id = p_joined_user_id, status = 'joined', joined_at = now()
      WHERE id = v_invitation.id AND joined_user_id IS NULL AND status = 'sent';
  ELSE
    INSERT INTO public.user_invitations (inviter_id, invitee_email, code, status, joined_user_id, joined_at)
      VALUES (p_inviter_id, lower(v_user.email), 'join_' || replace(gen_random_uuid()::text, '-', ''),
              'joined', p_joined_user_id, now());
  END IF;
  RETURN 'recorded';
END;
$function$;

REVOKE ALL ON FUNCTION public.record_verified_referral(uuid, uuid, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_verified_referral(uuid, uuid, timestamptz, uuid) TO service_role;

COMMIT;

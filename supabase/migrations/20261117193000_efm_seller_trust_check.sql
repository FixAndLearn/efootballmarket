-- EFM Trust Check is a low-data seller trust review, separate from government-ID KYC.
-- It does not store identity documents, login credentials, OTPs, or backup codes.

BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_efm_trust_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS efm_trust_verified_at timestamptz;

-- This boolean is a public trust signal, not personal or financial data.
-- The verification timestamp remains private to service-role/admin queries.
GRANT SELECT (is_efm_trust_verified) ON public.profiles TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.seller_verification_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  game_display_name text NOT NULL CHECK (char_length(btrim(game_display_name)) BETWEEN 2 AND 60),
  game_platform text NOT NULL CHECK (game_platform IN ('android', 'ios', 'playstation', 'steam', 'xbox')),
  seller_note text CHECK (seller_note IS NULL OR char_length(seller_note) <= 600),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'under_review', 'needs_info', 'approved', 'rejected', 'revoked')),
  admin_note text,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Prevent direct authenticated inserts/updates from self-awarding the badge.
-- Only the trusted server/service-role review endpoint may set the trust fields.
CREATE OR REPLACE FUNCTION public.protect_efm_trust_verification_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
BEGIN
  IF coalesce(auth.role(), '') = 'service_role'
     OR (coalesce(auth.role(), '') = '' AND session_user IN ('postgres', 'supabase_admin')) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.is_efm_trust_verified := false;
    NEW.efm_trust_verified_at := NULL;
  ELSE
    NEW.is_efm_trust_verified := OLD.is_efm_trust_verified;
    NEW.efm_trust_verified_at := OLD.efm_trust_verified_at;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_profiles_guard_efm_trust_verification ON public.profiles;
CREATE TRIGGER trg_profiles_guard_efm_trust_verification
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_efm_trust_verification_fields();

CREATE INDEX IF NOT EXISTS seller_verification_requests_status_created_idx
  ON public.seller_verification_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS seller_verification_requests_seller_created_idx
  ON public.seller_verification_requests(seller_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS seller_verification_requests_one_open_per_seller_idx
  ON public.seller_verification_requests(seller_id)
  WHERE status IN ('pending', 'under_review');

ALTER TABLE public.seller_verification_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.seller_verification_requests FROM anon, authenticated;
GRANT ALL ON TABLE public.seller_verification_requests TO service_role;

DROP TRIGGER IF EXISTS trg_seller_verification_requests_updated_at
  ON public.seller_verification_requests;
CREATE TRIGGER trg_seller_verification_requests_updated_at
  BEFORE UPDATE ON public.seller_verification_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMIT;

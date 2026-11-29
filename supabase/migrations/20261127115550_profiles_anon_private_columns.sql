-- Keep anonymous storefront discovery while removing anonymous direct reads
-- of legal names and internal role/suspension flags. Public seller projections
-- no longer request those fields. Private contact/balance fields remain covered
-- by the existing PII lockdown migration.
BEGIN;
REVOKE SELECT (first_name, last_name, role, is_suspended) ON TABLE public.profiles FROM anon;
COMMIT;

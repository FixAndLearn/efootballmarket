-- New Google OAuth identities must not get an app profile at auth-user creation.
-- The callback creates it only after the user explicitly self-attests to the
-- Terms and 18+ requirement. Email/password signups keep their existing path.
-- Apply before deploying the matching callback; it needs SUPABASE_SERVICE_ROLE_KEY
-- to create new Google profiles and record consent in server-only app_metadata.

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_raw_username TEXT;
  v_username TEXT;
  v_clean_id TEXT;
BEGIN
  -- Supabase creates auth.users before our OAuth callback can collect the
  -- registration consent. Leave new Google identities without a marketplace
  -- profile; the callback provisions both profile and buyer role after the
  -- browser confirms age and Terms. Existing Google profiles are untouched.
  IF NEW.raw_app_meta_data->>'provider' = 'google'
     OR NEW.raw_app_meta_data->'providers' ? 'google' THEN
    RETURN NEW;
  END IF;

  PERFORM set_config('app.internal_ledger_op', 'true', true);
  v_clean_id := substr(replace(NEW.id::text, '-', ''), 1, 6);

  v_raw_username := regexp_replace(
    lower(COALESCE(
      NULLIF(btrim(NEW.raw_user_meta_data->>'username'), ''),
      NULLIF(btrim(NEW.raw_user_meta_data->>'user_name'), ''),
      NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
      'trader_' || v_clean_id
    )),
    '[^a-z0-9_-]', '', 'g'
  );

  IF length(v_raw_username) < 3 THEN
    v_raw_username := 'trader_' || v_clean_id;
  END IF;
  v_raw_username := left(v_raw_username, 24);

  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE lower(username) = lower(v_raw_username) AND id <> NEW.id
  ) THEN
    v_username := left(v_raw_username, 17) || '_' || v_clean_id;
  ELSE
    v_username := v_raw_username;
  END IF;

  IF lower(v_username) = ANY (ARRAY[
       'admin','administrator','support','help','helpdesk','escrow',
       'efootballmarket','efm','official','staff','team','moderator','mod',
       'system','root','owner','seller','buyer','payments','billing',
       'security','verify','verified','dispute','customer','service',
       'customercare','marketplace']) THEN
    v_username := 'trader_' || v_clean_id;
  END IF;

  BEGIN
    INSERT INTO public.profiles (
      id, username, first_name, last_name, phone_number, country, email, role
    )
    VALUES (
      NEW.id,
      v_username,
      COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'first_name'), ''), NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(COALESCE(NEW.email, 'Trader'), '@', 1), 'Trader'),
      COALESCE(NEW.raw_user_meta_data->>'last_name', ''),
      COALESCE(NEW.raw_user_meta_data->>'phone_number', ''),
      'KEN',
      NEW.email,
      'user'
    )
    ON CONFLICT (id) DO UPDATE
    SET email = COALESCE(EXCLUDED.email, public.profiles.email);
  EXCEPTION WHEN unique_violation THEN
    INSERT INTO public.profiles (
      id, username, first_name, last_name, phone_number, country, email, role
    )
    VALUES (
      NEW.id,
      'trader_' || substr(replace(NEW.id::text, '-', ''), 1, 10),
      COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'first_name'), ''), 'Trader'),
      COALESCE(NEW.raw_user_meta_data->>'last_name', ''),
      COALESCE(NEW.raw_user_meta_data->>'phone_number', ''),
      'KEN',
      NEW.email,
      'user'
    )
    ON CONFLICT (id) DO NOTHING;
  END;

  INSERT INTO public.user_roles (user_id, role_id)
  VALUES (NEW.id, 'buyer')
  ON CONFLICT (user_id, role_id) DO NOTHING;

  RETURN NEW;
END;
$function$;

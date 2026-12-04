-- Atomic moderator suspension + listing archive, and checkout reservation guard.
-- No data is rewritten at migration time; changes occur only when an admin
-- action or checkout explicitly invokes these functions.

CREATE OR REPLACE FUNCTION public.reserve_listing_for_checkout(
  p_listing_id uuid,
  p_order_id uuid,
  p_hold_minutes integer DEFAULT 30
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_rows integer;
BEGIN
  IF p_listing_id IS NULL OR p_order_id IS NULL THEN
    RAISE EXCEPTION 'Listing and order are required.';
  END IF;
  IF p_hold_minutes IS NULL OR p_hold_minutes < 1 OR p_hold_minutes > 240 THEN
    RAISE EXCEPTION 'Hold must be between 1 and 240 minutes.';
  END IF;

  -- The listing must still be available at the write boundary, not just at an
  -- earlier application read. The single UPDATE also serializes competitors.
  UPDATE public.listings
     SET reserved_order_id = p_order_id,
         reserved_until = now() + make_interval(mins => p_hold_minutes),
         updated_at = now()
   WHERE id = p_listing_id
     AND status = 'published'
     AND deleted_at IS NULL
     AND (
       reserved_order_id IS NULL
       OR reserved_order_id = p_order_id
       OR reserved_until IS NULL
       OR reserved_until < now()
     );
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_suspend_user_atomic(
  p_target_user_id uuid,
  p_report_id uuid DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_profile_rows integer;
  v_listing_rows integer;
  v_report_rows integer;
BEGIN
  IF p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'Target user is required.';
  END IF;

  UPDATE public.profiles
     SET is_suspended = true,
         updated_at = now()
   WHERE id = p_target_user_id;
  GET DIAGNOSTICS v_profile_rows = ROW_COUNT;
  IF v_profile_rows <> 1 THEN
    RAISE EXCEPTION 'Target user profile not found.';
  END IF;

  UPDATE public.listings
     SET status = 'archived',
         updated_at = now()
   WHERE seller_id = p_target_user_id
     AND status = 'published';
  GET DIAGNOSTICS v_listing_rows = ROW_COUNT;

  IF p_report_id IS NOT NULL THEN
    UPDATE public.reports r
       SET status = 'resolved',
           reviewed_by = p_actor_id,
           updated_at = now()
     WHERE r.id = p_report_id
       AND r.target_type = 'listing'
       AND r.status IN ('pending', 'investigating')
       AND EXISTS (
         SELECT 1
           FROM public.listings l
          WHERE l.id = r.target_id
            AND l.seller_id = p_target_user_id
       );
    GET DIAGNOSTICS v_report_rows = ROW_COUNT;
    IF v_report_rows <> 1 THEN
      RAISE EXCEPTION 'Report is not open or is not linked to the target seller.';
    END IF;
  END IF;

  RETURN v_listing_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_suspend_user_atomic(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_suspend_user_atomic(uuid, uuid, uuid) TO service_role;

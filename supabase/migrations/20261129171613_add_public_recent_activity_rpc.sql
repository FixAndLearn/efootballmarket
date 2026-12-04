-- ============================================================================
-- Migration: Add strictly anonymized public recent marketplace activity RPC
-- Powers Page 1 (/) live activity pulse without exposing PII, order IDs,
-- phone numbers, or seller emails.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_public_recent_activity()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH latest_listings AS (
    SELECT
      'listing_published'::text AS event_type,
      CONCAT(l.overall_team_strength, ' OVR · ', UPPER(REPLACE(l.platform::text, '_', ' ')), ' squad listed') AS label,
      ROUND(l.price)::bigint AS amount_kes,
      CONCAT('/listings/', l.id) AS href,
      l.created_at AS occurred_at
    FROM public.listings l
    WHERE l.status = 'published'
      AND l.deleted_at IS NULL
    ORDER BY l.created_at DESC
    LIMIT 2
  ),
  latest_completed_orders AS (
    SELECT
      'escrow_completed'::text AS event_type,
      'Escrow trade confirmed & settled'::text AS label,
      ROUND(o.total_amount)::bigint AS amount_kes,
      '/escrow-guarantee'::text AS href,
      o.updated_at AS occurred_at
    FROM public.orders o
    WHERE o.status = 'completed'
    ORDER BY o.updated_at DESC
    LIMIT 2
  ),
  latest_tournaments AS (
    SELECT
      'tournament_open'::text AS event_type,
      t.title AS label,
      ROUND(t.prize_pool_kes)::bigint AS amount_kes,
      '/tournaments'::text AS href,
      t.updated_at AS occurred_at
    FROM public.tournaments t
    WHERE t.status IN ('registration_open', 'in_progress')
    ORDER BY t.updated_at DESC
    LIMIT 2
  ),
  combined AS (
    SELECT * FROM latest_listings
    UNION ALL
    SELECT * FROM latest_completed_orders
    UNION ALL
    SELECT * FROM latest_tournaments
  )
  SELECT COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'event_type', c.event_type,
          'label', c.label,
          'amount_kes', c.amount_kes,
          'href', c.href,
          'occurred_at', c.occurred_at
        )
        ORDER BY c.occurred_at DESC
      )
      FROM combined c
    ),
    '[]'::jsonb
  );
$$;

REVOKE ALL ON FUNCTION public.get_public_recent_activity() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_recent_activity() TO anon, authenticated;

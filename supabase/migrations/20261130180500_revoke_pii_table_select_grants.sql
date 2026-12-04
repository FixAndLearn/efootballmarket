-- Replace table-level SELECT with safe column-level SELECT grants on scammer_reports and wanted_requests
BEGIN;

REVOKE SELECT ON TABLE public.scammer_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id,
  phone_number,
  username_alias,
  platform_source,
  incident_summary,
  amount_scammed_kes,
  evidence_notes,
  verified_status,
  reviewed_by,
  created_at,
  updated_at
) ON TABLE public.scammer_reports TO anon, authenticated;

REVOKE SELECT ON TABLE public.wanted_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id,
  user_id,
  title,
  description,
  preferred_platform,
  min_overall_rating,
  target_playstyle,
  key_players_wanted,
  budget_kes,
  buyer_name,
  status,
  created_at,
  updated_at
) ON TABLE public.wanted_requests TO authenticated;

COMMIT;

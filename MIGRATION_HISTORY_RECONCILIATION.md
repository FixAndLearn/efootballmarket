# Supabase migration history reconciliation — staged findings

**Project:** `fdnflvbknoopethbihns`  
**Checked:** 2026-11-27 (read-only catalog/history queries)  
**Status:** Do not repair or rewrite the migration ledger automatically.

## Live migration ledger observed

The live `supabase_migrations.schema_migrations` query returned 17 rows, with latest entries:

- `20261127111953_allow_paywave_settlement`
- `20261117175000_service_only_table_lockdown`
- `20261117173500_username_integrity`
- `20261117151053_scrub_email_usernames`
- `20261117111453_b2c_helpers_and_pruning`
- `20261117111447_finalize_b2c_payout_fn`
- `20261117111440_b2c_payout_reconciliation`
- `20261117093453_remove_dead_storage_policies`
- `20261117093216_security_hardening_phase1`
- `20261117000000_pii_read_lockdown`
- `20261114184512_secure_money_action_rpcs`
- `20261114184511_shared_runtime_state`
- `20261114184510_p0_mpesa_settlement_guardrails`
- `20261113121301_add_listings_player_search_text`
- `20261113121045_website_performance_and_fk_indexes`
- `20261113085800_create_availability_pings_table`
- `20261113082147_production_full_hardening_and_schema_sync`

## Local migration directory observed

The local repository includes legacy timestamp aliases such as `20261110_*.sql`, date-only `20261117_*.sql`, and later timestamped files. Several names/versions do not match the live ledger's version/name pairs. The directory also contains trust/safety and WhatsApp queue migrations not present in the 17-row result; the live schema may already contain some of those objects, so an absent ledger row is not evidence the SQL is safe to replay.

Two forward-only migrations were applied to production through Supabase's migration tool on 2026-11-27 and the local filenames now match the live versions:

- `20261127115542_atomic_admin_suspend_and_checkout_reservation.sql`
- `20261127115550_profiles_anon_private_columns.sql`

This does not repair the older migration-history mismatches listed above; reconciliation is still required before replaying or baselining historical SQL.

## Safe reconciliation plan

1. Take a schema-only backup and export the complete live schema, policies, grants, constraints, triggers, and function definitions.
2. Compare every local SQL file to those live definitions and classify it as applied, partially applied, superseded, or not applied. Do not use filename similarity alone.
3. Create a fresh branch/staging database from a known baseline and verify it can recreate the production-relevant schema without replay collisions.
4. Use Supabase's supported migration repair/baseline tooling only after the classifications are reviewed. Never insert missing migration-history rows merely to make status output look clean.
5. The two narrowly scoped forward migrations were already applied on production with Supabase's migration runner, which recorded the exact versions above. Verify their live definitions/grants after deployment; apply future schema changes to staging before promotion.

The historical ledger was not rewritten or repaired. Two explicitly approved forward migrations were applied and recorded; they modify function definitions and anonymous column grants only, not existing business rows.

## Subsequent narrowly scoped safety migrations

Three forward migrations were applied through the Supabase migration runner:
`20261202211732_null_safe_payment_attempts`, `20261202211954_record_listing_evidence`,
and `20261202212019_unlinked_callback_inbox`. The first was guarded against the
specific live routine hash during deployment. The other two add service-only,
RLS-protected review tables and routines; they did not alter financial records.
The checked-in SQL has equivalent definitions and retains explanatory comments;
the production statements were formatted more compactly. The null-safe local
migration also accepts the checked-in predecessor's hash for fresh test schemas.
No historical migration rows were modified. The later v3 reservation and
clearance migrations are under `supabase/drafts/` and must not be auto-applied.

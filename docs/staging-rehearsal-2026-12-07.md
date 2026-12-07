# Staging clone & rehearsal — honest status (2026-12-07)

Owner direction (2026-12-07): "implement too" (item 4), including a rehearsal
against the provider sandbox.

## What was verified/done

- **Production schema inventory** (read-only, via Supabase connector):
  50 base tables · 171 functions · 55 RLS policies · 46 triggers · 0 views.
- **Staging project** `dxaodfhpejskidjhqmhf` confirmed ACTIVE_HEALTHY
  (eu-west-1, Postgres 17.12) but it is **not a production clone**: it contains
  only the callback-inbox migration. Schema fingerprint cannot be compared
  until the clone exists.
- **No `pg_dump` reachable** with the tools available here (the connector runs
  SQL against a project; it is not a dump/restore transport, and the production
  connection string is not in this environment). Supabase database branching is
  `Pro`-plan gated (HTTP 402 `entitlement_required`).
- **Provider-sandbox leg is blocked:** the Paywave integration was never
  wired to a sandbox, and no Paywave sandbox credentials exist in the env this
  session can see. Nothing here was run against live money, which is correct —
  a rehearsal must not move real funds.

## What the rehearsal actually requires (owner-only steps)

1. From a machine with the **production connection string** (Supabase dashboard
   → Project `fdnflvbknoopethbihns` → Settings → Database → connection string):
   ```bash
   pg_dump --schema-only --no-owner --no-privileges "$PROD_DB_URL" > prod-schema.sql
   psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -f prod-schema.sql
   ```
   (Staging already holds the two inbox objects; expect a harmless duplicate
   error on them, or drop them first. Never restore customer rows.)
2. Object-by-object compare of tables/constraints/policies/grants/triggers
   (`\d+`, `pg_policies`, `pg_trigger`, grants) — record counts here.
3. Apply the v3 clearance migration (`supabase/drafts/20261202212102_…sql`,
   already in production as `atomic_listing_clearance_v3`) to staging.
4. Rehearse the flows with seeded accounts (see the swap design doc §Phase 2),
   then v2 purchase/resume paths, recall-claim freeze, and manual-Till
   reconciliation — all against staging only.
5. Only after the rehearsal passes: consider `LISTING_CLEARANCE_V3_ENABLED`
   gate review for preview, and swap Phase 2 sign-off.
6. Paywave sandbox: request sandbox merchant credentials from Paywave support;
   rehearse collection of a KES 1 test item end-to-end before the next large
   enablement.

## Gates this report does NOT clear

- Swap settlement (see `docs/swap-settlement-design-2026-12-07.md`).
- Buyer self-cancel (kept paused deliberately — a self-cancel followed by an
  offline payment is the double-spend the pause exists to stop).
- Recall-claim rejection with seller payout (the DB transition itself is
  refused by the production write guard; it needs a finance reconciliation RPC,
  not an app toggle).
- Any staging data purge/refill, any live financial write.

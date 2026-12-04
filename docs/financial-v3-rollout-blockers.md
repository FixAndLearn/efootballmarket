# Financial safeguards v3: deployment gate

The checkout-clearance and tournament-prompt paths are unapproved drafts;
their feature flags default to false. Do not apply the draft v3 SQL or enable
those payment flows until the checks below are completed. The independent
null-safe guard, observation storage, and callback-inbox storage are applied
in production; the inbox flag controls whether callback references are captured.
No observation is independent evidence: an authorized person must actually
verify the external buyer, provider and statement records. No specific order is
cleared by adding these migrations.

## Known blockers

- The local callback inbox preserves minimal authenticated early-callback
  references and provides a super-admin action to re-query the provider after
  an exact tournament payment ID match. It does not automatically process the
  queue. If the provider IDs were never attached, the event cannot be safely
  matched by phone or amount; an operator must reconcile it against provider
  records. Database outages, callback delivery failures, unauthenticated
  callbacks and failed inbox writes still require provider/operator recovery.
  Verify the full operational process, monitoring and retention before use.
- A database transaction cannot lock a transfer or a phone prompt at the
  external provider. Evidence can change after the database check but before
  the external request; a buyer may also make a later manual Till transfer.
  Confirm operational reconciliation, monitoring, refund procedures and the
  accepted residual risk before reopening any historical listing.
- Local PostgreSQL 17.11 tests exercised six genuine multi-session cases: competing listing orders,
  an old receipt committed during checkout, a newer contradictory observation,
  the final tournament seat, a competing legacy participant insert, and early
  callback capture/deduplication. They use a
  synthetic schema, not a production-schema rehearsal or exhaustive race
  coverage. Rehearse all migrations against a faithful isolated copy of the
  production schema, test old-app overlap and remaining races, and check real
  constraints, grants, triggers, and lock ordering. A previous Supabase branch
  attempt was rejected by the project plan; never use production for test
  financial writes.
- Verify the actual provider's authentication, status responses, timeout and
  callback behavior in a safe provider sandbox or other approved test setup.
  A status result without an amount and receipt is not settlement proof. Test
  reconciliation of successful charges, ambiguous initiation, early/duplicate
  callbacks and held seats before enabling. Never send an unapproved live charge.
- The production v2 settlement guard has a SQL-null edge case in its count of
  possible old attempts. `20261202211732_null_safe_payment_attempts.sql` fixes
  and was applied to production as migration `20261202211732`. A read-only aggregate at review time
  found no pending protocol-2 orders with multiple possibly chargeable attempts;
  that is a point-in-time result, not a guarantee about future data.

## Rollout and rollback principles

After the blockers are resolved, independently review and rehearse migration
ordering, service-role permissions, trigger interactions, active old deployments,
admin authorization, and error/alert handling before any approved activation.
The listing observation and callback inbox migrations are already applied to
production. The still-unapproved reservation and clearance SQL is in
`supabase/drafts/`, outside automatic migration paths. When approved, give it
fresh migration versions and apply in dependency order. Tournament initiation
checks the inbox flag and database readiness before any prompt.
Keep flags off while deploying and validating. Roll out and monitor each flow
separately, with an operator ready to reconcile any charge.

Turning flags off stops new v3 entry points; it does not cancel an already sent
prompt, undo a manual Till transfer, remove a reservation, clear a pending
payment or refund anyone. Preserve evidence and reconcile all in-flight cases.
Withdrawals, swap settlement, and final escrow release remain separate paused
work and are not enabled by these flags.

## Separate staging project

The user-provisioned staging project `dxaodfhpejskidjhqmhf` is healthy but
initially had no public application tables or migration history. It is not a
production-schema clone. The standalone callback inbox was installed there as
migration `20261203074615_staging_unlinked_callback_inbox` (equivalent SQL,
reformatted for the migration API). A rolled-back synthetic test passed for RLS,
privileges, authorization, readiness, duplicate callbacks, review auditing,
and invalid references. No test inbox rows remained. This does not test real
provider delivery, concurrent requests, or the other application migrations.

Before a production-equivalent rehearsal, obtain a reviewed schema-only export
of production (no customer or financial rows), restore it to staging after
planning the collision with the two already-created inbox tables/functions,
and compare objects, constraints, policies, grants, triggers and definitions.
The historical migration directory is not a complete baseline and must not be
blindly replayed or recorded as if it were. Do not copy production secrets or
real customer/financial data to staging. Continue to use synthetic test data
and a separately configured provider sandbox.

## Re-running local multi-session tests

Use a **disposable** local PostgreSQL 17 instance with a Unix socket under `/tmp`
and a local user allowed to create databases and roles. Run
`EFM_TEST_PG_SOCKET=/tmp/your-test-socket npm run test:postgres-races`. The
script creates and drops a randomly named test database and may create local
`anon`, `authenticated`, and `service_role` roles. It refuses a non-Unix socket,
but that alone does not make a shared server safe to test against. It does not
connect to production or call a payment provider.

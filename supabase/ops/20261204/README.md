# Money reconciliation ops kit — 2026-12-04

Resolution scripts for the two in-flight money cases. Full evidence pack,
timeline and decision tree: `docs/money-reconciliation-2026-12-04.md`.

## Files

- `01_evidence_readonly.sql` — re-runnable evidence queries (no writes).
- `02_case1400_verified_paid.sql` — Case 1, statement shows the KES 1,400 landed.
- `03_case1400_no_transfer.sql` — Case 1, statement shows no transfer.
- `04_case1100_cancel_abandoned.sql` — Case 2, cancel the abandoned KES 1,100 checkout.
- `verify-dry-run.mjs` — offline verification harness (see below).

## Rules

1. Never run 02/03/04 before the external statement/provider check is done and
   its result is written into the operator inputs. The scripts record reality;
   they do not decide it.
2. All write scripts end in `ROLLBACK` (dry run). Review the dry-run, then
   replace the final `ROLLBACK` with `COMMIT` to apply. They abort on any
   state drift since the 2026-12-04 review.
3. Exactly one of 02/03 applies to Case 1 — never both.
4. No script marks a payment completed, inserts settlement receipts, moves
   wallet balances, or edits listings. Those remain provider-confirmed paths.

## Offline verification (no production contact)

```bash
npm i --no-save @electric-sql/pglite@0.6.1
node supabase/ops/20261204/verify-dry-run.mjs
```

Replicates the live tables, check constraints and the exact production trigger
functions (`guard_mpesa_payment_completion`, `guard_new_payment_order_status`,
`guard_order_escrow_lock`, `guard_checkout_protocol_version`,
`guard_purchase_settlement_reservation`, `sync_listing_reservation`,
`guard_escrow_funding`) read from the live catalog on 2026-12-04, seeds the
reviewed production state, and exercises every script: placeholder refusal,
happy paths (rolled back), and fail-closed behavior on changed state.

**Result 2026-12-04: 13 passed, 0 failed.** The harness caught and fixed one
real bug (the refund-receipt placeholder passed the receipt regex).

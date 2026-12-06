# Money reconciliation — 2026-12-06 (four abandoned checkouts, owner's own account)

**Status:** evidence pack complete; resolution scripts prepared in
`supabase/ops/20261206/` — **NOT executed**. All four are the owner's own
`marketadmin` account, phone `+254794400365`, all v2 purchase orders, escrows
pending with zero held; listings stay `published`.

**Trigger:** full sweep after the tournament-v3 activation showed the only
open money items on the platform: orders (buyer = owner) stuck in
`payment_pending`.

## Inventory (verified 2026-12-06, server time 2026-12-06 10:36 UTC)

| Order | Amount | Order created | STK intent | Payment state | Escrow | Listing |
|---|---|---|---|---|---|---|
| `EFM-MXA5FHWU-568` `3dcbaa84…` | 400 | 2026-12-05 08:26 EAT | `FCID0512202611484012894`, intent `2d48296f…` created 08:48 | `pending`, no receipt, no result code | pending, 0 held | `f8ea8dc6…` published |
| `EFM-MXA2BBGA-084` `6609cc4f…` | 500 | 2026-12-05 06:59 EAT | `FCID0512202619064922042`, intent `58b9fada…` created 16:06 | `pending`, no receipt, no result code | pending, 0 held | `3dd25ae0…` published |
| `EFM-MX9JINXP-641` `dae0f4a7…` | 200 | 2026-12-04 22:13 EAT | **none** (pre-fix dead reservation) | — | pending, 0 held | `f25f97e5…` published |
| `EFM-MX9JJQVR-954` `b6d56cf2…` | 750 | 2026-12-04 22:14 EAT | **none** (pre-fix dead reservation) | — | pending, 0 held | `fac5d523…` published |

**Owner confirmation (2026-12-06):** both Dec-5 STK prompts were delivered to
his phone and **he cancelled them; no payment was made**. The two Dec-4 orders
predate the Dec-5 STK delivery fix (PR #7/#8) — abandoned, no intent ever
persisted.

## What this means

- No funds moved for any of the four; nothing to refund; no settlement
  receipts exist (verify with query `01_evidence_readonly.sql` — zero rows required).
- By design, a cancelled/timed-out prompt is **never auto-marked failed**
  (a cancel is not proof funds weren't collected), so the two Dec-5 attempts
  stay `pending` and the orders stay `payment_pending` until statement-backed
  reconciliation — the pause on order cancellation and receipt rejection
  exists for exactly this.
- The two Dec-4 orders (no payment rows) are the same class as Case 2 of
  2026-12-04 and are likewise deferred by the nightly housekeeping cron.

## What to do (in order)

1. **Statement check (mandatory, owner):** Till `1572931` statement and the
   Paywave dashboard, windows Dec 4 22:00 EAT → Dec 6, for credits of
   KES 200 / 400 / 500 / 750 from `+254794400365` and any manual Till transfers
   for these orders. Also confirm Paywave shows no successful collection for
   `FCID0512202611484012894` / `FCID0512202619064922042`.
2. **If any transfer is found → STOP.** Do not run the matching script; treat
   as verified-paid and follow the refund/retain decision tree instead (see
   `docs/money-reconciliation-2026-12-04.md`).
3. **If clean → run the matching scripts** (`02`–`05`), dry-run first, then
   `COMMIT`. Each script is fail-closed: it refuses to touch anything that has
   drifted since this review (changed payment/order/escrow state, new payment
   row, settlement receipt, re-reserved listing).
4. **Separately (owner, non-blocking):** the housekeeping stale-checkout alert
   will stay silent once these are closed; the email handle
   `/u/edisonkai365gmailcom` (owner's own) still leaks the email in the public
   profile — change it in the profile settings.

## Out of scope / not authorized

- No writes were performed to close these as part of this review. The scripts
  exist so the resolution follows the same evidence-based procedure as the
  2026-12-04 cases.
- The pause on swaps, cancellation, receipt rejection, recall-claim payout
  stays in place; these scripts are the *reconciliation* path the pause points to.
- `supabase_migrations` ledger rows are never inserted; the migration
  directory is never replayed.

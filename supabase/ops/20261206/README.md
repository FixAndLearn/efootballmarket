# Money reconciliation ops kit — 2026-12-06 (four abandoned checkouts)

Resolution scripts for the owner's four stuck own-account orders, verified
2026-12-06 against production (all v2 purchase orders from `marketadmin`,
phone `+254794400365`, escrows pending with zero held):

| # | Order | Amount | State | What it is |
|---|-------|--------|-------|------------|
| 1 | `EFM-MXA5FHWU-568` (`3dcbaa84…`) | KES 400 | payment_pending; STK intent `2d48296f…` (FCID0512202611484012894) `pending`; no receipt, no result code | Prompt delivered; owner **cancelled**, no transfer |
| 2 | `EFM-MXA2BBGA-084` (`6609cc4f…`) | KES 500 | payment_pending; STK intent `58b9fada…` (FCID0512202619064922042) `pending` | Same — prompt delivered, owner cancelled |
| 3 | `EFM-MX9JINXP-641` (`dae0f4a7…`) | KES 200 | payment_pending; **no payment row** | Abandoned before initiation (pre-fix) |
| 4 | `EFM-MX9JJQVR-954` (`b6d56cf2…`) | KES 750 | payment_pending; **no payment row** | Abandoned before initiation (pre-fix) |

Listings stay `published` throughout; no wallet balances move; no settlement
receipts are created; no tournament data is touched.

## Files

- `01_evidence_readonly.sql` — re-runnable evidence queries (no writes).
- `02_kes400_cancelled_prompt.sql` — Case 1: payment → failed (statement note appended), order → cancelled, escrow → cancelled. **Requires Till statement check first.**
- `03_kes500_cancelled_prompt.sql` — Case 2: same shape for KES 500.
- `04_kes200_no_attempt.sql` — Case 3: order + escrow → cancelled (no payment attempt ever happened).
- `05_kes750_no_attempt.sql` — Case 4: the KES 750 mate of Case 3.

## Rules

1. **Nothing runs before the Till 1572931 statement check.** The scripts
   require a written statement-check summary into the operator input; they
   never decide whether money moved. The owner said both prompts were
   cancelled (2026-12-06), but the statement is the evidence — scan the
   relevant windows (Dec 4 22:00 EAT onward) and confirm no KES 200/400/500/750
   credits from `+254794400365` and no manual Till transfers for these orders.
2. All write scripts end in `ROLLBACK` (dry run). Review output, then replace
   the final `ROLLBACK` with `COMMIT`. They abort on any state drift.
3. Cases 3 and 4 check for zero payment rows; if a payment has appeared since
   this review, they abort — re-review instead.
4. Cases 1 and 2 check the payment is still `pending` with the exact checkout
   request IDs; on drift they abort — re-review instead.
5. No script marks a payment `completed`, creates settlement receipts, touches
   wallet balances, or edits listings. Those are provider-confirmed paths.
6. NEVER insert rows into `supabase_migrations.schema_migrations` or replay the
   migrations directory. This kit only uses reviewed DML guarded by
   fail-closed assertions, executed by the operator or an authorized agent via
   the SQL editor / a one-off connector call — by hand, with the dry-run first.

## Decision tree

- Statement shows a matching transfer for any of the four → STOP; do not run
  the matching script; the money needs the refund/retain decision instead
  (see `docs/money-reconciliation-2026-12-04.md` Case 1 for that shape).
- Statement clean (no transfers) → run the matching script(s), dry-run first.
- Uncertain → leave rows alone; the housekeeping cron keeps flagging the
  orders; nothing breaks while they sit.

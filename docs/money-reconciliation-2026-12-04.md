# Money reconciliation — 2026-12-04 (the two in-flight cases)

> **RESOLVED 2026-12-04.** Owner confirmed in conversation: (1) no KES 1,400 was ever sent — receipt `UYYFFHIIK` was a test claim; (2) the KES 1,100 checkout was an unreal test with no transfer. Both were the owner's own accounts/phone.
> Executed via Supabase (dry-run → commit → verify) by the agent with owner authorization:
> - **Case 1:** script `03` applied — payment `751ec525…` → `failed`, owner confirmation recorded in `raw_callback.statement_reconciliation`, original claim preserved, audit row + buyer notification written. Order/escrow/listing untouched (already cancelled/published).
> - **Case 2:** script `04` applied — order `00fb9005…` + escrow `ee812cca…` → `cancelled`, audit row + notification written. Listing untouched (published, no reservation).
> - **Post-checks:** 0 pending/processing payments, 0 `payment_pending` orders, 2 reconciliation audit rows, 2 notifications, both listings published with no reservation, no wallet movement. The nightly housekeeping stale-checkout alert is now silent.
> The sections below are the pre-execution evidence pack, kept for the record.

**Scope:** the only two unresolved money items on the platform (verified by full sweep: no other pending/processing payments, no other receipt claims, no pending withdrawals, no open disputes/recall claims, tournament payments all completed, all wallet balances 0.00, callback inbox empty).

**Status: RESOLVED 2026-12-04 (see the banner at the top).** The resolution scripts were prepared, verified offline against a replica of the live schema/triggers (13/13 checks passed), then executed via the Supabase connector (dry-run → COMMIT) after the owner confirmed both cases were unreal tests — see the opening banner and the PENDING-ISSUES entry for the post-state (0 pending payments, 0 `payment_pending` orders). The paragraph below is the pre-execution evidence pack, kept for the record.

---

## Case 1 — KES 1,400 · order `EFM-MWZKQL81-713` · claimed receipt `UYYFFHIIK`

| Field | Value |
|---|---|
| Order | `613f9deb-d5c8-49ad-a980-976747f6022e` — **cancelled** (2026-12-01 05:50 EAT) |
| Payment | `751ec525-8f03-4820-8899-04e3e005ddbd` — **pending**, no provider result code |
| Provider attempt | Paywave-style checkout `FCID2811202601503125251`, merchant ref `5e29-4954-b922-38c736437d4c73396647` |
| Amount | KES 1,400 (fee 70, seller net 1,330 — never funded) |
| Listing | `c4991de1…` "3221 OVR 8-Epic (Yaya Toure & Steven Gerald) Android Squad" — **published**, reservation cleared |
| Seller | `lone-ranger_` (0715572661) |
| Buyer | `twomanacconly` — registered **6 minutes before checkout**, profile phone empty, **payment phone `254794400365` = the super-admin's own number** |
| Escrow | `33b4486a…` — cancelled, held 0, never funded |
| Buyer claim | `raw_callback.buyer_submitted_receipt = "UYYFFHIIK"`, submitted 2026-11-28 01:51 EAT, state `awaiting_statement_reconciliation` |
| Settlement receipts | **None** for this payment or receipt code — the claim is unverified |

### Timeline (EAT, UTC+3)
1. **Nov 28, 01:43** — `twomanacconly` account created.
2. **01:49:53** — order created (KES 1,400).
3. **01:50:29** — payment attempt initiated (`FCID28112026…`), phone 254794400365.
4. **01:51:28** — buyer submits receipt `UYYFFHIIK` through the manual-claim path. The provider status query did **not** confirm success at that moment (the claim path only runs when it doesn't). Admin alert email dispatched.
5. **Dec 1, 05:50:06–07** — order + escrow cancelled atomically. **No audit row exists for the cancellation** — actor unknown (older deploy/cron/manual). Open question, not a blocker.
6. Since then: payment sits `pending`; nightly housekeeping defers it to an operator (by design it never auto-cancels).

### What we cannot know from the app
Whether KES 1,400 actually reached Till `1572931`. The receipt code alone is a claim, never proof. Only the **Till statement / Paywave dashboard** can answer.

---

## Case 2 — KES 1,100 · order `EFM-MX4WP1U1-299` · abandoned checkout

| Field | Value |
|---|---|
| Order | `00fb9005-e8f5-4fd7-923a-64c12a6bab35` — **payment_pending** since 2026-12-01 19:23 EAT |
| Payment | **No payment row exists at all** |
| Listing | `ea667c18…` "3206 OVR 38-Epic (Blitz Curler Del Piero & Big Time Dembele) Android Squad" — **published**, reservation cleared |
| Seller | `alphake` (+254715632839) |
| Buyer | **`marketadmin` — the super-admin account itself** (+254794400365) |
| Escrow | `ee812cca…` — pending, held NULL, never funded |
| Observations / receipts | None |

Reads as a test checkout where payment initiation never happened (or failed before the ledger insert — the old P1 bug allowed exactly that). **A missing payment row does not disprove a manual Till transfer**, so it still needs a statement check before cancellation. Nightly housekeeping keeps flagging it.

---

## What we need from you (the whole ask)

1. **Case 1 answer:** around **Nov 28, 01:50 EAT**, did you actually send KES 1,400 to the Till from `254794400365` while testing as `twomanacconly`?
   - Check your **M-Pesa statement** for receipt **`UYYFFHIIK`**, and/or the **Till 1572931 statement** for Nov 28 (window 01:30–03:00 EAT, or scan the whole day), and/or **Paywave dashboard** transaction `FCID2811202601503125251`.
   - If paid → give me the **statement reference** and choose: refund it back (give the refund receipt after sending) or **retain as owner test funds** (it's your money in your own Till).
   - If not paid → say so; we close it as `failed` with the statement-check note.
2. **Case 2 confirmation:** the Dec 1, 19:23 EAT checkout on `marketadmin` was an abandoned test and **no KES 1,100 manual transfer** was made (scan Till statement Dec 1 evening → Dec 2). Confirm and I cancel the order + escrow.
3. **Execution approval:** once 1–2 are answered, say "run it" — I execute the matching script through the Supabase connector (dry-run first, show you the result, then commit), or you paste it into the SQL editor yourself.
4. **Still open from the audit (separate, do it anyway):** confirm the **Paywave API key was rotated** after the screenshot exposure.

## Resolution scripts (prepared, fail-closed, dry-run by default)

In `supabase/ops/20261204/`:

| Script | When to use | What it does |
|---|---|---|
| `01_evidence_readonly.sql` | anytime | Re-runs the full evidence pack; no writes |
| `02_case1400_verified_paid.sql` | Statement shows the KES 1,400 landed | Payment → `cancelled` (terminal, matches the cancelled order; the payments enum has no `refunded` state) with the disposition recorded in `raw_callback.statement_reconciliation` + audit + buyer notice. Requires statement ref; refund path also requires the refund receipt. **Never marks anything `completed`, never fabricates a settlement receipt.** |
| `03_case1400_no_transfer.sql` | Statement shows no such transfer | Payment → `failed` with the statement-check note appended to the preserved claim + audit + buyer notice ("no funds received; do not pay again; contact support with the full M-Pesa message if you disagree"). |
| `04_case1100_cancel_abandoned.sql` | Statement check confirms no transfer | Order + escrow → `cancelled` atomically, audit + notice. Listing untouched (already published, reservation already clear; the sync trigger is a no-op safety net). |

Safety properties (verified against the live schema):
- Every script `BEGIN … ROLLBACK` by default — dry-run; the operator changes the final line to `COMMIT` only after review.
- Every script re-asserts current state (`FOR UPDATE` row locks, exact IDs, statuses, amounts, claim content) and **aborts if anything changed** since this review.
- Compatible with all live triggers: `guard_mpesa_payment_completion` (we never mark completed), `guard_order_escrow_lock` / `guard_purchase_settlement_reservation` (we never enter escrow), `sync_listing_reservation` (clears holds on cancel), `guard_checkout_protocol_version` (untouched).
- **Zero wallet/balance movement, zero listing edits, zero settlement-receipt inserts, no v3 flags touched.** The buyer's original claim is preserved, never overwritten.
- Operator inputs are placeholders that hard-fail if not filled.

## After these two cases

The rest of the "money thing" is the paused-flow reopening, in this order, each gated on statement-backed reconciliation + the staging rehearsal from `docs/financial-v3-rollout-blockers.md` (PR branch):
1. withdrawals → 2. held-remainder/final release → 3. swap settlement → 4. v3 clearance/tournament flags.
Staging needs a reviewed schema-only production export first (Supabase branching is Pro-gated on this plan). That's the next cooking session once these two rows are closed.

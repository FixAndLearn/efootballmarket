# Reopening paused money flows — 2026-12-04

Owner authorization: **"REOPEN PAUSED FLOWS NOW THEN HANDLE 3"** (2026-12-04).
This records what was reopened, what stays paused, and how operators must handle
payouts. It supersedes the 2026-12-02 blanket pause for the flows listed below.

## What was reopened

### 1. Seller M-Pesa withdrawals (board priority 1)
- **Request** (`POST /api/withdrawals`): restored. Reserves the seller's available
  balance atomically through `request_seller_withdrawal` (idempotent, rate-limited,
  min/max enforced). No direct balance writes.
- **Admin review** (`PATCH /api/admin/withdrawals`):
  - **Reject & Restore** — only a *never-dispatched* `pending` request. Restores the
    reserve atomically via `review_seller_withdrawal`.
  - **Record Paid** — manual completion. The operator has already sent the M-Pesa
    transfer externally and records its real receipt. Atomic via the new
    `complete_seller_withdrawal_manual` RPC (status + reference move together;
    reference is normalized to uppercase, 4–64 chars). Only `pending` requests.
  - **Send Auto B2C** — only shown when Daraja B2C is configured. Production has no
    B2C credentials, so the desk runs in **Manual Payout Mode**: send funds via
    M-Pesa, then **Record Paid** with the receipt.
- **UI**: seller `WithdrawModal` + `EarningsWithdrawSection` + earnings page and the
  admin `AdminWithdrawalsTab` (Reject & Restore / Record Paid modals) restored.

### 2. Final escrow remainder release (board priority 2)
- `EscrowService.releaseRemainder` restored; admin order monitor
  `release_expired_escrow` shortcut reopened **for `recall_window` orders only**.
- The atomic `release_escrow_remainder` RPC + the `guard_escrow_release_proof`
  trigger require: purchase order, `recall_window → completed`, **recall deadline
  elapsed**, a positive held reserve, the RPC's internal-ledger marker, and **no
  open recall claim or dispute**. Admins can no longer release before the deadline
  or pay 100% early. The 80/20 recall hold is preserved.
- The housekeeping cron still **defers** due remainders for operator review (it does
  not auto-release); release is an explicit admin action after the window closes.

## What stays paused (and why)
- **Swaps** (credential delivery, top-up release, swap settlement, swap-confirm):
  there is still no atomic dual-listing settlement protocol. The DB swap gate
  (`guard_escrow_release_proof`) and the app branches remain fail-closed.
- **Order cancellation** (`cancel_abandoned_order`, buyer `cancel_unpaid`): an
  unclaimed Manual Till transfer may still have arrived; reconcile the statement
  first.
- **Receipt rejection** (`reject_manual_payment`): never mark an in-flight payment
  failed or ask a buyer to pay again while a claim is in flight.
- **Recall-claim seller payout** and **manual receipt approval**: unchanged.

## Database migration
`supabase/migrations/20261204120000_reopen_guarded_money_flows.sql` (applied to
production `fdnflvbknoopethbihns` on 2026-12-04, transactional):
- Replaces `guard_ambiguous_seller_payout` with precise rules: INSERT only via the
  atomic request RPC (ledger marker); provider identifiers immutable; terminal
  states final; `pending→processing/rejected/completed` admitted;
  `processing→pending/rejected` blocked (a timeout is not proof no transfer occurred).
- Adds `complete_seller_withdrawal_manual` (service-role only, atomic, audited).
- Replaces the blanket "final seller payout is paused" branch of
  `guard_escrow_release_proof` with the precise deadline-gated atomic release rule.
  Swap gate, refund-reserve guard and current-delivery guard are unchanged.

Rehearsal: `supabase/ops/20261204/verify-reopen-dry-run.mjs` (PGlite, **31/31 PASS**)
exercises the real atomic RPCs against the new guards. The unit suite
(`npm test`, **136/136 PASS**) covers the routes, migration guards and site copy.

## Operator payout procedure (Manual Payout Mode)
1. Seller requests a withdrawal from **Payouts & Earnings**; the reserve is held.
2. Admin opens **Admin → Withdrawals**, reviews the pending request.
3. Admin sends the KES amount to the seller's M-Pesa number externally.
4. Admin clicks **Record Paid** and enters the real M-Pesa transaction reference.
   The payout completes atomically with that reference and an audit entry.
5. If the request should not be paid, **Reject & Restore** returns the reserve.
6. Never re-send a payout or restore a reserve for an in-flight (`processing`)
   request based on a timeout — reconcile the Safaricom statement first.

## Listing checkout clearance (follow-up, 2026-12-04)

The marketplace was still showing **"Prior Checkout Under Reconciliation"** on
published listings whose only history was long-cancelled, zero-money checkouts.
Both the listing/checkout pages and the atomic RPCs
(`create_protected_purchase_order_v2`, `reserve_protected_purchase_checkout_v2`)
refused ANY listing with even one prior order — a blunt pause-era rule.

`supabase/migrations/20261204150000_reopen_resolved_listing_checkout.sql`
(applied to production `fdnflvbknoopethbihns`) replaces that with a precise
shared predicate `listing_history_blocks_checkout(listing, exclude_order)`. A
prior order blocks re-checkout ONLY if it is still live or could carry money:
- a non-cancelled order, any swap involvement, or a non-purchase order;
- an escrow that holds money or shows any release/delivery/confirmation;
- a payment that is non-terminal (pending/processing/completed), carries a real
  M-Pesa receipt or a marketplace settlement receipt, or carries a buyer-claimed
  receipt that has **not** been reconciled as `no_transfer_found`.

A cancelled purchase with a cancelled/zero escrow and failed/cancelled payments
(or a claimed receipt the Escrow Desk reconciled as no transfer) is buyable
again. The display RPC `listing_checkout_allowed_v2` shares the predicate so the
UI and the atomic RPC agree. Verified against production: all 12 affected
published listings (including reconciled cases A `c4991de1` and B `ea667c18`)
return allowed; a live order still blocks. The reservation lock, published gate,
swap pause, provider-confirmed settlement and the opt-in v3 attested clearance
are unchanged. Residual risk (a late Manual Till transfer for an old cancelled
order) is contained: settlement matches the specific order/payment, so it cannot
hijack a new order and lands in the callback inbox for reconciliation.

## Checkout-form pause blocks (follow-up, 2026-12-04)

After the listing banner was cleared, the checkout form itself still locked
buyers out: any failed attempt (even a definitive no-payment failure) permanently
disabled the pay button ("Original Checkout: Reconcile Before Paying"), showed the
amber "earlier checkout may still settle" warning, and the service refused STK on
ANY reused pending order. A buyer whose first STK attempt failed could never retry.

The fix makes retry evidence-based while keeping every money-safety block:
- `src/lib/mpesa/checkoutErrors.ts` adds `PaymentRetryableError` (definitive
  no-payment failure, safe to retry) and `PaymentReconciliationError` (a prior or
  active attempt may settle, reconcile first). A pre-provider provider fault keeps
  its original message for the operator-facing stkpush route but is tagged
  retry-safe so the buyer-facing route returns a generic, credential-free response.
- `paymentService.initiateOrderPayment` classifies every guard with those errors
  and now admits a resumed **atomic v2** order whose complete history is clean
  (zero attempts, or only proven pre-provider failures). Legacy (pre-v2) orders
  stay blocked because the old checkout could show Till details without a row.
  Active STK, Manual Till intents, receipted/ambiguous attempts, multi-attempt and
  unreadable-history blocks are unchanged.
- `api/payments/direct-checkout` returns a machine-readable `retrySafe` flag on
  every outcome (and on its catch-all), so the form can tell a definitive
  no-payment failure from an ambiguous one. Manual Till reuse is likewise admitted
  only for a v2 order with zero attempts.
- `DirectCheckoutForm` no longer locks on order existence; it locks only on genuine
  uncertainty (`checkoutAttemptUncertain`), clears the lock on a `retrySafe`
  response, and keeps it on a lost/ambiguous response. The pay page computes
  `hasUnresolvedAttempt` from the complete history to seed the initial state.
- The Order Room offers a "Complete Payment" link back to checkout for a purchase
  that does not need reconciliation; `allowStkPayment={false}` is unchanged there.
- Stale pause copy was corrected (reviews/browse/profile/escrow-guarantee payouts,
  escrow STEP 04 and scheduled-release wording) to match the reopened guarded flows.

Tests: `checkout-retry-safety.test.ts` (taxonomy + route classification), plus v2
reuse cases in `payment-initiation-safety` and `manual-checkout-safety`; the
site-copy assertions were updated. Suite 148/148, typecheck/lint/build clean.

### Listing-page resume for the viewer's own checkout (follow-up)

The listing page still rendered the viewer's OWN `payment_pending` reservation as
the hostile "Prior Checkout Under Reconciliation" banner with no resume path, so a
buyer whose checkout created an order but did not finish paying was locked out of
the very squad they were trying to buy. The listing page now detects the viewer's
own pending purchase order and shows a green "Your Checkout Is In Progress" card
with **Continue to Checkout** (`/pay/[id]`) and **Open My Order Room**; the sticky
bar shows **Resume Checkout**. Other viewers and genuinely foreign/ambiguous
history still see the block. The checkout server re-verifies safety on every
attempt, so this only routes the owner back to the protected flow.

## Accepted risk
The Vercel `PAYWAVE_API_KEY` cannot be rotated by the owner and remains at its
2026-11-27 value (owner decision 2026-12-04). Incoming Paywave settlement continues
to use it; webhook signature verification (`PAYWAVE_WEBHOOK_SECRET`) remains the
mitigation. Do not block work on rotation.

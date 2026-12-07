# Swap settlement — phased reopening plan (design only, 2026-12-07)

**Owner direction (2026-12-07):** "everything paused must reopen" (incl. swap rails).
**Status:** swap **cannot** be opened safely today. The settlement protocol does
not exist in code or in the database — `/api/escrow/swap-confirm` is a 409 stub,
the STK/payment service blocks swaps, and the release path has no swap-specific
cash-top-up branch. There is also no escrow schema for *dual-listing* custody
(one listing from each party locked simultaneously) or for *cash top-up*
legs inside one atomic release. This document phases the work; **no swap code is
enabled by this change.**

## Why a flip is not possible

1. **Dual custody.** A swap locks *two* listings and *two* escrows (or one escrow
   with two commitments plus an optional cash difference). Current escrow is
   single-listing, single-side: `reserve_protected_purchase_checkout_v2/v3`
   reserves exactly one listing for one buyer.
2. **Cash top-up asymmetry.** Either party may owe the other a difference
   (e.g. buyer tops up for a stronger squad). The payment, settlement and
   recall-window machinery assumed one direction of funds.
3. **Recall window and dual recalls.** If the buyer's acquired account is later
   recovered, the claim machinery moves held funds for the single trade. A swap
   needs coordinated claims against *both* vaults and the cash difference —
   including disputes opened against the other side.
4. **Swap chrome removal (2026-12-07)** removed customer-facing advertising; the
   fail-closed server guards remain. Re-adding chrome before the protocol
   exists would only produce stranded orders.

## Phased plan

### Phase 0 — invariants (done)
- Swap STK/checkout blocked; swap confirmation stubbed 409 with a truthful
  message; escrow release guard blocks swap orders; audit trail in place.
- Swap chrome removed from customer pages; support copy updated.

### Phase 1 — data model (no money moves)
- `swap_settlements` table: `swap_order_id`, both order ids, both listing ids,
  cash amount + direction (buyer→seller | seller→buyer), escrow split ids,
  state machine `prepared → funded → both_delivered → settled | refunded |
  disputed`.
- RPCs: `prepare_atomic_swap_v1`, `lock_swap_vaults_v1`, `settle_swap_v1`,
  `refund_swap_v1` — mirroring the v2 purchase RPCs (row locks, state guards,
  service-role only, internal-transaction audit).
- Migration applied to **staging first**, verified, then production via the
  Supabase migration runner with rollback-on-failure.

### Phase 2 — rehearsal (gate #2)
- Staging clone (schema-only) of production → apply Phase 1 migrations.
- Scripted rehearsal with two seeded sellers and two test buyers:
  1. Swap with zero cash difference.
  2. Swap with cash top-up each direction.
  3. Seller no-deliver → full refund path (each side's funds).
  4. Buyer confirm early (before both deliver) → blocked.
  5. Recall claim opened on buyer-side vault after settlement → freeze both.
  6. Dispute on one side → whole settlement freezes.
- Acceptance: every script step's ledger rows match expected amounts; no
  unlogged balance moves; audit rows written.

### Phase 3 — controlled production enablement
- Feature flag `SWAP_SETTLEMENT_ENABLED` (default off) read by checkout,
  swap-confirm, escrow release and recall/dispute guards.
- Enable for **internal test accounts only** (allowlist), one swap at a time,
  operator monitoring.
- After 2 weeks with zero anomalies and owner sign-off: enable for all users.

### Phase 4 — reconciliation tooling
- Weekly funnel review extension: swap settlements vs disputes vs recalls.
- Ops runbook for stuck swaps (never auto-settle; operator reconciliation with
  statement-backed evidence — never on app status alone).

## Explicitly not done / not authorized yet
- No swap enablement flag set; no UI re-exposure; no DB changes applied.
- Swap recall payout stays with finance reconciliation (same pause as recall
  claims); a DB write guard already refuses that transition.

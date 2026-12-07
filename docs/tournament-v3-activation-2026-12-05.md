# Tournament M-Pesa v3 activation — 2026-12-05

## What changed

Paid tournament entry via M-Pesa prompt (the guarded **v3** once-only protocol) was
gated OFF: the database drafts were unapplied and both feature flags were unset.
The order checkout STK was already fixed and live-verified (PR #8), but the
tournament register page still showed *"New M-Pesa prompts are paused"* and a
wallet-only fallback. This activation opens the tournament prompt path safely.

No application code changed — the v3 route and register UI were already deployed
(gated off). Activation is **database + feature flags + a fresh production build**.

## Database (production `fdnflvbknoopethbihns`)

Applied, in order, exactly as reviewed in `supabase/drafts/`:

1. `20261202212100_prepare_atomic_tournament_prompt.sql`
   - `tournament_payment_phone_key(text)` — Kenyan phone normalization for duplicate checks.
   - `guard_tournament_wallet_after_mpesa_attempt()` — wallet guard now also matches on
     phone; trigger rebuilt to include `phone_number` in its update columns.
   - `guard_tournament_terms_with_unresolved_mpesa()` — blocks closing / re-pricing /
     re-sizing a tournament while an unresolved M-Pesa attempt can still settle.
2. `20261202212101_guarded_tournament_prompt_v3.sql`
   - `tournament_mpesa_intents_v3` table (RLS on; service-role SELECT only).
   - `pause_new_tournament_mpesa_requests()` — replaced to allow **only** the protected
     reservation (service role + `app.prepare_tournament_mpesa_v3` + pending + UUID
     checkout id + no merchant id). Shared payment inserts stay paused.
   - `guard_tournament_seat_insert_v3()` + trigger — every participant insert locks the
     parent, enforces capacity/count/snapshot consistency and method/status rules.
   - `guard_v3_tournament_reservation()` + triggers on `tournament_payments` and
     `tournament_participants` — identity/amount immutability, provider references
     attachable **once**, status changes only via provider settlement.
   - `prepare_tournament_mpesa_intent_v3(...)` — final version: reserves payment +
     participant + intent row + seat count in one transaction under the protected flag.

The draft-101 `prepare` supersedes draft-100's; production carries the draft-101 version
(intent row + protected flag). Verified post-apply: 5 functions, 4 triggers, intents
table present; `prepare` contains the intent insert + flag; pause allows the reservation.

### Pre-apply safety checks (all clean)

- All 3 tournaments: `registered_count` = actual participant count; snapshots are arrays
  with zero mismatched entries. The new seat guard therefore breaks no existing
  wallet/free registration (the wallet RPC inserts the participant **before** incrementing
  `registered_count`, so the guard's count check passes).
- The 2 legacy tournament payments are both `completed` with matching paid seats and
  matching runtime-state rows ⇒ the "earlier payments without seats" blocker does not trip.
- Target tournament `10e9f9a7-32f0-4961-bb15-32826b7d7ad4` ("1v1 Friendly Match", KES 20,
  `registration_open`, 0/2): snapshot participants `[]`, count 0 — clean.
- `settle_mpesa_tournament_payment` exists in production, accepts `paywave` evidence, sets
  `app.mpesa_settlement`, and updates the participant — the settlement loop is intact.

## Feature flags (Vercel `prj_KuMqegz0ZxBtV5xu5kVTIGmjp9Ga`, production)

- `TOURNAMENT_MPESA_V3_ENABLED=true` (server; created `esMQWBAHZbkCYJGG`).
- `NEXT_PUBLIC_TOURNAMENT_MPESA_V3_ENABLED=true` (client/build-time; created `0KTKvYuWvu0M13jw`).
- `MPESA_CALLBACK_INBOX_ENABLED=true` — already present.

`NEXT_PUBLIC_*` is inlined at build time, so a **fresh production build** is required for
the register page to show the M-Pesa option. Merging to `main` triggers that build.

## Route gates (all pass for Paywave)

`POST /api/tournaments/stkpush` requires: both server flags true; provider `paywave` or
`unifiedpay` (Daraja excluded); webhook secret; service role; `isIncomingProviderConfigured()`;
`supportsIncomingStatusChecks()`; `unlinked_callback_inbox_ready() === true`. Paywave
(`PAYWAVE_API_KEY` + `PAYWAVE_EMAIL`) satisfies all of these; the provider leg is already
live-verified via order checkout.

Flow: `prepare_tournament_mpesa_intent_v3` (one atomic reservation) → **one**
`initiateStkPush(orderNumber = intent UUID)` → `attachTournamentPaymentRequestIds` once.
An ambiguous provider response returns 202 `needsReconciliation` and is **never** retried.
Settlement is provider-verified only, through `settle_mpesa_tournament_payment`.

## Verification

- `tests/tournament-v3-activation.test.ts` (PGlite) applies the pause migration + both
  drafts and exercises reservation, immutability, single-attach and real settlement SQL.
- Full unit suite: **160/160 pass**.

## Rollback

- Flags: set both tournament flags back to `false` (or delete) and redeploy → UI returns to
  the pause banner; the route returns 409 `TOURNAMENT_STK_PAUSED`.
- DB: the guards are additive and fail closed; reverting them is a separate reviewed
  migration. No money moves without provider-verified settlement, so disabling the flags
  alone safely stops new prompts.

## Still pending

- ~~Owner to complete a real KES 20 entry to confirm end-to-end prompt → pay → registered.~~ **Done 2026-12-05:** payment `9d90279d-d7e0-48eb-8516-d5d35adc697c` settled — `status completed`, M-Pesa receipt `UL59J4IEON`, checkout `FCID0512202612414046741`, seat marked `paid`. The v3 paid-entry loop (prepare → prompt → provider-verified settle) is end-to-end verified.
- Staging clone (`dxaodfhpejskidjhqmhf`) still lacks the 20261204+ migrations; rehearse there
  before any future schema change.
- Item 3 (controlled auth tests, admin MFA, Kenyan counsel review) remains operator-side.

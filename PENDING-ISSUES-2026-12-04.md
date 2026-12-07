# eFootballMarket — full project review & pending issues

**Date:** 2026-12-04 · **Reviewed branch:** `arena/f26eb35b-efootballmarket` (= `main` @ `35723c2`, 2026-11-25)
**Method:** read-only. Repo inspection, `npm run typecheck` / `lint` / `audit`, live Supabase catalog + operational queries (production `fdnflvbknoopethbihns`, staging `dxaodfhpejskidjhqmhf`), Vercel deployment metadata, GitHub PR/CI state, live page fetch. **No writes to production, no payments, no code changes.**

---

## Status update — 2026-12-04 (end of day)

- **Money-flow reopening shipped (PR #2, merged `fccb0cd`).** Seller withdrawals
  and the final escrow remainder release are reopened behind precise DB guards
  backed by the atomic RPCs; swaps, order cancellation, receipt rejection and
  recall-claim payout stay paused. Production deployment
  `dpl_Gkum8JjTcesHLYr4wf75ERcPtxu3` READY/PROMOTED; migration
  `20261204120000_reopen_guarded_money_flows.sql` applied to production. Live
  exposure zero (0 pending/processing withdrawals, 0 recall-window escrows, 0 held,
  0 open claims). See `docs/reopen-money-flows-2026-12-04.md`.
- **Build robustness:** fonts are now self-hosted (`@fontsource-variable`), removing
  the build-time Google Fonts fetch that had started failing the Vercel build; a
  mobile footer clearance fix keeps footer links tappable above the bottom nav.
- **Item 3 (operator acceptance) prepared, not executed.** Controlled auth tests,
  admin MFA enrollment + AAL2 gate, and Kenyan counsel legal review require
  authorized humans and remain open P0/P1. Current technical state and an ordered
  operator procedure are in `docs/operator-checklist-item3-2026-12-04.md`. Captcha
  is still disabled and no admin AAL2 gate exists in code yet.
- **Listing checkout clearance shipped (PR #3, merged `fa0dd11`).** Published
  listings whose only history is fully resolved cancelled zero-money checkouts are
  buyable again via the shared predicate `listing_history_blocks_checkout` /
  `listing_checkout_allowed_v2` (migration `20261204150000`, applied to production).
  Production `dpl_7smMt2veyqRbzP6Bsz5SEicHP7qn` READY/PROMOTED; listing + checkout
  pages live-verified. See `docs/reopen-money-flows-2026-12-04.md`.
- **Checkout-form pause blocks removed (this branch).** The form no longer locks
  permanently after a failed attempt; retry is evidence-based (`retrySafe`), the
  service admits resumed atomic v2 orders with clean history, and the Order Room
  offers a "Complete Payment" path. Active/receipted/ambiguous/manual-intent and
  legacy-order blocks are preserved. Stale pause copy corrected. Suite 148/148,
  typecheck/lint/build clean. See `docs/reopen-money-flows-2026-12-04.md`.
- **Listing-page resume for the viewer's own checkout (PR #5, merged `f684e80`).**
  The listing page no longer shows the buyer their own pending reservation as
  "Prior Checkout Under Reconciliation"; it offers Continue to Checkout / Open My
  Order Room (and Resume Checkout in the sticky bar). Production
  `dpl_Mh2NfXBLTJpBxc2CRmfhcEJNLwc1` READY/PROMOTED. Other viewers still see the block.
- **STK prompt-delivery fix (this branch).** "Prompt never arrives" was traced
  end-to-end: every backend gate (reservation, escrow, idempotency, fee policy,
  intent guard, credentials) is satisfied for the operator's two clean v2 orders,
  yet no intent ever persisted. Two concrete defects were fixed: (1) the insert
  guard `guard_new_payment_order_status` refused a second intent whenever ANY
  payments row existed, while the app and the settlement guard already treat a
  proven pre-provider failure as ignorable — so one pre-provider fault permanently
  deadlocked every retry. Migration `20261205080000` aligns the insert guard with
  the settlement guard's exact predicate (applied to production); a live/processing
  attempt, provider ID, receipt or buyer claim still blocks. (2) The STK leg failed
  silently: the direct-checkout ambiguous catch and the service provider catch now
  log a sanitized, actionable reason (order id + whether the request left +
  provider reason), the stkpush route returns the same `retrySafe`/`code` taxonomy
  as direct-checkout, and `MpesaPaymentModal` reads `retrySafe` so a no-payment
  fault re-enables the prompt instead of the blanket "do not pay twice" warning.
  Suite 156/156, typecheck/lint/build clean. Note: the Paywave integration had never
  been live-tested (`PAYWAVE_DEPLOY_STEPS.md`); the new logs capture the exact
  Paywave response on the next attempt so a provider-side rejection is diagnosable.
- **ROOT CAUSE of "prompt never arrives" found and fixed (this branch).** With the
  retry-safe errors now surfaced, the checkout showed "Order not found. Please
  refresh and try again." for an order that demonstrably exists. The service's
  order re-fetch used the PostgREST embed `listing:listings(title)`, but `orders`
  has **two** foreign keys to `listings` (`listing_id` and `swap_buyer_listing_id`),
  so the unhinted embed is ambiguous and PostgREST returns PGRST201 — the re-fetch
  errored, the service threw `ORDER_NOT_FOUND`, and no intent was ever created.
  This silently broke every STK initiation (and the settlement read) once the swap
  FK existed. Fixed by hinting the FK (`listing:listings!listing_id(...)`) on every
  orders→listings embed across the payment, escrow, status, admin and dashboard
  paths, matching the existing `profiles!buyer_id` convention. Single-FK tables
  (`listing_offers`, `availability_pings`, `listing_image_fingerprints`) are
  unchanged. New `order-listing-embed` regression test locks the hint in. Suite
  160/160, typecheck/lint/build clean.

---

## 1. What the project is

Kenyan eFootball account marketplace at **www.efootballmarket.co.ke** — Next.js App Router + Supabase (auth/Postgres/storage) + Vercel, with M-Pesa escrow checkout (Till `1572931`), seller B2C withdrawals, and Resend email.

Built and live (verified in code and DB): listings with offers/swaps, escrow with 24h inspection + **7-day recall window and partial release**, seller tiers with permanent recall flags, listing fingerprinting + image-reuse/screenshot verification, tournaments with paid seats, scammer registry, news/editorial guides, wanted requests, private support cases, invite/referral attribution, WhatsApp Channel post queue (manual), notifications center, and a full admin console. Incoming collections were switched to **Paywave** (`INCOMING_PAYMENT_PROVIDER=paywave`); UnifiedPay/Daraja code remains for history/rollback; withdrawals stay on M-Pesa B2C.

**Verified current state**

| Thing | State |
|---|---|
| Vercel production | `dpl_HYUup3jjZWaazc9CPdRyABAyB96v` READY/PROMOTED, built from **`aa720a3` (2026-12-02) on `arena/8bf10c84-efootballmarket`** — the draft-PR branch, **not `main`** |
| Latest PR preview | `d3c7fae` (2026-12-03), CI green (tests, typecheck, lint, Playwright; live-URL audit skipped) |
| GitHub | **PR #1 “Deploy trust, referrals, editorial and financial safeguards” — OPEN, DRAFT, MERGEABLE**, 100 files vs main (417-file cumulative diff incl. assets), merge-base = main HEAD |
| Supabase production | ACTIVE_HEALTHY, Postgres 17.11, 41 migrations recorded, latest `20261202212019_unlinked_callback_inbox` |
| Supabase staging | Created 2026-12-03, **only 1 migration** (`staging_unlinked_callback_inbox`) — not a production-schema copy |
| Local `main` health | typecheck ✅ lint ✅ — but `npm audit --omit=dev`: **1 critical + 2 high** (Next 14.2.x incl. image-optimizer RCE advisories, nested PostCSS, Zod). Fixed only on the PR branch (Next 15.5.29, Zod 4.6.7, PostCSS override → audit clean) |
| Live data | 28 published / 3 draft / 12 archived / 5 sold listings · 5 completed orders · 51 cancelled · 5 completed payments / 9 failed · 4 completed withdrawals / 1 rejected · 2 tournament payments · 1 approved Trust Check · **0** open disputes, recall claims, support cases, reports · callback inbox empty · all wallet balances 0.00 |
| Auth config | site URL + redirect allowlist correct (www + apex + Vercel previews), Google enabled, Resend SMTP, 8-digit OTP, refresh-token rotation on. Captcha **disabled** |

---

## 2. THE structural issue: production code is not on `main` — ✅ RESOLVED 2026-12-04

> **PR #1 merged** 2026-12-04 20:04 UTC with owner authorization (merge commit `588a707`). Vercel auto-deployed `main` to production: `dpl_C649qXKVEt1jyb2LpPFrEGNbhMw8` **READY/PROMOTED**, aliases www.efootballmarket.co.ke + apex attached, homepage smoke-checked (28 live squads SSR, catalog and trust badges intact). `main` and production are aligned; the paused money flows and v3 gates are unchanged by the merge. Original finding kept below for the record.

Everything since Nov 25 — Paywave, auth/cookie fixes, Next 15 security upgrade, the 134-test suite + CI, admin console v2, support cases, callback inbox, reconciliation safeguards — exists **only on the draft PR #1 branch**. `main` (this checkout) is 417 files behind, and the production DB carries ~25 migrations that `main`'s `supabase/migrations/` doesn't contain.

Consequences:
- **Deploying `main` today would massively regress production** (old payment code against a newer schema, vulnerable deps, removed features).
- Any new work branched from `main` (like this branch) starts from stale code and will conflict with what's live.
- PR #1 stays draft because the financial rehearsal gates (§4) are incomplete — that's deliberate, but the repo/production split is a standing risk while it lasts.

**Action:** either complete the PR gates and merge, or make an explicit, documented risk decision to merge with the money flows still paused (they are hard-paused in code, see §3). Do not deploy `main` as-is. Do not blindly replay `supabase/migrations/` anywhere.

---

## 3. P0 — money flows paused in production (deliberate, needs reconciliation to reopen)

Verified in the deployed source:

1. **New seller withdrawals paused** — `POST /api/withdrawals` returns “New withdrawal requests are paused while M-Pesa payout reconciliation is reviewed.” No sellers currently hold a balance (all 0.00), so nobody is stranded *today*, but this blocks the seller payout story until reopened.
2. **Swap confirmation + swap top-up release paused** — pending atomic dual-vault + cash top-up settlement design (`/api/escrow/swap-confirm`, `escrowService`).
3. **Held-remainder (final escrow) release paused** — “Held remainder release is paused pending Escrow Desk reconciliation.” Partial-release holdbacks cannot be paid out yet.
4. **Listing-clearance v3 + tournament M-Pesa v3** — listing checkout is **reopened and live-verified** (PR #4/#8; owner confirmed a real order STK paid on 2026-12-05). Tournament M-Pesa v3 is **activated 2026-12-05**: drafts `20261202212100` + `20261202212101` applied to production and verified (intents table, prepare/seat/reservation/terms guards, protected-reservation pause bypass); `TOURNAMENT_MPESA_V3_ENABLED` + `NEXT_PUBLIC_TOURNAMENT_MPESA_V3_ENABLED` set to `true` (production); `MPESA_CALLBACK_INBOX_ENABLED` already `true`. Paywave passes every route gate and the settlement RPC (`settle_mpesa_tournament_payment`) accepts Paywave evidence. See `docs/tournament-v3-activation-2026-12-05.md`. **Confirmed end-to-end 2026-12-05:** the owner's real KES 20 entry settled — payment `9d90279d-d7e0-48eb-8516-d5d35adc697c`, M-Pesa receipt `UL59J4IEON`, seat marked `paid`. The unrelated listing-clearance draft `20261202212102` **was applied 2026-12-07** (migration `atomic_listing_clearance_v3`, Supabase connector, rollback-on-failure): 13 objects verified live (2 tables `listing_checkout_clearances_v3` / `listing_checkout_authorizations_v3`, 8 functions, 3 triggers). `LISTING_CLEARANCE_V3_ENABLED` remains unset in production, so the deployed checkout stays on the v2 path and the v3 guards no-op (0 rows in `listing_checkout_authorizations_v3` / `listing_checkout_clearances_v3`). The v3 protocol activates only when the owner sets `LISTING_CLEARANCE_V3_ENABLED=true`.
   **Activated 2026-12-07 (explicit owner direction, Production only):** `LISTING_CLEARANCE_V3_ENABLED=true` created in Vercel (id `jXSatp2Vx7icpshW`, production scope only; preview untouched), taking effect with the next production deployment. Verify a supervised checkout after that deploy before broad reliance.

### Two concrete in-flight items — ✅ RESOLVED 2026-12-04 (owner confirmed both were unreal tests; scripts applied, verified, audited — see `docs/money-reconciliation-2026-12-04.md`)

| Item | Detail | What to do |
|---|---|---|
| Stale pending payment | `751ec525-8f03-4820-8899-04e3e005ddbd` — **KES 1,400**, M-Pesa, created **2026-11-27 22:50 UTC**, no result code; its order `613f9deb…` is already **cancelled** (protocol v1) | Check Paywave/M-Pesa provider records + Till statement for that checkout/phone. If the buyer actually paid → arrange refund/settlement with verified receipt; then close the payment row. Never mark settled from app status alone. |
| Stale checkout | Order `EFM-MX4WP1U1-299` (`00fb9005…`) — **KES 1,100**, `payment_pending` since **2026-12-01 16:23 UTC**, escrow row `pending`, **no payment row exists** | Confirm with provider that no charge/manual Till transfer happened, then cancel and free the listing. The nightly housekeeping cron deliberately **defers** these to an operator instead of auto-cancelling — it will keep flagging until handled. |

---

## 4. P0 — security items still open

1. **Paywave API key exposure** — owner confirmed rotation at Paywave on 2026-12-04. ⚠️ **NEW REQUIRED ACTION:** Vercel's `PAYWAVE_API_KEY` env var still holds the pre-rotation value (last updated 2026-11-27, verified via Vercel API). If the old key was invalidated, **new Paywave collections will fail authentication**. Update `PAYWAVE_API_KEY` (Production + Preview) in the Vercel dashboard with the rotated key — never paste it into chat — then redeploy (Redeploy latest production deployment, or any new push to `main`). Verify with a small controlled collection afterwards.
   **Owner confirmation 2026-12-07:** “the paywave is okay” — rotated key confirmed in use; no action pending.
2. **Legacy encryption-key fallback** — `src/lib/encryption/crypto.ts` still contains a hard-coded historical key as a decryption fallback (both branches). Required: inventory which credential rows depend on it → re-encrypt under the managed key → verify backups → remove fallback → rotate. Removing it blind can make handover credentials unrecoverable.
3. **Vulnerable dependencies on `main`** — 1 critical + 2 high (`next` 14.2.x image-optimizer RCE advisories + nested PostCSS, `zod` < 4.6.6). The PR branch already carries the clean upgrade (Next 15.5.29 / Zod 4.6.7 / PostCSS 8.5.34 override, audit = 0). Merging PR #1 resolves this; until then `main` is not a safe deploy base. Also consider narrowing `next.config.mjs` image remote pattern from `**.supabase.co` to the project's own host.
4. **Admin hardening** — **Admin MFA (TOTP) shipped 2026-12-07:** `/mfa` provides self-service TOTP enrollment/challenge (outside the admin layout, so the AAL2 blocker never loops) (client-side, unaffected by the API gate), and `requireAdminContext` now enforces `aal2` for every admin API call (`ADMIN_MFA_REQUIRED`). Sidebar links to Security (MFA). Captcha is still disabled; password-only admin sessions are rejected going forward — the owner enrolls at `/admin/security` on first visit. SMS/email OTP as MFA and recovery codes are not implemented yet.

---

## 5. P1 — infrastructure & verification debt

1. **Migration-ledger mismatch (unresolved)** — `MIGRATION_HISTORY_RECONCILIATION.md` (PR branch): live ledger versions/names don't match several local files (`20261110_*`, date-only `20261117_*` aliases); some live objects exist without ledger rows. Plan of record: schema-only export → classify every local file (applied/partial/superseded/not-applied) → rebuild on a known baseline → only then use supported repair/baseline tooling. **Never insert guessed ledger rows or replay the directory.**
2. **Staging is not a production clone** — staging has only the callback-inbox migration. Needed before the v3 gates can pass: reviewed **schema-only** export of production (no customer/financial rows), restore into staging while planning around the two inbox objects already there, compare objects/constraints/policies/grants/triggers. Note: Supabase branching was rejected with `402 entitlement_required` (Pro plan) — either upgrade or continue with the manual staging project. Never test financial writes on production.
3. **Google OAuth session persistence — fixed in code, not confirmed by the reporting user** — cookie host-scope (`.efootballmarket.co.ke`), www canonicalization, header/profile hydration fixes are deployed (live `/login` matches PR source). The acceptance bar from `WEBSITE_QA_READONLY.md` still stands: the same Android Chrome user must see an authenticated header and `/profile` loading after a fresh login. **Get that confirmation.**
4. **Operator acceptance checklists never executed** (all on the PR branch, all explicitly "not yet performed"):
   - `docs/page10-release-and-operator-checklist.md` — controlled Google/email signup + consent marker, OTP wrong/expired/resent flows, password recovery, logout under auth outage, SPF/DKIM/DMARC validation, support-case end-to-end with two accounts, staff queue ownership/SLA, **Kenyan counsel review of 18+ self-attestation, KDPA/privacy, consumer/payment and account-transfer wording** (P0).
   - `docs/notifications-center-release-and-operator-checklist.md` — two-account ownership/privacy tests, toast/bell/inbox single-delivery, native push generic-content check; production delivery remains unverified until recorded.
   - `docs/trust-safety-editorial-release-checklist.md` — incident lookup/moderation, Trust Check request→approve→revoke transitions, exact admin finance totals vs ledger, controlled payment/refund/recall acceptance.
5. **Auth-dashboard item from `CORRECTION-LIST.md` ("5 clicks")** — current live auth config looks complete (site URL, allowlist, Google, SMTP, OTP templates). Likely done; confirm against whatever the five clicks were, then close the line item.

---

## 6. P2 — product, content & hygiene

1. **Stale docs on `main`** — **Closed 2026-12-07**: README now states `20261114184511/12` are applied in production (ledger verified), and `CORRECTION-LIST.md` item 5 is marked done: regression coverage for the four SEO-404 failure modes ships as `tests/e2e/seo-404.spec.ts` + new static guards in `tests/security.test.ts` (161 unit tests + Playwright).
2. **KYC “Coming Soon”** — `/seller/verification` on `main` is a coming-soon page; the PR ships manual **Trust Check** verification instead. Full KYC remains a deliberate product/legal decision, not a bug.
3. **Remaining competitor gaps** (from `COMPETITOR-RESEARCH.md`, re-checked against code): pre-sale negotiation chat is still absent (offers/swaps exist; chat is order-scoped — if built, reuse `chatFilter`). Price transparency is partially addressed by the PR's `/api/listings/comps` + honest stats-based estimate labeling; a public “what squads cost in Kenya” page is still open. **`.com` name collision** — trademark check (KIPI) and harder Kenya/M-Pesa/KES SEO positioning remain business actions.
4. **Email-derived handle** — live storefront `/u/edisonkai365gmailcom` predates the OAuth handle fix; the owner should change it (new accounts get neutral `trader_<id>` handles).
5. **Repo weight** — `main` carries a 16 MB `public/videos/konami-id-escrow-guide.mp4`; the PR replaces it with an animated WebP + CI media guard. Merge fixes the working tree (git history keeps the blob; a history rewrite is optional and disruptive — not recommended casually).
6. **`BUG F`** — no surviving description anywhere; per the correction list, drop it unless you remember what it was.
7. **Payment funnel health** — 51 cancelled orders vs 5 completed; 9 failed payments vs 5 completed. The Paywave switch addresses part of this, but watch the success rate after the paused flows reopen; consider a weekly funnel review.
8. **WhatsApp inbound webhook** — `/api/whatsapp/webhook` exists but no inbound provider is wired (documented as optional in `.env.example`); outbound notices go via Resend. Decide whether to wire it or leave as-is.

---

## 7. Verified done — do not re-open

- Soft-404 defect, robots duplication, archived-listing indexing (AUDIT-2026-11-17) — fixed and live-verified.
- RLS/grant holes on reviews/profiles; PII read lockdown; service-only table lockdown — applied in production.
- `/tournaments` SSR + sitemap on-demand revalidation — done.
- Competitor-research §1–§4, §6 (recall window + partial release, fingerprinting, screenshot/image-reuse verification, seller tiers, checkout reservation) — implemented and in production via the PR branch.
- Shared runtime state + secure money RPC migrations — **applied** (README on main is wrong).
- Resend key rotation — closed, not needed (Nov 17).
- WhatsApp queue tables — applied; UI shipped on PR branch.
- The 9 `XXX` markers, `{userId}/` upload prefix, bare `catch {}` sweep — reviewed Nov 17, not bugs.
- Supabase project status flag (`MIGRATIONS_FAILED` noted Dec 1) — project now reports ACTIVE_HEALTHY; the *ledger mismatch* is the part that remains (≠ the status flag).

---

## 8. Suggested order of attack

1. **Reconcile the two in-flight money items** (§3) with provider records — small, concrete, unblocks the cron noise.
2. **Rotate the Paywave key** if not already done (§4.1).
3. **Decide PR #1's fate** (§2): complete the staging rehearsal + provider sandbox gates, or explicitly accept merging with money flows paused. Merge → main becomes deployable again, deps become clean, docs get refreshed.
4. **Schema-only export → staging clone → rehearsal** (§5.1–5.2) — this is the key that unlocks v3, withdrawals, swap settlement and final release, in that monitored order.
5. **Get the Android Chrome auth confirmation** + run the operator checklists (§5.3–5.4), including the legal review.
6. Then the P2 product items (pre-sale chat, price transparency page, KYC decision, trademark check).

---

## Status update — 2026-12-06

- **Four abandoned own-account checkouts — RESOLVED 2026-12-06.** Owner confirmed the Till \`1572931\` statement showed no transfers for any of the four amounts; the reconciliation was executed (dry-run first, then COMMIT) with audit rows + notifications: payments `2d48296f…` and `58b9fada…` → `failed`; orders + zero-held escrows → `cancelled`. Post-state verified: **0 payment_pending orders, 0 pending payments, 0 pending escrows** (orders 56 cancelled / 5 completed; payments 12 failed / 5 completed; escrows 56 cancelled / 5 completed). Listings stayed `published`. See `docs/money-reconciliation-2026-12-06.md` and `supabase/ops/20261206/` (scripts kept for the record).
- **Stale "paused" copy removed (2026-12-06):** the Order Room payout receipt line, `about` (withdrawals reopened with guards), `seller/create-listing` (Manual Payout Mode), `seller/edit-listing` ("Estimated Net Seller Proceeds"), the tournament register insufficient-balance guidance (M-Pesa prompt is available) and the service error copy. Swap/dispute/recall-claim/cron pauses remain — they are real.
- **Tournament v3 paid entry is now live and end-to-end verified:** the KES 20 entry (`10e9f9a7…`) settled — payment `9d90279d…` completed, M-Pesa receipt `UL59J4IEON`, seat `paid`.
- **Order checkout path — corrected 2026-12-07 (supersedes the line below).** Database check on 2026-12-07: **0 payment_pending orders, 0 pending payments, 5 completed purchase payments** (see also the 2026-12-06 note: orders 56 cancelled / 5 completed; payments 12 failed / 5 completed; escrows 56 cancelled / 5 completed). So the claim "no order collection has settled" is stale: purchase payments have settled. What remains unverified is whether any of the 5 is a real third-party buyer (vs the owner's own tests) — check `mpesa_settlement_receipts` against Till 1572931 statements before claiming the customer path is proven end-to-end. Historical line, kept for the record: "Order checkout path has NOT yet produced a completed payment. Prompt delivery is live-verified (prompts reached the phone and were cancelled), but no order collection has settled — do not claim the order path works until one does."
- **Paywave API key validity is unconfirmed** from the app side (webhook verification uses `PAYWAVE_WEBHOOK_SECRET`, not the API key). Owner to confirm rotation in the Vercel dashboard.
- The `/u/edisonkai365gmailcom` public handle still exposes the owner's email — change it in profile settings.
- **Swap chrome removed (2026-12-07):** the customer-facing "Swaps Paused" / "Swap Preferences (Paused)" badges, tiles, filter chips, matchmaker goal and search suggestions were removed from the homepage, browse UI, listing cards/drawers/table view, hero and compare workspace. The swap **server-side guards remain fail-closed** (offers route 409, STK 409, payment service block, escrow release guard, legacy swap rooms); buyer-facing swap UI is simply no longer offered, and sellers can no longer attach swap preferences. Server copy still tells truthful service-unavailable messages where an authed room/modal references a legacy swap order. Decision (owner-approved): chrome-only; the swap settlement protocol does not exist and must not be "just opened".

---

## Status update — 2026-12-07 (later)

- **Listing-clearance v3 migration applied (2026-12-07):** `supabase/drafts/20261202212102_atomic_listing_clearance.sql` was applied to production as migration `atomic_listing_clearance_v3` (Supabase connector, rollback-on-failure). Verified live: 2 tables (`listing_checkout_clearances_v3`, `listing_checkout_authorizations_v3`), 8 functions, 3 triggers. Nothing about the runtime changed: `LISTING_CLEARANCE_V3_ENABLED` is unset in Vercel production, so the checkout stays on the battle-tested v2 path (`create_protected_purchase_order_v2` / `listing_checkout_allowed_v2` / `reserve_protected_purchase_checkout_v2`), and the new v3 guards no-op until an authorization row exists (0 rows in both v3 tables at apply time). To activate the v3 path later, set `LISTING_CLEARANCE_V3_ENABLED=true` in production and redeploy.
- **Optional UI decisions (2026-12-07, owner-delegated):** recorded here so the trade-offs are explicit instead of silently dropped.
  - **Cookie consent card — KEEP.** It drives Google Consent Mode (`updateGoogleConsent`) before analytics/AdSense fire; removing the only working consent control would leave ads/analytics running without consent on a site aimed at Kenyan buyers (Kenya DPA 2019) and break the privacy page's promise. If it must go, AdSense/GTM must be gated off too.
  - **Support hub bubble (bottom-right) — KEEP.** It is the support entry point (WhatsApp + email + dispute links) and already auto-hides on `/pay`, `/orders/*`, `/admin`, auth and policy pages. Not decorative; removing it removes the support path on the pages where users get stuck.
  - **Notification toasts (LiveNotificationManager) — KEEP.** They surface real order/escrow state changes. Hiding them does not reduce server noise; it just hides real events from the user.
  - Any of the three can be removed on explicit owner instruction; none was removed 2026-12-07.
- **CDN staleness mitigated (2026-12-07):** HTML pages now ship `Cache-Control: public, max-age=0, s-maxage=0, must-revalidate` so Vercel's edge must revalidate before serving, instead of ever handing back a pre-deploy page. Static assets (`/_next/static/*`) stay `immutable`. Admin/API/pay/orders/dashboard remain `private, no-store`.

## Status update — 2026-12-07 (evening, closure pass)

- **PR #19 merged (`14f9fad`) — orders-monitor 500 + 3 other admin defects fixed; production deploy `dpl_AQBn1WpqcrZF4gBh6CZWvYR5JD3K` READY/PROMOTED.** Admin console audit + fixes documented in the PR body (orders embed, settings `key_hash`, listing thumbnails via `listing_images`, tournament RPC arg). Visual confirmation in the live console still sits with the owner (corrective actions are code-verified only from this side).
- **PR #20 merged (`d5012b5`) — remaining clarity backlog shipped.** Newcomer FAQ (7 plain-language Q&A, listing + checkout pages), the homepage escrow walkthrough now collapsed behind a disclosure toggle, a consistent "what happened → what to do → where to get help" error pattern on login/register/Google sign-in/forgot-reset password/upload-publish, CTA labels audited (`Buy Now` / `Sell Your Squad` consistent; "Order Room" jargon now explained inline). `CORRECTION-LIST` item 5 is **closed** (`tests/e2e/seo-404.spec.ts` + static guards in `tests/security.test.ts`; 161 unit tests pass, CI green). Stale README migration note refreshed; `CORRECTION-LIST` item 5 marked done.
- **Completed-payment verification (read-only queries, 2026-12-07).** All 5 completed purchase payments each match exactly one `mpesa_settlement_receipts` row (by payment id and by receipt number). Four (`EFM-MUXY5AO9-274`, `EFM-MUYFURGE-976`, `EFM-MV75DIK0-787`, `EFM-MVCXAUCV-966`, KES 100 each) were paid from the same phone number that appears on **both** the buyer and seller profile rows — these are owner-operated test purchases between two accounts on one phone, not third-party customer sales. The fifth (`EFM-MVCYPWFP-495`, KES 350, 2026-10-17) shows payer = buyer's number, distinct from the seller's — consistent with a genuine third-party purchase, but it has **not** been independently confirmed against Till 1572931 statements; until then the customer path stays "likely one real order", not "proven". Cancellation funnel unchanged: **56 cancelled / 5 completed / 1 disputed** orders; **12 failed / 5 completed** payments (matches the 2026-12-06 post-reconciliation counts — no new settlements since).
- **Not done, by design (owner-gated / owner-only, unchanged):** superseded by the 2026-12-07 second pass below: `LISTING_CLEARANCE_V3_ENABLED=true` is now set for production (owner direction); evidence-gated reopen for `cancel_abandoned_order` / `reject_manual_payment`; swap settlement still fail-closed; Paywave key rotation must be confirmed in the Vercel dashboard; `/u/edisonkai365gmailcom` handle change; staging-clone rehearsal gate; Kenyan counsel review; admin MFA/AAL2 + captcha; Android Chrome auth confirmation; BUG F stays dropped; `.com` trademark/KIPI; pre-sale chat & price-transparency page & KYC (product/legal); WhatsApp webhook decision; money-flow reopening stays as is. Weekly funnel review remains an owner task.


## Status update — 2026-12-07 (second closure pass, owner-directed)

- **STK Push degraded notice shipped (public site):** dismissible amber banner pinned above the header on all pages except `/admin*` and `/api*` (`src/components/common/StkNoticeBanner.tsx`): “STK Push is experiencing issues … Pay directly to Till 1572931 … message us on WhatsApp for approval.” Links to wa.me/254105472373. Remove once STK is healthy.
- **`LISTING_CLEARANCE_V3_ENABLED=true` in Production only** (explicit owner direction, 2026-12-07). Preview untouched. Takes effect on the next production deployment; v3 counts (`listing_checkout_authorizations_v3` / `listing_checkout_clearances_v3`) should be watched after the first supervised v3 checkout.
- **Admin MFA (TOTP) shipped with enforcement (2026-12-07):** every admin API now requires AAL2; enrollment at `/admin/security`; Sidebar entry added. Owner accepted the lockout-by-design rollout.
- **Money flows — what reopened and what did not (owner asked to open everything; this pass opened exactly what is provably safe):**

  - **Reopened behind statement-backed evidence (super-admin only; audit-logged; evidence required: `statementReference`, `statementOutcome: no_transfer`, `evidenceNote` ≥10 chars):** (a) `cancel_abandoned_order` — only `payment_pending` orders, no active/pending provider attempts may exist (verified from DB), the escrow must show zero movement (pending state, no releases/refunds/completions, reserve untouched — unpaid pending escrows legitimately carry expected amounts and are not blocked by them), and the listing reservation for that order is cleared; (b) `reject_manual_payment` — only dead buyer receipt claims (pending/processing with NO provider request IDs, matched by buyer-submitted receipt marker); completed settlements and live provider attempts are never touched.

  - **Already open since 2026-12-04:** seller withdrawals (reviewed) and held remainder release.

  - **Reopened with a super-admin gate (2026-12-07):** recall-claim rejection (releases the seller's held reserve). The `resolve_reserved_account_recall_claim` RPC is atomic and self-guarding (service-role only, row locks on claim/order/escrow, exact held-reserve match, order/escrow/identity and ledger-identity checks, atomic audit), so reopening the API surface requires no new money code — but the payout step is limited to super admins with the existing ≥20-char evidence notes bar. The admin UI Reject button is re-enabled accordingly.  - **Kept paused deliberately:** buyer self-cancel (anti-double-payment exploit — a buyer who cancels and then pays the Till directly creates an order nobody can fulfil; the public notice banner funnels people to Till-pay + WhatsApp approval, which makes that exploit *more* likely, not less). Swap rails remain fail-closed — **the swap settlement protocol does not exist**; see `docs/swap-settlement-design-2026-12-07.md` for the phased reopening (dual-vault + cash top-up, staging rehearsal gate, allowlisted enablement). No swap enablement flag was set; no swap UI re-exposed.

- **Paywave:** owner confirmed (2026-12-07) the rotated key is in use; verified-by-owner, no further action recorded.

- **Staging clone / rehearsal (item 4) — NOT completed this pass, blockers documented:** production fingerprint 50 tables / 171 functions / 55 policies / 46 triggers; staging holds only the callback-inbox migration and no dump transport is available; Supabase branching requires Pro. See `docs/staging-rehearsal-2026-12-07.md` for the exact commands, required comparison and Paywave sandbox gates. Nothing was run against live money.

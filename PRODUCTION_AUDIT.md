# eFootballMarket production audit — initial pass

**Audit basis:** repository at `main` / commit `35723c2`; production site `www.efootballmarket.co.ke`; production Supabase project `fdnflvbknoopethbihns`. Read-only checks only. No production writes, test payments, or code changes were made during this audit.

## Executive summary

The current production release is live. The visible marketplace and browse pages load and show the current listing catalog. Unauthenticated smoke checks behaved as expected for selected admin/payment endpoints, and local TypeScript and ESLint checks pass.

I found **three high-priority issues to address before calling the checkout/security review complete**:

1. Payment initiation can continue after payment-ledger or escrow-row writes fail, creating a risk of an M-Pesa payment with no matching internal record.
2. Checkout treats a seller's `countered` offer as checkout-authorized and does not bind an offer to the buyer completing payment.
3. The production dependency lock contains vulnerable versions of Next.js and Zod according to `npm audit --omit=dev`.

There are also privacy, credential-rotation, offer-persistence, consent, and age/terms issues below. This is an initial focused audit—not a formal penetration test or a claim that every line of all UI components has been manually reviewed.

## Findings

### P1 — Checkout may initiate payment even when internal records were not saved

**Files:**
- `src/services/paymentService.ts:42–66`
- `src/app/api/payments/direct-checkout/route.ts:331–344`

`PaymentService.initiateOrderPayment()` calls the M-Pesa provider first, then inserts the `payments` row. If that insert returns a Supabase error, the code logs it and still returns success to the checkout route. The callback settlement path later requires a matching stored payment row, so a buyer could pay while the system cannot correlate the callback automatically.

For a new order, the direct-checkout route also attempts to create the `escrow_accounts` row but does not inspect the returned `{ error }`; the `try/catch` only catches thrown exceptions. It can proceed to payment initiation without confirming that the escrow row exists.

**Recommendation:** make payment/escrow setup fail closed before the STK push; check every Supabase `{ error }`; add a durable “initiating” payment intent before calling the provider, then atomically attach provider IDs and reconcile any provider-success/database-write failure. Add fault-injection tests for database errors at each boundary.

### P1 — Offer checkout does not prove the current buyer accepted the price

**File:** `src/app/api/payments/direct-checkout/route.ts:97–126`

Checkout accepts offers whose status is either `accepted` **or `countered`**, and applies the offer price. A `countered` state represents a seller proposal, not necessarily the buyer's acceptance. The query checks that the offer belongs to the listing, but does not require `offerData.buyer_id === buyerId`. It also treats a missing `expires_at` as unexpired (`!offerData?.expires_at`), so legacy or countered offers without expiry can remain usable indefinitely.

**Recommendation:** only permit a state that explicitly means “both parties agreed”; bind it to the authenticated buyer and listing; require a future expiry; consume/lock the offer atomically with order creation so concurrent checkouts cannot reuse it.

### P1 — Installed production dependencies have outstanding advisories

**Observed versions:** `next@14.2.35`, `zod@3.25.76`. `npm audit --omit=dev` reports **1 critical and 2 high affected packages** (Next.js, Zod, and Next's nested PostCSS dependency; Next has multiple advisories). Some individual advisories are configuration/platform-specific, so this is an exposure signal rather than proof that every one is exploitable on Vercel. The current Next image config enables AVIF/WebP optimization and allows `**.supabase.co` remote hosts (`next.config.mjs:12–29`), making the image-optimizer advisories especially worth reviewing.

**Recommendation:** schedule a controlled upgrade to patched, supported versions; confirm exact advisory applicability; narrow the image host to this project's Supabase hostname and intended public storage path; run build, checkout, auth, image upload/optimization, and deployment smoke tests in staging before promotion. Upgrade Zod with a compatibility pass because the scanner's suggested fix crosses a major version.

### P1/P2 — A known legacy encryption key remains a decryption fallback

**File:** `src/lib/encryption/crypto.ts:5, 11–14, 38–47`

The repository contains a fixed legacy key and production decryption will try it after the configured key. If any old credential payloads were encrypted with this committed key, anyone who obtains those ciphertexts can attempt decryption offline. The fallback may be needed for historic records, but it keeps the exposure alive until migration is complete.

**Recommendation:** determine whether any live rows still depend on the legacy key, re-encrypt them using a managed key version, verify recovery/backups, then remove the fallback and rotate any key that may have protected production credentials. Keep key versions outside source control and add a documented rotation procedure.

### P2 — Public profile grants expose internal/account fields

**Evidence:** live Supabase column-grant and RLS metadata checks. `anon` can select `profiles.role`, `profiles.is_suspended`, `first_name`, and `last_name` (along with public profile fields). The public profile SELECT policy permits non-deleted rows. Email and phone number were not granted to `anon` in the check.

**Why it matters:** public role/suspension flags expose internal moderation state and make admin accounts easier to identify; legal first/last names may exceed what the public seller page needs.

**Recommendation:** revoke anonymous access to role, suspension, and legal-name fields; keep public projections limited to public username, avatar/bio where intended, and seller trust signals. Recheck both grants and RLS after the change.

### P2 — Offer endpoints can report success when persistence failed; offer reads are broader than needed

**File:** `src/app/api/offers/route.ts:89–125, 222–230, 284–308, 388–428, 452–480`

- Offer creation catches/ignores insert failures and still returns success, while also storing an in-memory fallback. On Vercel, process memory is not durable or shared, so an offer may appear accepted to the buyer but disappear from the seller's later session.
- Seller response updates also ignore Supabase's returned `error` and update the local in-memory copy anyway.
- The public `GET ?offerId=...` path returns an offer without first proving the viewer is the buyer, seller, or admin. Phone/name are partly redacted, but the response still contains internal identifiers, pricing and notes.
- Creation loads the listing without requiring `status = 'published'`, so an offer may be accepted for an archived/sold listing.

**Recommendation:** require successful database writes before returning success; remove production in-memory persistence fallbacks; enforce listing availability and offer-state transitions in one database transaction; authorize `offerId` reads and return only a minimal, viewer-specific shape.

### P2 — Cookie/analytics behavior needs consent QA against the actual GTM container

**Files:** `src/components/common/CookieConsentBanner.tsx:18–49`; `src/lib/analytics.ts:22–49, 52–80`; `src/components/common/GoogleTagRouteTracker.tsx:12–31`; `src/components/common/AdSenseScript.tsx:28–49`

The site sends page-view/custom-event data into `dataLayer` even when local consent is “Essential Only”; AdSense is loaded on eligible public pages independently of the saved preference. Consent Mode defaults to denied in the inline bootstrap, which may block some configured tags, but the actual Google Tag Manager container is external and was not inspectable from the repository.

**Recommendation:** verify with browser network/cookie inspection that analytics and ad tags do not set non-essential cookies or transmit disallowed data before opt-in; gate non-essential event pushes/scripts on the preference, and ensure consent updates are applied before tags fire. Keep the published privacy notice aligned with observed behavior.

### P2 — Terms start pre-accepted and the stated 18+ rule is not enforced in signup

**Files:** `src/app/(auth)/register/page.tsx:55, 545–573`; `src/app/terms/page.tsx:48`; `src/app/privacy/page.tsx:100`

The terms checkbox initializes as `true`, so it is checked before a registrant takes action. The terms/privacy pages state users must be 18+, but the signup flow has no age confirmation or date-of-birth gate in the code reviewed.

**Recommendation:** initialize terms acceptance to `false`; make the user actively accept; add an explicit 18+ confirmation (and decide the minimum data necessary to retain evidence of consent), after legal review.

### P2 — Database migration history is out of sync with live schema

**Evidence:** Supabase `list_migrations` has no entries for `20261117180000_trust_and_safety_foundation` or `20261117180100_trust_and_safety_rpcs`, while live catalog queries show the corresponding columns, constraints, tables, and RPCs exist.

**Why it matters:** future migration runs can drift or reapply changes unpredictably; a clean environment may not recreate production. Do not blindly rerun these scripts while the schema and migration ledger disagree.

**Recommendation:** compare the live schema and function definitions against the committed SQL; then use Supabase's supported migration repair/baseline workflow so history accurately records what is already applied. Validate on a branch/staging database first.

### P2 — Upload fallback stores large images as data URIs

**File:** `src/app/api/upload/route.ts:199–218`

If cloud storage and local disk are unavailable, the API returns a Base64 `data:` URI as the “successful” upload. A 10 MB image becomes a much larger string and may be stored in listing records, increasing database, response, and backup costs; it also bypasses normal CDN/image transformation behavior.

**Recommendation:** return a clear `503` if durable object storage is unavailable instead of returning a data URI. Keep per-file and aggregate request limits and monitor upload failures.

### P2 — The CSRF middleware has a broad bearer-header exception

**File:** `src/middleware.ts:35–38`

Any `Authorization: Bearer ...` header bypasses the middleware's same-origin check for `/api/admin/*` and `/api/cron/*`. Admin handlers generally perform their own authorization, so this is not by itself proof of an exploit, but the middleware trusts the *presence* of a bearer token rather than a verified server credential.

**Recommendation:** do not skip CSRF based only on the header prefix. Keep webhook exceptions narrowly scoped; for server-to-server routes validate the expected secret at the handler before bypassing browser-origin rules, or require origin checks for cookie-authenticated admin calls.

## Positive controls observed

- Local `npm run typecheck` and `npm run lint -- --no-cache` both pass.
- Read-only production probes returned `403` for `/api/admin/payments` and `/api/admin/withdrawals`, `401` for `/api/admin/alert-test`, and `401` for anonymous payment-status lookup.
- Supabase RLS policies restrict order reads to order parties, escrow reads to buyer/seller, offer reads to participants, recall claims to counterparties, and notifications to recipients. The broad table-level grants visible in metadata do not alone bypass those RLS policies.
- Existing payment settlement code requires provider settlement evidence and an atomic settlement RPC; existing withdrawal review code uses a dedicated review RPC and avoids a direct balance fallback.
- The visible homepage and browse page load the live catalog and explain seller-reported information and eligible checkout inspection. Use consistent wording: the homepage says “24h Login Check,” while browse describes a 24-hour inspection/Link Data check.

## Scope and what I did not do

- Enumerated **50 API route handlers**, **48 page files**, **79 React components**, and **43 library/service files**; deep-read the payment/checkout, escrow, admin, upload, auth, security-helper, and consent paths first.
- Fetched the public home, browse, and privacy pages and checked selected unauthenticated production responses.
- Ran no destructive tests, state-changing API requests, real M-Pesa actions, or live database modifications.
- Did not inspect Vercel environment-variable values, the external GTM/AdSense container, Safaricom account configuration, or every component line-by-line. A second pass should focus on remaining route authorization, mobile UX/accessibility, and end-to-end payment simulations in staging.

## Suggested order of work

1. Fail closed on checkout record creation and add reconciliation for provider/database partial failures.
2. Correct offer semantics and buyer binding; add concurrency/state-transition tests.
3. Plan and stage framework/Zod upgrades; review the AVIF and remote image-host surface.
4. Verify legacy credential usage and rotate/remove the fallback safely.
5. Tighten public profile grants and consent handling; fix terms/age confirmation.
6. Reconcile Supabase migration history; then run a second focused route-by-route and mobile display review.

## Follow-up: Google sign-in check

- Production `/login` and `/register` pages render their Google buttons.
- The code calls Supabase OAuth with provider `google`, sends users through `/auth/callback`, exchanges the OAuth code, and the live database has an `auth.users` trigger that provisions a profile.
- Supabase Auth reports the Google provider enabled and the production site URL/redirect allowlist includes the production domains. The callback rejects external redirect targets. This supports that the setup is wired correctly, but I did not complete an interactive sign-in, and I cannot verify the Google Cloud Console's authorized redirect URI from this access.
- Preview deployments may have a session handoff issue: the button builds a callback URL from the current preview origin, while the callback redirects to `NEXT_PUBLIC_APP_URL` (normally production). Test preview sign-in only if preview auth is needed; production is the intended target.
- User-provided Android Chrome screenshot after Google account selection shows Next.js's generic “Application error: a client-side exception has occurred” screen. This confirms a client-side app crash on return/landing, not a specific Google OAuth error. Exact pathname, console exception, and successful session state are unknown, so the failing component/root cause is not confirmed. `src/app/auth/callback/route.ts:46-54` ignores the returned `exchangeCodeForSession`/`verifyOtp` error values; this is a concrete error-handling gap and a plausible but unproven contributor. Gather the landing pathname (without query parameters) and browser-console/runtime details; then make the callback surface auth failures and reproduce with a controlled account.
- **Credential handling note:** the Supabase Auth configuration response included live Google OAuth and SMTP credential fields in its output to this session. No evidence of public disclosure or misuse; the values were not copied into this report. Rotation is a precaution, not proof of compromise.

## Follow-up: manual WhatsApp Channel post queue (local implementation)

- Added an admin-only `/admin?tab=whatsapp` section to collect separate post drafts for currently published listings, registration-open tournaments, and published news/editorial content. Admin can copy each post, open WhatsApp Channels, then mark it posted or dismiss/restore it.
- The site does **not** automatically publish to a Channel; the admin copy/pastes and confirms manually. Drafts include public title/details/link only, not login credentials or seller contact data. A unique `(source_type, source_id)` key prevents duplicate queue entries on repeated scans.
- Added authenticated admin API at `src/app/api/admin/whatsapp-channel/route.ts` and admin UI at `src/components/admin/AdminWhatsAppChannelQueue.tsx`. Added schema migration `supabase/migrations/20261128085740_whatsapp_channel_post_queue.sql` with RLS enabled and access revoked from anon/authenticated; service-role API handles queue operations.
- Follow-up production check: the queue table and migration were absent, matching the admin screenshot's load error. After confirming both were absent, applied the additive migration. Supabase now records `20261128085740_whatsapp_channel_post_queue`; the live table exists with RLS enabled, no SELECT grants for `anon`/`authenticated`, and SELECT available to `service_role`. No existing application rows or payments were changed.
- The admin source now copies a draft and opens WhatsApp Channels, automatically setting the queue status to `posted` on that action per the requested workflow. WhatsApp does not provide the site a publication receipt; the status can be corrected with “Return to ready” if the handoff fails or the draft is not published. The additive `20261128092032_whatsapp_channel_opened_status` migration is applied and verified. The updated UI is not yet deployed; this remains manual WhatsApp publishing.

## Source-audit follow-up — 2026-11-17 (workspace only)

This is a follow-up to the initial focused report above. The source pass is still in progress; the repository snapshot has no Git metadata, so a Git diff/status could not be used. No Vercel deployment, Supabase migration, production setting change, or live data mutation was performed.

### Confirmed source changes made

- Public wanted-request responses now use an explicit field allowlist instead of spreading database rows; production POST returns `503` rather than treating memory-only persistence as durable.
- Listing creation no longer accepts caller-supplied `is_featured`, clamps listing API page size to 1–100 and offset to 0–50,000, and checks seller suspension before service-role profile provisioning. Listing PATCH/DELETE also fail closed on profile lookup failure and reject suspended accounts.
- WhatsApp order-status commands now return order state only when the sending phone matches the buyer or seller phone on that order.
- Payment status routes enforce account/order ownership where authenticated, mask receipts unless the caller is a verified payment/order party, and tournament payment responses use an explicit participant-field allowlist. Tournament force-checks require the authenticated payment owner.
- Admin/profile authorization queries on the reviewed admin and tournament mutation routes fail closed when caller profile data cannot be verified. News mutations require a valid, non-suspended caller profile.
- Payment admin rejection/receipt persistence paths and rating writes now check database errors rather than implying persistence or changing trust aggregates after an unreadable profile aggregate.
- Availability notification email interpolations are HTML-escaped; selected external new-tab links use `rel="noopener noreferrer"`.
- Removed only `src/components/home/HomeFaqAccordion.tsx` and `src/components/ui/Card.tsx` after repository-wide reference checks. Kept Next.js metadata convention files/routes.

### Validation

After the latest edits, `npm run typecheck`, `npm run lint -- --no-cache`, and `npm run build` all passed. Build still reports the environment's Supabase SDK warning that Node 20 is deprecated (Node 22+ recommended) and the existing edge-runtime static-generation warning. No deployment was attempted.

### Items still requiring a product/configuration decision or deeper verification

- `WHATSAPP_APP_SECRET` is optional in the webhook code and empty in `.env.example`; production webhook signature verification therefore depends on deployment configuration. Do not assume inbound events are authenticated until the live provider/integration and secret provisioning are confirmed.
- Availability ping lookup by UUID is unauthenticated and includes `seller_note`; determine whether that UUID is an intentional capability token and whether the note is explicitly buyer-facing before changing behavior.
- Dispute evidence accepts arbitrary HTTP(S) URLs; it does not fetch the URL server-side (so this is not an SSRF path), but reviewer/browser handling should be checked for phishing/link safety.
- Admin ban can suspend a profile before a subsequent listing-archive failure; the current response reports the failure, but the operation is not atomic.
- Offer endpoint persistence/authorization/state issues documented in the initial report remain unresolved; they need their own targeted pass and ideally transaction-level tests.
- The initial P1 checkout ledger/escrow persistence, offer-counter semantics, and dependency-upgrade findings remain outside the changes above and should not be read as fixed.

### OAuth status update — 2026-11-17

The user supplied the final callback URL with `error=server_error`, `error_code=unexpected_failure`, and an `Unable to exchange external code: 4/0A…` description. This located the initial failure at Supabase Auth's server-side exchange with Google, not the Android UI. Google Cloud screenshots confirmed the Web OAuth client and its authorized JavaScript origin and Supabase callback URI. The Google provider secret was replaced. A subsequent attempt reached `/dashboard/buyer`, but the user reports the header still displayed `Log In`, and navigating to Profile returned to `/login`; a persistent client/browser session and profile are not verified.

A Vercel domain lookup confirmed that `efootballmarket.co.ke` redirects to `www.efootballmarket.co.ke` with HTTP 308. To guard against host-scoped auth/PKCE cookies being stranded across that redirect, a new source follow-up scopes Supabase cookies to `.efootballmarket.co.ke` on those hosts, canonicalizes Google auth initiation to `www`, and canonicalizes callback redirects. Preview/localhost hosts retain default host-only cookies. The updated code passes typecheck, lint, and production build, but is staged only and **has not been deployed or interactively tested**. Do not claim OAuth/profile is fixed until Android Chrome shows an authenticated header and `/profile` loads.


Additional follow-up validation: tournament create/join actions now also return `503` when caller profile status cannot be verified. Payment-status participant responses no longer spread raw participant rows. After these final edits, typecheck, lint, and production build all passed again.

## Source-audit follow-up — checkout and offer hardening

Continued the source-only pass around marketplace checkout and offers:

- Direct checkout now requires an accepted, unexpired offer tied to the buyer (account ID, or the exact saved offer phone for a guest-origin offer); invalid offer references no longer silently charge list price. Countered offers and swap proposals cannot be used as purchase prices. Seller counter/decline state transitions do not produce a checkout link; accepting a buyer's original offer clears a prior counter amount. The checkout UI blocks invalid/countered/expired offer links.
- Offer API reads now return empty database results as empty (not stale process memory), fail with `503` on production database errors, and restrict listing-scoped results to that listing's seller or the requesting buyer. Non-participant offer-ID reads return a reduced allowlist rather than internal party IDs/notes. Offer creation requires a published, non-deleted listing, rejects self-offers and invalid phone inputs, and does not claim production success if persistence fails. Seller response writes use a status compare-and-swap and require a successful DB write before notifying/returning success.
- Marketplace payment initiation now verifies seller/listing state, requires the escrow ledger to exist and match buyer/seller/amount/fee/currency before contacting the provider, and creates a durable `payments` intent before the STK request. Provider request IDs are checked and linked to the intent with checked update results. An order-wide shared idempotency lock and pending-payment check serialize the two STK initiation routes and prevent caller-selected key variations from starting duplicate prompts.
- This addresses the earlier source findings about continuing without an escrow/payment row and about treating a seller counter as a buyer-approved checkout price. It does **not** prove that provider callbacks/reconciliation are production-tested.

### Remaining payment/offer caveats

- If a provider request starts but the response/transaction-ID link cannot be committed, the durable intent remains pending without provider IDs and the listing hold/idempotency lease is retained for support reconciliation. That state is now visible in the ledger, but automatic reconciliation still needs operational/provider testing.
- The SQL `reserve_listing_for_checkout` RPC currently checks reservation and `deleted_at`, but not `status = 'published'`; the API checks published status before calling it, leaving a narrow status-change race. Fixing this correctly requires a reviewed SQL migration/RPC change; no migration was edited or run in this pass.
- Offer/order/payment paths still need integration tests with injected Supabase failures and concurrent requests. This workspace has no automated test script configured.
- No deployment, live Supabase write, or production environment change was performed.

Final validation for this follow-up: `npm run typecheck`, `npm run lint -- --no-cache`, and `npm run build` passed after the checkout/offer edits. Build continues to show only the noted Node 20/Supabase SDK deprecation and edge-runtime static-generation warnings.

## Callback URL check — 2026-11-17

- STK/Daraja uses the configured `MPESA_CALLBACK_URL`; required production shape is `https://www.efootballmarket.co.ke/api/payments/mpesa/callback?secret=<same MPESA_WEBHOOK_SECRET>` (actual Vercel secret value was not inspected or copied).
- The B2C code originally generated `/api/withdrawals/callback` and `/api/withdrawals/queue-timeout` without the query secret, while both handlers require it. Updated local source to include the shared secret and `withdrawalId` on both callback URLs. This is not live until deployed.
- WhatsApp inbound verification endpoint is `https://www.efootballmarket.co.ke/api/whatsapp/webhook`; the Meta verify token and app-secret signature configuration are separate settings.
- Typecheck and lint passed for the local callback change. Build could not be re-confirmed in this run because external Google Fonts fetches failed; a prior full build had passed. No deployment or live callback test was made.

## Paywave Express collection integration — 2026-11-17

- Confirmed the user's account/payment page is on `paywavexpress.co.ke`; implemented the documented backend endpoints `/v1/stkpush` and `/v1/tstatus` using server-only `PAYWAVE_API_KEY` and `PAYWAVE_EMAIL` environment variables. No API key from the screenshot was copied, stored, or used.
- New incoming payment provider defaults to Paywave (`INCOMING_PAYMENT_PROVIDER=paywave`); this covers marketplace checkout and tournament STK initiation/status polling. Legacy provider paths remain available for explicit rollback/history. B2C seller withdrawals remain on their separate Daraja flow.
- Paywave webhooks are mapped into the existing payment callback handler and must use `PAYWAVE_WEBHOOK_SECRET` in the callback URL; settlement is queried against Paywave before changing payment state.
- Callback URL shape for Paywave dashboard: `https://www.efootballmarket.co.ke/api/payments/mpesa/callback?secret=<PAYWAVE_WEBHOOK_SECRET>`.
- Typecheck and lint pass after these local changes. No new Paywave credentials were configured, no live payment test was performed, and no deployment/Vercel/Supabase changes were made. Until the rotated API key, registered Paywave account email, and webhook secret are set as server-side environment variables, checkout initiation will fail closed.
- Security: screenshot contained a readable Paywave API key. Treat it as compromised and rotate/revoke it in Paywave. Do not reuse or share that key.
- Follow-up: using the user's explicit instruction to proceed with the existing key despite rotation being unavailable, added it directly as the sensitive Vercel project variable `PAYWAVE_API_KEY` for production and preview (not written into source). Set `INCOMING_PAYMENT_PROVIDER=paywave` across environments. Still missing `PAYWAVE_EMAIL` and `PAYWAVE_WEBHOOK_SECRET`; no deployment was made.
- Follow-up: added `PAYWAVE_EMAIL` (production/preview) from the user and generated/stored a separate sensitive `PAYWAVE_WEBHOOK_SECRET` (production/preview) in Vercel. No deployment. The callback URL is documented separately in the conversation; do not commit the webhook secret.
- Deployment request received. Not deployed: this workspace is not a Git checkout (no `.git`/remote) and the Vercel connector can deploy from a Git source or an explicit file manifest only. The GitHub connector is unsupported in this session; deploying the connected repository now would omit these local Paywave changes. Vercel env vars are staged and will take effect on a deployment; no new deployment was created.

## Paywave settlement fix — production follow-up

- Root cause of the first completed Paywave tournament payment staying pending: the live `mpesa_settlement_receipts` constraints and both atomic settlement RPCs only allowed `safaricom` / `unifiedpay`; the new Paywave status-query evidence was rejected by the database.
- Added and applied Supabase migration `20261127111953_allow_paywave_settlement` to permit `paywave` only with `provider_status_query`, and update both marketplace and tournament settlement RPC guards. Existing validations and atomic ledger effects were preserved; no payment row was manually marked paid.
- Rechecked the user’s pending tournament payment through the deployed status endpoint. Paywave status was independently confirmed; the RPC atomically recorded the payment as completed and the participant as paid. Database verification confirmed provider `paywave`, method `provider_status_query`, and matching amount. Receipt/phone values are intentionally not copied into this report.
- Vercel production deployment is `READY` and promoted (source `cli`). The first real Paywave tournament payment is now settled. Marketplace Paywave live settlement has not yet been separately exercised.

## Broader audit fixes staged locally — 2026-11-27

See `AUDIT_FIXES_STAGED.md` for the complete list and validation details. In summary, local source now includes dependency security maintenance (Next 15.5.29/Zod 4.6.7/PostCSS 8.5.34; `npm audit` zero), consent-gated analytics/ads, unchecked terms + 18+ self-attestation, hardened upload/CSRF/availability/dispute evidence behavior, plus atomic admin suspension and checkout-reservation code with two staged migrations. `npm run build`, `npm run typecheck`, and `npm audit` passed.

**Production publish follow-up — 2026-11-27:** the user deployed the updated local source directly from the correct folder using Vercel CLI. Latest deployment `dpl_23K1mKRYgJW4mjtEbVjug7qHvQ8Y` reports `READY` / `PROMOTED`; live `/` and `/register` both return HTTP 200. Production HTML no longer has the old GTM/AdSense preloads or legacy `gtm.start` event, and the registration bundle contains the new 18+ assertion. The source fixes and two forward-only migrations are now live; full admin/checkout integration flows were not exercised live. No payment or moderation action was used as a test.

The applied migrations are `20261127115542_atomic_admin_suspend_and_checkout_reservation` and `20261127115550_profiles_anon_private_columns`. Older migration-history mismatches still require reconciliation (see `MIGRATION_HISTORY_RECONCILIATION.md`). The legacy credential-decryption key fallback remains pending a safe inventory and re-encryption plan.

**2026-11-27 deployment follow-up:** the user's subsequent direct Vercel CLI deployment `dpl_APYh8vpbRJ5JvtzSe34zFn2X2SBA` is `READY` / `PROMOTED` and has both production domains assigned. The refreshed source includes Google OAuth callback handling, mobile Admin Console and support-menu behavior, redesigned/filter-limited admin alert emails, and seller in-app/email alerts on offers and provider-confirmed escrow payments. Live `/login`, `/register`, and `/browse` return HTTP 200; bundles contain the mobile menu/support/Admin Console markers. A synthetic OAuth error callback redirects to the login page with an explanatory message. `ADMIN_EMAIL` is configured for `efootballmarket22@gmail.com`. No real OAuth exchange, email send, offer, payout, or payment was generated during verification.

# eFootballMarket read-only website QA

**Scope:** production smoke review using live page fetches and safe GET requests. No signup, payment, order, dispute, offer, or admin mutation was performed. This was not a full interactive Android/browser test; auth is still not verified end to end.

## Findings and source corrections staged

### P1 — Google-auth session recognition remains unverified; client race/host fixes staged

The user reports Google approval completes and the flow reaches `/dashboard/buyer`, but the dashboard header still shows **Log In** and opening Profile returns to `/login`. The user replaced the invalid Google provider secret after the Supabase callback reported an external-code exchange failure. Source changes now scope auth cookies across apex and `www`, canonicalize Google initiation/callbacks to `www`, keep the header from showing logged-out controls while auth state is loading, and make Profile wait for auth hydration before redirecting. Typecheck, lint, and build pass. **These changes are staged, not confirmed live.** The live login JS still contains the old `window.location.origin` logic, so the source patch has not yet been verified in production. Do not mark fixed until Android Chrome keeps an authenticated header and `/profile` loads after a fresh login.

The latest source also carries Google sign-in intent through the callback: if no eFootballMarket profile exists, it ends the session and redirects to registration with a clear “Sign up with Google instead” message. Successful Google auth displays a non-blocking reminder with a shortcut to profile settings. The callback uses a server-side service-role profile lookup when available and gives new Google users stable, non-email-derived usernames. Profile sync errors are no longer reported as success; login/signup direct the user to Profile Settings to recover. OTP verification now checks that a session was actually established before redirecting. The old “Stay signed in” checkbox was removed because it had no effect. Typecheck, lint, and production build pass. The live `/login` and `/register` pages still return 200, but their rendered login screen still contains the old checkbox, confirming these source changes are not deployed. No real production Google OAuth session was run; `.env` credentials are not present in this workspace, so live interactive behavior remains unverified.

### P2 — Public seller handle appears email-derived; future OAuth handle generation corrected

The live listing and storefront `/u/edisonkai365gmailcom` show `@edisonkai365gmailcom`, resembling a Gmail address with punctuation removed. OAuth bootstrap now rejects email-derived provider handles and assigns a neutral `trader_<id>` handle for new Google accounts without a safe explicit username. **No existing profile rows were changed**; the live handle remains and should be updated by its owner if unintended.

### P2 — Tournament prize wording conflict corrected in source

`/contact` and the homepage described “M-Pesa prize pool custody,” while `/tournaments` says the desk manually arranges prize payment and that a recorded result does not confirm payment. Contact/home copy now matches the manual-arrangement disclaimer. This source change is not live until deployed.

### P2 — Price benchmark copy corrected in source

The live 3234 OVR listing asks **KES 11,200** while its detail page showed a “Typical 3234 OVR range” of **KES 3,100–5,400**. The underlying range is a heuristic from seller-entered stats, not verified transaction data. Source labels now call it a rough stats-based estimate, remove “Fair Market” / “Great Value” language, and explicitly say it is not verified sale data. This source change is not live until deployed.

### P1 — Android WhatsApp share intent failed; generic share links corrected in source

The screenshot shows WhatsApp Business reporting “Couldn't open link.” Several website share controls used a recipient-less `https://wa.me/?text=...` link, which is unreliable in Android Chrome/WhatsApp Business. Replaced those generic share URLs across the app with `https://api.whatsapp.com/send?text=...`. The share-link fix passes typecheck, lint, and production build but is **not yet deployed or verified on the user's phone**. Direct support links that include a recipient number remain unchanged.

The earlier shared listing ID is a separate issue: that specific URL and its read-only API both returned 404 / “Listing not found.” Sharing it cannot make the unavailable listing accessible.

### P1 — Admin WhatsApp post queue returned a generic load error; production migration applied

The screenshot’s red queue error was caused by the production table `public.whatsapp_channel_post_queue` being absent. I confirmed the migration was absent from Supabase history and `to_regclass(...)` returned null before applying anything. Then I applied the additive migration. Supabase now records `20261128085740_whatsapp_channel_post_queue`; the table exists with RLS enabled, anon/authenticated SELECT denied, and service-role SELECT allowed. The follow-up `20261128092032_whatsapp_channel_opened_status` is also applied to support an `opened` status. These migrations do not publish to WhatsApp or alter payment/user records. The current source now auto-marks a draft `posted` when the admin taps Open Channels; WhatsApp does not confirm actual publication to the site, so it can be returned to ready if the handoff fails or the post is not made. The updated UI still needs deployment.

## Checks that passed

- Public routes `/`, `/browse`, `/login`, `/register`, `/profile`, `/tournaments`, `/wanted`, `/contact`, `/terms`, and `/privacy` returned HTTP 200 in anonymous smoke checks. `/profile` is a client-side auth-gated page; its extracted content presents the login path for anonymous access.
- A published listing detail page loaded and displayed its listing data, images, checkout fee, and guest sign-in actions.
- Anonymous `/dashboard/buyer` and `/dashboard/seller` requests returned 307 redirects to login, as expected.
- Safe GET API checks: listings, news, tournaments, and scammer endpoints returned 200; anonymous `/api/admin/payments` returned 403 and `/api/orders` returned 401, as expected.
- Apex `https://efootballmarket.co.ke/login` redirects to canonical `https://www.efootballmarket.co.ke/login` with HTTP 308.
- Vercel reports a production deployment in `READY` / `PROMOTED` state. This confirms deployment status only, not a successful authenticated session.

## Limits / next verification

- No real user session, account creation, Google callback, checkout, or M-Pesa action was run by this audit.
- I cannot validate touch behavior, Chrome console/network errors, or the user's live auth cookies from the page-fetch tools.
- Highest priority is confirm/fix auth persistence; then review public handle generation and make tournament prize wording consistent. No PDF was created.

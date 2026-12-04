# Page 10 — auth & support release / operator checklist

This document separates shipped, automated behavior from checks that require an authorized human or a controlled account. Do not put passwords, OTPs, M-Pesa PINs, access tokens or real financial test receipts in a ticket or in this repository.

## Shipped in this follow-up

- Signed-in traders can submit a **private support case** from `/contact`, receive an unpredictable case number, and view the latest status and customer-visible desk response. Guests still have WhatsApp/email drafts; opening a draft is not delivery.
- A verified buyer or seller can launch a case from their Order Room. The server verifies order ownership before linking it; a typed reference alone is **not** treated as proof of ownership.
- Admins can triage a paginated queue in `/admin?tab=support`; the action inbox counts unresolved cases. Optimistic revisions prevent stale staff updates from overwriting each other. The handler attempts to write an audit event and a private in-app notification after each update (both are best-effort; case status is the source of truth).
- Cases are service-role-only in the database: RLS enabled, `anon`/`authenticated` table privileges revoked, and API reads scoped to the verified user. Customers can page through their history. Creation is rate-limited per user and IP, payload-capped, and idempotent per user/request UUID for an identical draft. Staff responses never enter another user's case list.
- **A support case cannot pause escrow, approve a refund or send an M-Pesa transfer.** Buyers must still use Open Dispute in their Order Room before a pre-release window ends. Payments, refunds and withdrawals have their own workflows.
- The public privacy page explains the new case data and the distinction between in-app cases and external drafts. Policy copy continues to use the platform settings source where the fee/inspection duration is variable.
- The support widget now moves focus into its non-modal panel, closes on Escape and returns focus to its launcher, and closes when keyboard focus leaves. CI uses the ESLint CLI and current checkout/setup-node major versions.

## Release order and technical checks

1. Apply `private_support_cases` as a **new additive migration** before deploying the app. Verify the new table has RLS enabled; `anon` and `authenticated` have no direct grants; `service_role` can read/write. Do not edit or reapply an earlier migration.
2. Run `npm test`, `npm run typecheck`, `npm run lint -- --no-cache`, and `npm run build`. Run the desktop/mobile Playwright suite before promoting.
3. Verify the promoted deployment's commit and READY/PROMOTED state. Run the production-URL audit. Public checks may exercise **anonymous denials** (GET/POST `/api/support/cases` => 401, admin queue => 401); do not create a fake production customer case in automated CI.
4. An operator using a controlled account should submit a real case, refresh `/contact`, verify the case number and ownership boundary, respond through the admin queue, and verify the user sees the response and in-app notification. Do not use a real financial order or submit credentials. Test another signed-in account cannot see this case or attach the first account's order.
5. If storage or shared rate limiting is unavailable, the case form must keep the draft and offer the WhatsApp/email fallback; admins must see an error rather than a false zero-case queue. Check logs for error codes **without** copying customer text.

## Checks that cannot be declared complete by an anonymous CI run

| Priority | Operator action and expected result |
| --- | --- |
| P0 | Controlled **new** Google signup: self-attest Terms/18+, complete OAuth, verify one profile and server consent marker. An unconsented new Google identity must not create a marketplace profile. Do not retroactively mark the existing Google-linked accounts as newly consented. |
| P0 | Controlled **existing** Google sign-in and email sign-in: confirm redirects land on the expected page and incomplete profiles require setup. Review legacy Google users with legal/product staff; the new marker is intentionally absent for prior signups. |
| P0 | Test email signup, wrong/expired/re-sent 8-digit OTPs, delivered recovery link/code, reset, and sign-out with test inboxes. Monitor provider bounce/rejection and validate SPF/DKIM/DMARC separately. Do not share an inbox password with an agent. |
| P0 | On a controlled signed-in session, test logout with auth online and during an auth outage: both cookie scopes clear and next protected request is denied. Local expiry does **not** revoke a copied token or sign out other devices; use provider-side revocation when reachable. |
| P0 | Human review of the 18+ eligibility approach and Kenyan privacy, consumer/payment and account-transfer wording by qualified counsel. Self-attestation is not independent age verification; an automated page audit is not a legal opinion. |
| P0 | Staff owner and escalation process for the new private queue: decide a response target before publishing an SLA. Inspect unresolved cases each shift during the published EAT desk hours; use the Order Room for financial disputes and separate provider receipts for transfer confirmation. |
| P1 | Enroll staff in Supabase MFA and verify account recovery/backup access **before** enforcing an admin AAL2 gate; never flip a gate that would strand the only admin. Review Auth provider rate limits and anti-bot settings with legitimate user flows. |
| P1 | Run a controlled staging order/payment/refund/withdrawal/dispute rehearsal without real funds. A case status, order status or available balance is not a provider payout receipt. |
| P1 | Monitor auth callback errors, support-case API 401/403/429/503 rates, admin queue aging, notification failures, provider email bounces and production audits. Keep metrics free of case text, emails and phone numbers. |
| P1 | Product and counsel approval for policy effective dates, change history, retention and any enforceable response times. Re-run settings-consistency tests after changes to fee or inspection window. |
| P2 | Consider Swahili/low-bandwidth help, richer case conversation/evidence with a protected storage model, customer-visible search by case number, and case aging/escalation reports once the first staffed queue is proven. |

**Do not call these operator checks passed until they are actually performed and recorded.**

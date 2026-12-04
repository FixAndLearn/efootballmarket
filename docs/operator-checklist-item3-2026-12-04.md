# Item 3 — operator acceptance runbook (2026-12-04)

Companion to `docs/page10-release-and-operator-checklist.md`. This records the
**current technical state** after the money-flow reopening (PR #2, production
`fccb0cd`, deployment `dpl_Gkum8JjTcesHLYr4wf75ERcPtxu3`) and gives the operator a
concrete, ordered procedure for the three acceptance areas that an automated run
**cannot** declare complete: controlled auth tests, admin MFA, and legal review.

> Do not put passwords, OTPs, M-Pesa PINs, OAuth/SMTP secrets or real financial
> receipts in this repository or in chat. The Supabase auth-config API returns
> secret values (Google OAuth secret, SMTP password); never copy them anywhere.

## Current technical state (verified 2026-12-04)

| Area | State | Where |
| --- | --- | --- |
| Admin access gate | Role/email only (`isUserAdmin`); **no AAL2/MFA gate in code yet** | `src/app/admin/page.tsx`, `src/middleware.ts` |
| Supabase captcha | **Disabled** (`security_captcha_enabled=false`, provider hcaptcha, no secret set) | Supabase Auth config |
| MFA | Available in Supabase Auth; **no staff factor enrolled / no admin gate enforced** | Supabase Auth → MFA |
| Email OTP | 8 digits, 60-minute expiry; autoconfirm **off** (email must be verified) | Supabase Auth |
| Email delivery | Resend SMTP (`smtp.resend.com:465`), sender `notifications@efootballmarket.co.ke` | Supabase Auth → SMTP |
| Google OAuth | Enabled; consent marker required for new profiles | Supabase Auth + `/api/auth/google-consent` |
| Auth rate limits | anonymous 30, email-sent 30, OTP 30, verify 30, token-refresh 150 (per hour) | Supabase Auth |
| Sessions | refresh-token rotation on; single-session-per-user off; inactivity/timebox 0 | Supabase Auth |
| Withdrawals | **Reopened** in Manual Payout Mode (no Daraja B2C creds in prod) | `docs/reopen-money-flows-2026-12-04.md` |

## A. Controlled auth tests (operator, controlled accounts only)

Run against production with **test inboxes you control**; never share an inbox
password with an agent. Record pass/fail + timestamp for each.

1. **New Google signup** — self-attest Terms/18+, complete OAuth, confirm exactly
   one marketplace profile and the server consent marker. An unconsented new
   Google identity must NOT create a profile. Do not retroactively consent legacy
   Google accounts.
2. **Existing Google + email sign-in** — redirects land on the expected page;
   incomplete profiles are forced through setup.
3. **Email OTP lifecycle** — signup, wrong code, expired code, re-send, delivered
   recovery link/code, password reset, sign-out. Watch Resend for bounces/rejects.
4. **Logout under auth outage** — both cookie scopes clear and the next protected
   request is denied. Local expiry does not revoke a copied token or other devices;
   use provider-side revocation when reachable.
5. **SPF/DKIM/DMARC** — validate the `efootballmarket.co.ke` sending domain in
   Resend/DNS separately (this is DNS work, not an app test).
6. **Support-case end-to-end (two accounts)** — account A submits a private case
   from `/contact`, refreshes, sees the case number; staff respond via
   `/admin?tab=support`; A sees the response + in-app notification; account B
   cannot see A's case or attach A's order.

Anonymous denials are already covered by CI (GET/POST `/api/support/cases` → 401,
admin queue → 401). Do not create a fake production customer case in CI.

## B. Admin MFA (operator + engineer; enroll BEFORE enforcing)

**Never flip an AAL2 gate that would strand the only admin.** Order matters:

1. **Enroll** each staff admin in Supabase MFA (TOTP) and store backup/recovery
   codes offline. Verify each can complete an MFA challenge and recover access.
2. **Confirm recovery/backup access** for every admin (a second factor or recovery
   path) before any gate is enabled.
3. **Engineer: add the admin AAL2 gate** (not yet implemented). Require
   `aal2` for admin API routes and the `/admin` surface; fail closed with a clear
   "enroll MFA" path. Add a test that an AAL1 admin session is denied.
4. **Enable** the gate only after every admin is enrolled and recovery is proven.
5. **Review anti-bot/rate limits** with legitimate flows; decide whether to enable
   Supabase captcha (currently off) for signup/login. Re-run the auth tests after.

## C. Legal review (qualified Kenyan counsel — P0)

An automated page audit is **not** a legal opinion. Counsel must review and sign
off, with product approval, before these are called complete:

- **18+ eligibility** — self-attestation is not independent age verification;
  counsel decides whether the approach is acceptable for the Kenyan market.
- **KDPA / privacy** — data collection, retention, the private support-case data,
  and the privacy page wording.
- **Consumer / payment wording** — fee transparency, the 80/20 escrow hold,
  refund and **manual M-Pesa withdrawal** wording (now reopened), and any
  enforceable response times.
- **Account-transfer wording** — the legality/clarity of game-account transfer
  terms and the recall/recovery process.
- **Policy effective dates / change history / retention** — product + counsel
  approval; re-run settings-consistency tests after any fee/inspection change.

## Recording completion

Update `docs/page10-release-and-operator-checklist.md` and
`PENDING-ISSUES-2026-12-04.md` only when each item is **actually performed and
recorded** (operator, date, result). Until then these remain open P0/P1.

# Notifications Center — release and operator checklist

This document distinguishes implemented behavior, local/mocked tests, database checks and real-account delivery. Do not claim that a test against a mocked API proves that a buyer or seller received a production alert.

## Implemented behavior

- `/notifications` is a private, noindex inbox with 20-item pages through older history, account-wide exact unread/total counts, category and bounded-text search, a keyboard-accessible reader, read and delete actions, and a confirmation before clearing **all** read alerts (including older pages). Failed reads show an error and retry, never a false empty inbox. API replies are private/no-store.
- The signed-in header bell shows five recent alerts and a badge based on the **whole account**, not the preview. It refreshes on focus and shared notification events; mobile opens the full inbox. Reads and deletes only affect the authenticated recipient. A database outage shows an unavailable state rather than zero unread.
- The manager fetches a private preview while the page is open and visible (about every 30 seconds), seeds a baseline to suppress old-alert pop-up bursts, and shows one on-page toast for a newly detected unread alert. The inbox and bell refresh from the same account-scoped snapshot. Account switches reset the toast baseline; mismatched-account snapshot events are ignored.
- Optional native browser banners contain **fixed generic wording only**; URLs are validated before browser and service-worker navigation. Native banners may be visible on a shared device's lock screen; the on-page toast can show details when the site is open. There is **no background web push or closed-tab delivery**. Do not promise instant delivery: polling can be delayed, throttled, offline or disabled by browser permissions.
- The API validates page/filter/search/action inputs, scopes **every** lookup and write by verified `auth.getUser().id`, rejects cross-account IDs, uses bounded JSON bodies and requires the server-only service key for deletion. The service worker never bypasses authentication; its click target opens the private inbox under the current session.

## Database change and verification

`supabase/migrations/20261201103708_notifications_read_status_grant.sql` has been applied to Supabase project `fdnflvbknoopethbihns` as migration `20261201103708_notifications_read_status_grant`. It removes the `authenticated` table-wide UPDATE grant, gives that role UPDATE on `is_read` alone and adds pagination/unread-count indexes. Existing recipient-scoped SELECT and UPDATE RLS policies remain in force. A post-migration read-only check confirmed `authenticated` has no table UPDATE/INSERT/DELETE and cannot UPDATE `message` or `recipient_id`; it **can** UPDATE `is_read`. Existing notification rows were untouched (211 rows before and after). Do not reapply or edit the executed migration.

## Automated evidence (local build / synthetic accounts)

- Local validation passed: `npm run typecheck`, `npm run lint -- --no-cache`, **29/29** `npm test`, production-mode `npm run build` (using placeholder Supabase configuration and mocked font responses), **106/106** desktop/mobile `npm run test:e2e` and **4/4** focused `--grep='Notifications Center'` browser cases.
- The notification tests exercise guest API denials, more-than-50 history, unread counts, search and filters, keyboard focus, safe/unsafe action URLs, read/delete/bulk actions and failure states with a **mock API**. A local-only synthetic browser session exercises the bell, five-item preview, mismatched-account event rejection and visible-tab toast. Unit tests cover API recipient guards, repeat reads, fixed generic native text and service-worker URL validation. No fake session is used against a deployed site.
- CI/guest tests and database grant inspection do **not** establish real notification insertion/delivery to a controlled account. Do not write test notifications into an unrelated customer's production inbox.

## Required controlled-account acceptance test (not yet performed)

1. With operator-approved buyer/seller test accounts A and B, create an innocuous alert for A through an existing approved workflow (for example, a non-financial support reply in staging). Record only generated test IDs, timestamps and results in an authorized private ticket, not passwords, case text or payment data.
2. Sign in as A: verify the bell count, five-item preview and older-page traversal; open the ID deep link, mark it read, then check the bell and unread filter. On a controlled test-only alert, check individual delete and clear-read behavior, including an older page. Check both desktop and mobile, keyboard Escape/focus, loading, failure/retry and light/dark legibility.
3. Sign in as B: the A alert must not appear in inbox, preview, counts, `GET ?id=…`, `PATCH {id:…}` or `DELETE ?id=…`. Those ID-based requests should return 404. After signing out A, revisit the inbox to confirm there is no leftover reader/toast. Run direct database privilege tests only in an authorized isolated test environment.
4. While A's tab is visible, trigger a **new** innocuous test alert and allow up to one poll interval plus network latency. Confirm toast, bell and inbox update once; old alerts should not pop up on initial visit. Repeat with browser notifications allowed and confirm the native banner is generic, the click opens A's private inbox, and closing the tab does **not** deliver background push. Check browser denied/unsupported states.
5. Verify the producer's insert succeeded and compare the alert with its source-of-truth workflow. A support case status, order record or provider receipt—not a notification—governs any financial or support decision. Monitor notification 401/404/503 and producer insert failures without logging private message bodies. Escalate any mismatched recipient or exposed native content immediately.

Until steps 1–5 are recorded on controlled accounts, **production delivery and end-to-end ownership behavior remain unverified**, regardless of automated test results or a READY deployment.

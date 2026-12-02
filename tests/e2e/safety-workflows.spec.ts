import { expect, test, type Page } from "@playwright/test";

const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const JSON_HEADERS = { "Content-Type": "application/json" };

async function mockBrowserAccount(page: Page, accountId: string) {
  // Synthetic local-only browser session: NEVER use against a live deployment.
  const now = Math.floor(Date.now() / 1000);
  const user = { id: accountId, email: "synthetic@example.invalid", aud: "authenticated",
    app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {},
    created_at: new Date().toISOString() };
  const token = `${Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify({ sub: accountId, aud: "authenticated", role: "authenticated", exp: now + 3600 })).toString("base64url")}.not-a-real-signature`;
  const cookie = `base64-${Buffer.from(JSON.stringify({
    access_token: token, token_type: "bearer", expires_at: now + 3600,
    expires_in: 3600, refresh_token: "synthetic-test-token", user,
  })).toString("base64url")}`;
  await page.addInitScript((value) => {
    document.cookie = `sb-placeholder-project-auth-token=${value}; Path=/; SameSite=Lax`;
  }, cookie);
  await page.route(/\/auth\/v1\/user(?:\?.*)?$/, (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify(user),
  }));
  await page.route(/\/rest\/v1\/rpc\/get_my_profile(?:\?.*)?$/, (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify([{ id: accountId, role: "seller", username: "sample_seller" }]),
  }));
}

test("unconfigured local news and sitemap fail visibly rather than serving a partial index", async ({ page }) => {
  const externalLive = Boolean(process.env.PLAYWRIGHT_BASE_URL &&
    !["localhost", "127.0.0.1"].includes(new URL(process.env.PLAYWRIGHT_BASE_URL).hostname));
  test.skip(externalLive || Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && !process.env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder") &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY), "Only applies to a local build without live Supabase credentials");
  const news = await page.goto("/news");
  expect(news?.status()).toBeGreaterThanOrEqual(500);
  await expect(page.getByRole("heading", { name: "News and guides are temporarily unavailable" })).toBeVisible();
  await expect(page.getByText("No articles yet")).toHaveCount(0);
  const sitemap = await page.request.get("/sitemap.xml");
  expect(sitemap.status()).toBeGreaterThanOrEqual(500);
});

test("public lookup distinguishes truncated, unavailable, and no-match results", async ({ page }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL), "Local mock-only acceptance, not a live-data probe");
  const publicSummary = "Moderation independently checked transaction evidence for this incident.";
  await page.route(/\/api\/scammers\?/, async (route) => {
    const value = new URL(route.request().url()).searchParams.get("q");
    const reply = (status: number, body: object) => route.fulfill({ status, headers: JSON_HEADERS, body: JSON.stringify(body) });
    if (value === "@handle_test") {
      return reply(200, { total: 14, limited: true, scammers: Array.from({ length: 10 }, (_, i) => ({
        id: id(i + 1), phone_number: "254712***678", username_alias: "handle_test",
        platform_source: "WhatsApp", incident_summary: publicSummary,
        verified_status: "verified", created_at: "2026-11-20T10:00:00Z",
      })) });
    }
    if (value === "0712345678") return reply(503, { error: "Lookup is temporarily unavailable. Do not treat this as a clean result." });
    return reply(200, { total: 0, limited: false, scammers: [] });
  });
  const response = await page.goto("/scammer-check");
  expect(response?.status()).toBe(200);
  const lookup = page.getByRole("textbox", { name: "Phone number or username to look up" });
  const submit = page.getByRole("button", { name: "Run Lookup" });
  await lookup.fill("@handle_test");
  await submit.click();
  await expect(page.getByRole("heading", { name: "14 Reviewed Incident Reports Matched" })).toBeVisible();
  await expect(page.getByText(/Showing 10 most recent matches/)).toBeVisible();
  await expect(page.getByText(publicSummary).first()).toBeVisible();
  await lookup.fill("0712345678");
  await expect(page.getByRole("heading", { name: /Reviewed Incident Reports Matched/ })).toHaveCount(0);
  await submit.click();
  await expect(page.getByRole("alert").getByText(/Do not treat this as a clean result/)).toBeVisible();
  await expect(page.getByText(/No Reports on File/)).toHaveCount(0);
  await lookup.fill("@quiet_seller");
  await submit.click();
  await expect(page.getByRole("heading", { name: /No Reports on File.*Not a Safety Guarantee/ })).toBeVisible();
});

test("guest invite page only presents a verified inviter and never treats a failed capture as a join", async ({ page }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL), "Local mock-only acceptance, not a live-data probe");
  await page.route(/\/api\/settings\/public$/, (route) => route.fulfill({
    status: 200, headers: JSON_HEADERS, body: JSON.stringify({ escrowInspectionHours: null }),
  }));
  await page.route(/\/api\/invite\/capture$/, (route) => {
    const code = route.request().postDataJSON()?.code;
    return route.fulfill({
      status: code === "inv_valid" ? 200 : 404, headers: JSON_HEADERS,
      body: JSON.stringify(code === "inv_valid"
        ? { valid: true, inviterName: "checked_seller", isEmailInvite: true }
        : { error: "This invite is invalid, already used, or expired." }),
    });
  });
  await page.goto("/invite?ref=inv_valid");
  await expect(page.getByText(/Invited by/)).toContainText("@checked_seller");
  await expect(page.getByText(/Policy-defined inspection:/)).toBeVisible();
  await expect(page.getByRole("link", { name: /Accept Invitation & Register/ })).toHaveAttribute("href", "/register?ref=inv_valid");
  await page.goto("/invite?ref=inv_bad");
  await expect(page.getByRole("alert").getByText(/invalid, already used, or expired/)).toBeVisible();
  await expect(page.getByRole("link", { name: /Accept Invitation & Register/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Register without an invitation" })).toBeVisible();
});

test("register never reuses a verified inviter after the referral query changes", async ({ page }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL), "Local mock-only acceptance, not a live-data probe");
  let respondToSecond: (() => void) | undefined;
  await page.route(/\/api\/invite\/capture$/, async (route) => {
    const code = route.request().postDataJSON()?.code;
    if (code === "inv_beta") await new Promise<void>((resolve) => { respondToSecond = resolve; });
    return route.fulfill({ status: code === "inv_alpha" ? 200 : 404, headers: JSON_HEADERS,
      body: JSON.stringify(code === "inv_alpha"
        ? { valid: true, inviterName: "first_seller" }
        : { error: "This invite is invalid, already used, or expired." }) });
  });
  await page.goto("/register?ref=inv_alpha");
  await expect(page.getByText(/Invited by/)).toContainText("@first_seller");
  await page.evaluate(() => window.history.pushState({}, "", "/register?ref=inv_beta"));
  await expect(page.getByText("Verifying invitation…")).toBeVisible();
  await expect(page.getByText(/Invited by/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create Account" })).toBeDisabled();
  await expect.poll(() => Boolean(respondToSecond)).toBe(true);
  respondToSecond?.();
  await expect(page.getByRole("alert").getByText(/invalid, already used, or expired/)).toBeVisible();
});

test("email delivery failure does not inflate invite counts or claim the email was sent", async ({ page }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL), "Synthetic browser auth must only run on the local test build");
  await mockBrowserAccount(page, "11111111-2222-4333-8444-555555555555");
  await page.route(/\/api\/invite\/claim$/, (route) => route.fulfill({
    status: 200, headers: JSON_HEADERS, body: JSON.stringify({ status: "none" }),
  }));
  let delivery: "unavailable" | "unconfirmed" | "invalid_success" | "email" = "unavailable";
  await page.route(/\/api\/invite$/, (route) => {
    const isSend = route.request().method() === "POST";
    const status = isSend && ["unavailable", "unconfirmed"].includes(delivery) ? 503 : 200;
    const body = isSend
      ? delivery === "email" || delivery === "invalid_success"
        ? { success: delivery === "email", delivery: "email", message: "Invitation dispatched. A verified join is counted later." }
        : { success: false, delivery, inviteUrl: "https://www.efootballmarket.co.ke/invite?ref=sample_seller",
          message: delivery === "unconfirmed" ? "Email provider accepted, but the receipt could not be recorded. Check before retrying." :
            "Email delivery could not be confirmed. Share your link directly instead." }
      : { username: "sample_seller", sent: 2, joined: 1 };
    return route.fulfill({ status, headers: JSON_HEADERS, body: JSON.stringify(body) });
  });
  await page.goto("/invite");
  await expect(page.getByText(/2 email invitations sent · 1 verified joins/)).toBeVisible();
  await page.getByLabel("Friend's Email Address").fill("friend@example.com");
  const send = page.getByRole("button", { name: "Dispatch Invitation Email" });
  await send.click();
  await expect(page.getByRole("alert").getByText(/Email delivery could not be confirmed/)).toBeVisible();
  await expect(page.getByText(/2 email invitations sent · 1 verified joins/)).toBeVisible();
  delivery = "unconfirmed";
  await send.click();
  await expect(page.getByRole("alert").getByText(/receipt could not be recorded. Check before retrying/)).toBeVisible();
  await expect(page.getByText(/2 email invitations sent · 1 verified joins/)).toBeVisible();
  delivery = "invalid_success";
  await send.click();
  await expect(page.getByRole("alert").getByText(/Email dispatch could not be confirmed/)).toBeVisible();
  await expect(page.getByText(/2 email invitations sent · 1 verified joins/)).toBeVisible();
  delivery = "email";
  await send.click();
  await expect(page.getByText(/3 email invitations sent · 1 verified joins/)).toBeVisible();
});

test("seller updates a needs-info Trust Check rather than creating another request", async ({ page }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL), "Synthetic browser auth must only run on the local test build");
  await mockBrowserAccount(page, "11111111-2222-4333-8444-555555555555");
  let status = "needs_info";
  let postBody: Record<string, unknown> | null = null;
  await page.route(/\/api\/seller-verification$/, (route) => {
    if (route.request().method() === "POST") {
      postBody = route.request().postDataJSON();
      status = "pending";
      return route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ success: true, resubmitted: true }) });
    }
    return route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({
      profile: { username: "sample_seller", phone_number: "+254712345678", is_efm_trust_verified: false },
      requests: [{ id: id(9), game_display_name: "Test Dream Team", game_platform: "android",
        seller_note: "Available in the evenings", admin_note: "Please show a live in-game screen", status,
        created_at: "2026-11-20T10:00:00Z" }],
    }) });
  });
  const response = await page.goto("/seller/verification");
  expect(response?.status()).toBe(200);
  await expect(page.getByText("One more detail needed").first()).toBeVisible();
  await expect(page.getByLabel("In-game display name")).toHaveValue("Test Dream Team");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Update existing request" }).click();
  await expect(page.getByText("In the queue", { exact: true })).toBeVisible();
  expect(postBody).toMatchObject({ gameDisplayName: "Test Dream Team", platform: "android", agreesToLiveCheck: true });
  expect(JSON.stringify(postBody)).not.toMatch(/password|otp|recovery.?code/i);
  await expect(page.getByRole("button", { name: "Update existing request" })).toHaveCount(0);
});

test("earlier tournament M-Pesa attempts cannot trigger a new payment", async ({ page }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL), "Synthetic browser auth must only run on the local test build");
  const userId = id(300);
  await mockBrowserAccount(page, userId);
  await page.route(/\/rest\/v1\/rpc\/get_my_profile(?:\?.*)?$/, (route) => route.fulfill({
    status: 200, headers: JSON_HEADERS, body: JSON.stringify([{ id: userId, role: "seller", username: "player", available_balance: 1000, phone_number: "+254712345678" }]),
  }));
  let paymentPosts = 0;
  let registrationPosts = 0;
  let tournamentStatus = "registration_open";
  await page.route(/\/api\/tournaments\/stkpush$/, (route) => { paymentPosts++; return route.fulfill({ status: 500 }); });
  await page.route(/\/api\/tournaments\/payment-status\?/, (route) => route.fulfill({
    status: 200, headers: JSON_HEADERS, body: JSON.stringify({ status: "pending", hasPriorAttempt: true, needsReconciliation: true, checkoutRequestId: "CHK-OLD", resultDesc: "Do not pay again; contact support." }),
  }));
  await page.route(/\/api\/tournaments(?:\?.*)?$/, (route) => {
    if (route.request().method() === "POST") { registrationPosts++; return route.fulfill({ status: 500 }); }
    return route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ tournaments: [{
      id: id(301), title: "Synthetic Cup", tournament_type: "cup", entry_fee_kes: 500,
      prize_pool_kes: 1000, status: tournamentStatus, max_players: 8, registered_count: 0, participants: [],
    }] }) });
  });
  await page.goto(`/tournaments/register?id=${id(301)}`);
  await expect(page.getByText("New M-Pesa prompts are paused")).toBeVisible();
  await expect(page.getByRole("button", { name: "Resume Status Check" })).toBeVisible();
  await page.getByLabel("eFootball Mobile Friend ID").fill("friend-123");
  await page.getByRole("button", { name: /Pay KES 500 from Balance/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "An earlier tournament payment" })).toContainText("Do not pay again");
  expect(registrationPosts).toBe(0);
  expect(paymentPosts).toBe(0);
  await page.getByRole("button", { name: "Resume Status Check" }).click();
  await expect(page.getByRole("heading", { name: "Earlier M-Pesa payment" })).toBeVisible();
  await expect(page.getByText("No new prompt has been sent.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Check Payment Status" }).click();
  await expect(page.getByText("Do not pay again; contact support.")).toBeVisible();
  expect(paymentPosts).toBe(0);
  tournamentStatus = "in_progress";
  await page.reload();
  await expect(page.getByRole("heading", { name: "Registration Is Closed" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Message Tournament Desk" })).toBeVisible();
  await page.getByRole("button", { name: "Resume Status Check" }).click();
  await expect(page.getByRole("heading", { name: "Earlier M-Pesa payment" })).toBeVisible();
  expect(paymentPosts).toBe(0);
});

test("insufficient tournament balance cannot look like an available payment", async ({ page }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL), "Synthetic browser auth must only run on the local test build");
  const userId = id(310);
  await mockBrowserAccount(page, userId);
  await page.route(/\/rest\/v1\/rpc\/get_my_profile(?:\?.*)?$/, (route) => route.fulfill({
    status: 200, headers: JSON_HEADERS, body: JSON.stringify([{ id: userId, role: "seller", username: "player", available_balance: 0, phone_number: "+254712345678" }]),
  }));
  let posts = 0;
  await page.route(/\/api\/tournaments\/payment-status\?/, (route) => route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ status: "none" }) }));
  await page.route(/\/api\/tournaments(?:\?.*)?$/, (route) => {
    if (route.request().method() === "POST") { posts++; return route.fulfill({ status: 500 }); }
    return route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ tournaments: [{
      id: id(311), title: "Paid Cup", tournament_type: "cup", entry_fee_kes: 20,
      prize_pool_kes: 30, status: "registration_open", max_players: 8, registered_count: 0, participants: [],
    }, {
      id: id(312), title: "Free Cup", tournament_type: "cup", entry_fee_kes: 0,
      prize_pool_kes: 0, status: "registration_open", max_players: 8, registered_count: 0, participants: [],
    }] }) });
  });
  await page.goto(`/tournaments/register?id=${id(311)}`);
  await expect(page.getByText("KES 0 available")).toBeVisible();
  await expect(page.getByText("Insufficient account balance. No M-Pesa prompt will be sent.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay KES 20 from Balance & Join" })).toBeDisabled();
  await page.getByLabel("Switch Tournament:").selectOption(id(312));
  await expect(page.getByRole("button", { name: "Confirm Free Registration" })).toBeEnabled();
  expect(posts).toBe(0);
});

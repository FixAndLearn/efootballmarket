import { expect, test, type Page } from "@playwright/test";

async function visit(page: Page, path = "/") {
  const response = await page.goto(path, { waitUntil: "load" });
  expect(response?.status()).toBe(200);
  await expect(page.locator("header").getByRole("button", { name: "Open menu" })).toBeVisible();
}

async function scrollTo(page: Page, top: number) {
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), top);
  return page.evaluate(() => window.scrollY);
}

test.beforeEach(async ({ page }) => {
  // Keep the cookie banner from obscuring the bottom navigation in local UI tests.
  await page.addInitScript(() => {
    localStorage.setItem("efootball_cookie_consent", JSON.stringify({
      necessary: true, analytics: false, advertising: false,
      timestamp: new Date().toISOString(),
    }));
  });
});

test("scrolled mobile page opens a viewport sheet and restores position and focus", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "Mobile viewport acceptance");
  await visit(page);
  const bottom = page.getByRole("navigation", { name: "Mobile Bottom Navigation" });
  const trigger = bottom.getByRole("button", { name: "Open menu" });
  await expect(bottom.getByRole("link", { name: "Check" })).toBeVisible();
  await expect(bottom.getByRole("link", { name: "Blog" })).toHaveCount(0);
  const originalScroll = await scrollTo(page, 1200);
  expect(originalScroll).toBeGreaterThan(900);

  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Site menu" });
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(dialog.getByRole("link", { name: "Blog & Guides" })).toHaveAttribute("href", "/news");
  const close = dialog.getByRole("button", { name: "Close menu", exact: true });
  await expect(close).toBeFocused();
  const geometry = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      top: rect.top, bottom: rect.bottom,
      viewportHeight: window.innerHeight,
      coversBottomBar: Boolean(document.elementFromPoint(window.innerWidth / 2, window.innerHeight - 4)?.closest("#mobile-site-menu")),
      lockedTop: document.body.style.top,
      headerInert: document.querySelector("header")?.inert,
      bottomInert: document.querySelector<HTMLElement>('[aria-label="Mobile Bottom Navigation"]')?.inert,
    };
  });
  expect(geometry.top).toBe(0);
  expect(geometry.bottom).toBe(geometry.viewportHeight);
  expect(geometry.coversBottomBar).toBe(true);
  expect(geometry.lockedTop).toBe(`-${originalScroll}px`);
  expect(geometry.headerInert).toBe(true);
  expect(geometry.bottomInert).toBe(true);

  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Back to page" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(originalScroll);
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => ({
    bodyPosition: document.body.style.position,
    htmlOverflow: document.documentElement.style.overflow,
    headerInert: document.querySelector("header")?.inert,
  }))).toEqual({ bodyPosition: "", htmlOverflow: "", headerInert: false });
});

test("short mobile viewport scrolls menu contents without hiding Close", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "Mobile viewport acceptance");
  await page.setViewportSize({ width: 320, height: 480 });
  await visit(page);
  const originalScroll = await scrollTo(page, 900);
  expect(originalScroll).toBeGreaterThan(500);
  const trigger = page.getByRole("navigation", { name: "Mobile Bottom Navigation" })
    .getByRole("button", { name: "Open menu" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Site menu" });
  const scroller = dialog.getByTestId("mobile-site-menu-scroll");
  expect(await scroller.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await scroller.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  const lastLink = await dialog.getByRole("link", { name: "Support & Contact" }).boundingBox();
  expect(lastLink).not.toBeNull();
  expect(lastLink!.y + lastLink!.height).toBeLessThanOrEqual(480);
  const close = dialog.getByRole("button", { name: "Close menu", exact: true });
  const closeBox = await close.boundingBox();
  expect(closeBox).not.toBeNull();
  expect(closeBox!.y).toBeLessThan(60);
  const back = dialog.getByRole("button", { name: "Back to page" });
  const backBox = await back.boundingBox();
  expect(backBox).not.toBeNull();
  expect(backBox!.y + backBox!.height).toBeLessThanOrEqual(480);
  await back.click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(originalScroll);
  await expect(trigger).toBeFocused();
});

test("menu takes priority over help and browsing from it unlocks the page", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "Mobile viewport acceptance");
  await visit(page);
  const help = page.getByRole("button", { name: "Open Services and Help Desk" });
  await help.click();
  await expect(page.getByRole("dialog", { name: "Services and Support Desk" })).toBeVisible();
  await scrollTo(page, 1200);
  await page.getByRole("navigation", { name: "Mobile Bottom Navigation" })
    .getByRole("button", { name: "Open menu" }).click();
  const dialog = page.getByRole("dialog", { name: "Site menu" });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Services and Support Desk" })).toHaveCount(0);
  await dialog.getByRole("link", { name: "Browse Market" }).click();
  await expect(page).toHaveURL(/\/browse$/);
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  expect(await page.evaluate(() => document.body.style.position)).toBe("");
  await expect(help).toBeVisible();
  await help.click();
  await expect(page.getByRole("dialog", { name: "Services and Support Desk" })).toBeVisible();
});

test("header opens the menu on scrolled tablet pages without a bottom bar", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "Tablet viewport acceptance");
  await page.setViewportSize({ width: 820, height: 900 });
  await visit(page, "/tournaments/host");
  // This client page adds a guest sign-in callout after auth resolves. Wait for
  // it before capturing the scroll coordinate so the page height is stable.
  await expect(page.getByText("Sign in or register to host and moderate your tournament.")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Mobile Bottom Navigation" })).toHaveCount(0);
  const originalScroll = await scrollTo(page, 650);
  expect(originalScroll).toBeGreaterThan(400);
  const contentTop = await page.locator("main").evaluate((element) => element.getBoundingClientRect().top);
  const trigger = page.locator("header").getByRole("button", { name: "Open menu" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Site menu" });
  expect(await page.locator("main").evaluate((element) => element.getBoundingClientRect().top))
    .toBe(contentTop);
  const panel = dialog.locator("section");
  const panelBox = await panel.boundingBox();
  expect(panelBox).not.toBeNull();
  expect(panelBox!.width).toBeLessThanOrEqual(440);
  expect(panelBox!.x + panelBox!.width).toBe(820);
  await page.mouse.click(80, 250); // backdrop, not the panel
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(originalScroll);
  await expect(trigger).toBeFocused();

  await trigger.click();
  await page.setViewportSize({ width: 1280, height: 900 });
  // CSS hides the panel at lg before React processes the media-query change;
  // wait for DOM removal and the effect cleanup, not just a hidden role.
  await expect(page.locator("#mobile-site-menu")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => ({
    bodyPosition: document.body.style.position,
    htmlOverflow: document.documentElement.style.overflow,
  }))).toEqual({ bodyPosition: "", htmlOverflow: "" });
});

test("signed-in shortcuts remain usable in a short menu", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium" || Boolean(process.env.PLAYWRIGHT_BASE_URL),
    "Synthetic auth is only valid on the local mobile test build");
  const userId = "11111111-2222-4333-8444-555555555555";
  const now = Math.floor(Date.now() / 1000);
  const user = { id: userId, email: "synthetic@example.invalid", aud: "authenticated",
    app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {},
    created_at: new Date().toISOString() };
  const token = `${Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify({ sub: userId, aud: "authenticated", role: "authenticated", exp: now + 3600 })).toString("base64url")}.not-a-real-signature`;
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
    body: JSON.stringify([{ id: userId, role: "seller", username: "sample_seller" }]),
  }));
  await page.setViewportSize({ width: 320, height: 480 });
  await visit(page);
  await page.getByRole("navigation", { name: "Mobile Bottom Navigation" })
    .getByRole("button", { name: "Open menu" }).click();
  const dialog = page.getByRole("dialog", { name: "Site menu" });
  await expect(dialog.getByText("sample_seller", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("link", { name: "My Orders" })).toHaveAttribute("href", "/dashboard/buyer");
  await expect(dialog.getByRole("link", { name: "Selling Hub" })).toHaveAttribute("href", "/dashboard/seller");
  await expect(dialog.getByRole("button", { name: "Log Out" })).toBeVisible();
  await dialog.getByTestId("mobile-site-menu-scroll")
    .evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(dialog.getByRole("button", { name: "Close menu", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("long pages without a bottom bar provide a thumb-reachable menu and retain the scroll position", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "Mobile viewport acceptance");
  await page.setViewportSize({ width: 390, height: 650 });
  await visit(page, "/tournaments/host");
  await expect(page.getByText("Sign in or register to host and moderate your tournament.")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Mobile Bottom Navigation" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open menu" })).toHaveCount(1);
  const originalScroll = await scrollTo(page, 650);
  expect(originalScroll).toBeGreaterThan(240);
  const shortcut = page.getByRole("button", { name: "Open menu" }).last();
  await expect(shortcut).toBeVisible();
  await expect(shortcut).toHaveAttribute("aria-expanded", "false");
  const box = await shortcut.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y + box!.height).toBeLessThanOrEqual(650);
  await shortcut.click();
  const dialog = page.getByRole("dialog", { name: "Site menu" });
  await expect(dialog).toBeVisible();
  await expect(shortcut).toHaveAttribute("aria-expanded", "true");
  const panel = dialog.getByTestId("mobile-site-menu-scroll");
  await panel.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(dialog.getByRole("button", { name: "Back to page" })).toBeVisible();
  await dialog.getByRole("button", { name: "Back to page" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(originalScroll);
  await expect(shortcut).toBeFocused();
  await expect(shortcut).toHaveAttribute("aria-expanded", "false");
  await shortcut.click();
  await dialog.getByRole("link", { name: "Browse Market" }).click();
  await expect(page).toHaveURL(/\/browse$/);
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.position)).toBe("");
});

test("mobile header menu opens in the viewport without scrolling the page", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "Mobile viewport acceptance");
  await page.setViewportSize({ width: 360, height: 640 });
  await visit(page, "/tournaments/host");
  await expect(page.getByText("Sign in or register to host and moderate your tournament.")).toBeVisible();
  const originalScroll = await scrollTo(page, 650);
  expect(originalScroll).toBeGreaterThan(240);
  const trigger = page.locator("header").getByRole("button", { name: "Open menu" });
  const rect = await trigger.boundingBox();
  expect(rect).not.toBeNull();
  expect(rect!.y).toBeGreaterThanOrEqual(0);
  expect(rect!.y + rect!.height).toBeLessThan(100);
  // Click the visible coordinates directly: Playwright must not scroll the
  // header into view before we test the real scrolled-page interaction.
  await page.mouse.click(rect!.x + rect!.width / 2, rect!.y + rect!.height / 2);
  const dialog = page.getByRole("dialog", { name: "Site menu" });
  await expect(dialog).toBeVisible();
  const geometry = await dialog.evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return { top, bottom, viewport: window.innerHeight };
  });
  expect(geometry.top).toBe(0);
  expect(geometry.bottom).toBe(geometry.viewport);
  await dialog.getByRole("button", { name: "Back to page" }).click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(originalScroll);
  await expect(trigger).toBeFocused();
});

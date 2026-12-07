import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

type ThemeMode = "light" | "dark";

const PUBLIC_ROUTES = [
  { path: "/", name: "home" },
  { path: "/browse", name: "browse" },
  { path: "/news", name: "news" },
  { path: "/tournaments", name: "tournaments" },
  { path: "/tournaments/host", name: "tournaments-host" },
  { path: "/tournaments/register", name: "tournaments-register" },
  { path: "/wanted", name: "wanted" },
  { path: "/pricing", name: "pricing" },
  { path: "/contact", name: "contact" },
  { path: "/scammer-check", name: "scammer-check" },
  { path: "/compare", name: "compare" },
  { path: "/about", name: "about" },
  { path: "/invite", name: "invite" },
  { path: "/privacy", name: "privacy" },
  { path: "/terms", name: "terms" },
  { path: "/escrow-guarantee", name: "escrow-guarantee" },
  { path: "/dispute-policy", name: "dispute-policy" },
  { path: "/policies", name: "policies" },
  { path: "/seller/guidelines", name: "seller-guidelines" },
  { path: "/fraud-prevention", name: "fraud-prevention" },
  { path: "/login", name: "login" },
  { path: "/register", name: "register" },
];

async function applyThemeBeforeLoad(page: Page, theme: ThemeMode) {
  await page.emulateMedia({ colorScheme: theme });
  await page.addInitScript((selectedTheme) => {
    try {
      localStorage.setItem("efm_theme_mode", selectedTheme);
      localStorage.setItem(
        "efootball_cookie_consent",
        JSON.stringify({
          necessary: true,
          analytics: false,
          advertising: false,
          timestamp: new Date().toISOString(),
        })
      );
      if (document.documentElement) {
        document.documentElement.setAttribute("data-theme", selectedTheme);
      }
    } catch {
      // ignore storage errors
    }
  }, theme);
}

async function auditContrastAndLayout(page: Page) {
  return page.evaluate(() => {
    const parseColor = (raw: string): [number, number, number, number] | null => {
      const m = raw.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
      if (!m) return null;
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
    };

    const blendOver = (
      fg: [number, number, number, number],
      bg: [number, number, number, number]
    ): [number, number, number, number] => {
      const a = fg[3];
      return [
        fg[0] * a + bg[0] * (1 - a),
        fg[1] * a + bg[1] * (1 - a),
        fg[2] * a + bg[2] * (1 - a),
        1,
      ];
    };

    const relLuminance = ([r, g, b]: [number, number, number]) => {
      const toLinear = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    };

    const contrastRatio = (c1: [number, number, number], c2: [number, number, number]) => {
      const l1 = relLuminance(c1);
      const l2 = relLuminance(c2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const getEffectiveBg = (el: Element): [number, number, number] => {
      const layers: Array<[number, number, number, number]> = [];
      let cur: Element | null = el;
      while (cur) {
        const bg = parseColor(getComputedStyle(cur).backgroundColor);
        if (bg && bg[3] > 0.01) {
          layers.unshift(bg);
          if (bg[3] >= 0.99) break;
        }
        cur = cur.parentElement;
      }
      const rootTheme = document.documentElement.getAttribute("data-theme");
      let acc: [number, number, number, number] =
        rootTheme === "dark" ? [8, 12, 18, 1] : [255, 255, 255, 1];
      for (const layer of layers) {
        acc = blendOver(layer, acc);
      }
      return [acc[0], acc[1], acc[2]];
    };

    const horizontalOverflow =
      document.documentElement.scrollWidth - window.innerWidth;

    const brokenImages: string[] = [];
    for (const img of Array.from(document.querySelectorAll("img"))) {
      const style = getComputedStyle(img);
      if (style.display === "none" || style.visibility === "hidden") continue;
      if (img.loading === "lazy" && img.getBoundingClientRect().top > window.innerHeight && !img.complete) {
        continue;
      }
      if (!img.complete || img.naturalWidth === 0) {
        brokenImages.push(img.getAttribute("src") || "(unnamed img)");
      }
    }

    const lowContrastSamples: Array<{
      tag: string;
      text: string;
      ratio: number;
      required: number;
    }> = [];

    const nodes = Array.from(
      document.querySelectorAll("main h1, main h2, main h3, main p, article h1, article h2, article p")
    ).slice(0, 36);

    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      if (rect.width <= 2 || rect.height <= 2) continue;
      const cs = getComputedStyle(node);
      if (
        cs.visibility === "hidden" ||
        Number(cs.opacity) < 0.5 ||
        cs.clip === "rect(0px, 0px, 0px, 0px)" ||
        cs.webkitBackgroundClip === "text" ||
        cs.backgroundClip === "text"
      ) {
        continue;
      }
      // Skip text sitting over photo backgrounds
      if (node.closest('[style*="background-image"]') || node.closest("figure")) continue;

      const text = (node.textContent || "").trim();
      if (!text) continue;

      const fg = parseColor(cs.color);
      if (!fg) continue;
      const bg = getEffectiveBg(node);
      const fgOpaque = fg[3] < 0.99 ? blendOver(fg, [...bg, 1]) : [fg[0], fg[1], fg[2]];
      const ratio = contrastRatio([fgOpaque[0], fgOpaque[1], fgOpaque[2]], bg);

      const fontSize = parseFloat(cs.fontSize);
      const isBold = parseInt(cs.fontWeight, 10) >= 700;
      const isLarge = fontSize >= 24 || (isBold && fontSize >= 18.66);
      const required = isLarge ? 3.0 : 4.5;

      if (ratio < required) {
        lowContrastSamples.push({
          tag: node.tagName.toLowerCase(),
          text: text.slice(0, 60),
          ratio: Number(ratio.toFixed(2)),
          required,
        });
      }
    }

    return { horizontalOverflow, brokenImages, lowContrastSamples };
  });
}

async function gotoAuditRoute(
  page: Page,
  routePath: string,
  onBeforeWafRetry?: () => void
) {
  if (process.env.PLAYWRIGHT_BASE_URL) {
    await page.waitForTimeout(2600 + Math.floor(Math.random() * 900));
  }
  let res = await page.goto(routePath, { waitUntil: "load" });
  const wafCooldowns = [25000, 50000];
  for (const waitMs of wafCooldowns) {
    if (
      !process.env.PLAYWRIGHT_BASE_URL ||
      (res?.status() !== 403 && res?.status() !== 429)
    ) {
      break;
    }
    await page.waitForTimeout(waitMs);
    onBeforeWafRetry?.();
    res = await page.goto(routePath, { waitUntil: "load" });
  }
  return res;
}

for (const theme of ["light", "dark"] as ThemeMode[]) {
  test.describe(`Visual, Contrast & Asset Audit [${theme}]`, () => {
    for (const route of PUBLIC_ROUTES) {
      test(`${route.name} (${route.path}) renders cleanly with high contrast in ${theme} mode`, async ({
        page,
      }, testInfo) => {
        // Local CI uses placeholder Supabase credentials. The archive now
        // deliberately returns 5xx rather than claiming an empty/published
        // index when DB reads cannot be verified; audit it with a configured
        // data source or against an external deployment instead.
        const localTarget = !process.env.PLAYWRIGHT_BASE_URL ||
          ["localhost", "127.0.0.1"].includes(new URL(process.env.PLAYWRIGHT_BASE_URL).hostname);
        if (route.path === "/news" && localTarget &&
            (!process.env.NEXT_PUBLIC_SUPABASE_URL ||
             process.env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder") ||
             !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)) {
          test.skip(true, "News archive requires a configured Supabase source; no partial archive in placeholder CI");
        }
        if (process.env.PLAYWRIGHT_BASE_URL) {
          test.slow();
        }
        const failedSameOriginAssets: string[] = [];
        const consoleErrors: string[] = [];
        const consoleDiagnostics: string[] = [];

        await applyThemeBeforeLoad(page, theme);

        page.on("response", (res) => {
          const url = res.url();
          const status = res.status();
          if (status >= 400 && (url.includes("/images/") || url.includes("/videos/") || url.includes("/_next/static/"))) {
            failedSameOriginAssets.push(`${status} ${url}`);
          }
        });

        page.on("console", (msg) => {
          if (msg.type() === "error") {
            consoleDiagnostics.push(msg.text().slice(0, 600));
          }
        });

        page.on("pageerror", (err) => {
          const stackSummary = err.stack
            ? err.stack.split("\n").slice(0, 6).join(" | ")
            : "";
          consoleErrors.push(
            stackSummary ? `${err.message} [stack: ${stackSummary}]` : err.message
          );
        });

        const res = await gotoAuditRoute(page, route.path, () => {
          failedSameOriginAssets.length = 0;
          consoleErrors.length = 0;
          consoleDiagnostics.length = 0;
        });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(250);
        expect(res?.status(), `Unexpected status for ${route.path}`).toBeLessThan(400);

        const audit = await auditContrastAndLayout(page);
        expect(audit.horizontalOverflow, `Horizontal overflow on ${route.path} (${theme})`).toBeLessThanOrEqual(2);
        expect(failedSameOriginAssets, `Failed static assets on ${route.path}`).toEqual([]);
        expect(audit.brokenImages, `Broken <img> elements on ${route.path}`).toEqual([]);
        expect(
          consoleErrors,
          `Uncaught page errors on ${route.path}${consoleDiagnostics.length ? ` | console: ${consoleDiagnostics.join(" || ")}` : ""}`
        ).toEqual([]);
        expect(
          audit.lowContrastSamples,
          `WCAG contrast failures on ${route.path} (${theme})`
        ).toEqual([]);

        const screenshotDir = path.resolve(process.cwd(), "test-results", "screenshots");
        fs.mkdirSync(screenshotDir, { recursive: true });
        await page.screenshot({
          path: path.join(screenshotDir, `${route.name}-${testInfo.project.name}-${theme}.png`),
          fullPage: false,
        });
      });
    }
  });
}

test("Interactive upgrades — homepage, browse & wanted flows behave accurately", async ({ page }) => {
  if (process.env.PLAYWRIGHT_BASE_URL) {
    test.slow();
  }
  await applyThemeBeforeLoad(page, "light");

  // 0. Page 1 (/): Interactive Smart Query Parser + Escrow Breakdown Simulator
  const homeRes = await gotoAuditRoute(page, "/");
  expect(homeRes?.status(), "Unexpected status on /").toBeLessThan(400);
  await expect(page.locator("footer")).toBeVisible();
  await expect(page.locator('[data-search-hydrated="1"]').first()).toBeAttached({
    timeout: 15000,
  });
  const heroSearch = page.getByRole("combobox", { name: "Search squads by player, OVR, or coach" });
  await expect(heroSearch).toBeVisible();
  await heroSearch.fill("gullit ios under 3k 3200+ swap");
  await expect(page.getByText("Apply Smart Filters in Browse")).toBeVisible();
  await expect(page.getByText("<= KES 3,000")).toBeVisible();
  await expect(page.getByText("3200+ OVR", { exact: true }).first()).toBeVisible();
  await heroSearch.press("Escape");

  // Escrow walkthrough is collapsed behind progressive disclosure on the homepage — expand it first.
  const escrowWalkthroughToggle = page.getByText("Try the 30-second escrow walkthrough");
  await escrowWalkthroughToggle.scrollIntoViewIfNeeded();
  await escrowWalkthroughToggle.click();

  const step3Btn = page.getByRole("button", { name: /STEP 03/i });
  await step3Btn.scrollIntoViewIfNeeded();
  await step3Btn.click();
  await expect(page.getByText("24-Hour Inspection Window")).toBeVisible();

  const homeEscrowSim = page.locator("#home-escrow-sim-input");
  await homeEscrowSim.fill("20000");
  await expect(page.getByText("KES 15,600", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("KES 500", { exact: true }).first()).toBeVisible();

  await expect(page.getByRole("link", { name: "Unlinked ID" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /3-Tap Matchmaker/i }).first()).toBeVisible();

  const homeQuickPeekBtn = page.locator('button[aria-label^="Quick peek "]').first();
  if (await homeQuickPeekBtn.isVisible().catch(() => false)) {
    await homeQuickPeekBtn.click();
    await expect(page.locator("#quick-inspect-title")).toBeVisible();
    await page.getByRole("button", { name: "Close quick inspect" }).click();
    await expect(page.locator("#quick-inspect-title")).toHaveCount(0);
  }

  // Verify homepage Most Viewed sort, In Stock Now hot player filter, and desktop spotlight switcher
  const homeSortSelect = page.getByRole("combobox", { name: "Sort squads" });
  if (await homeSortSelect.isVisible().catch(() => false)) {
    await homeSortSelect.selectOption("views_desc");
    await expect(homeSortSelect).toHaveValue("views_desc");
  }

  const hotTagGroup = page.getByRole("group", { name: "Filter by live meta players and managers" });
  if (await hotTagGroup.isVisible().catch(() => false)) {
    const firstHotBtn = hotTagGroup.locator("button").first();
    await firstHotBtn.click();
    await expect(firstHotBtn).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: /^Clear /i }).click();
  }

  const spotlightBtn2 = page.locator('button[aria-label^="Spotlight 2:"]').first();
  if (await spotlightBtn2.isVisible().catch(() => false)) {
    await spotlightBtn2.click();
    await expect(spotlightBtn2).toHaveAttribute("aria-pressed", "true");
  }

  // 0b. Page 2 (/browse): Smart query parsing, new filter/sort, 3-Tap Matchmaker & Grid/Table URL sync
  const browseRes = await gotoAuditRoute(page, "/browse");
  expect(browseRes?.status(), "Unexpected status on /browse").toBeLessThan(400);
  await expect(page.getByRole("heading", { name: "Browse Squads", level: 1 })).toBeVisible();
  await expect(page.locator('[data-filters-hydrated="1"]').first()).toBeAttached({
    timeout: 15000,
  });

  // Test 3-Tap Matchmaker, Quick Peek Drawer & Spec Table toggle + URL state sync when listings exist
  const quickPeekBtn = page.locator('button[aria-label^="Quick peek "]').first();
  if (await quickPeekBtn.isVisible().catch(() => false)) {
    await quickPeekBtn.click();
    await expect(page.locator("#quick-inspect-title")).toBeVisible();
    await page.getByRole("button", { name: "Close quick inspect" }).click();
    await expect(page.locator("#quick-inspect-title")).toHaveCount(0);
  }

  const matchmakerBtn = page.getByRole("button", { name: /3-Tap Matchmaker/i });
  if (await matchmakerBtn.isVisible().catch(() => false)) {
    await matchmakerBtn.click();
    await expect(page.getByText("1. Device")).toBeVisible();
    await expect(page).toHaveURL(/matchmaker=1/);
    await page.getByRole("button", { name: "Table", exact: true }).click();
    await expect(page.locator("table thead")).toBeVisible();
    await expect(page).toHaveURL(/view=table/);
    await page.getByRole("button", { name: "Grid", exact: true }).click();
    await matchmakerBtn.click();
  }

  const deepMatchmakerRes = await gotoAuditRoute(page, "/browse?matchmaker=1&view=table");
  expect(deepMatchmakerRes?.status(), "Unexpected status on /browse?matchmaker=1&view=table").toBeLessThan(400);
  await expect(page.locator('[data-filters-hydrated="1"]').first()).toBeAttached({
    timeout: 15000,
  });
  if ((await page.locator("table thead").count()) > 0) {
    await expect(page.getByText("1. Device")).toBeVisible();
    await expect(page.locator("table thead")).toBeVisible();
  }

  const browseSearchInput = page.locator('input[placeholder*="ios under 3k"]:visible').first();
  await expect(browseSearchInput).toBeVisible();
  await browseSearchInput.fill("ios under 3k");
  await expect(browseSearchInput).toHaveValue("ios under 3k");
  if (process.env.PLAYWRIGHT_BASE_URL) {
    await page.waitForTimeout(2600);
  }
  await browseSearchInput.press("Enter");
  try {
    await expect(page).toHaveURL(/\/browse\?(?=.*platform=ios)(?=.*maxPrice=3000)/, {
      timeout: 15000,
    });
  } catch (err) {
    if (!process.env.PLAYWRIGHT_BASE_URL) throw err;
    // Live Vercel WAF rate-limit recovery on rapid client router.push RSC fetches
    await page.waitForTimeout(25000);
    await browseSearchInput.press("Enter");
    await expect(page).toHaveURL(/\/browse\?(?=.*platform=ios)(?=.*maxPrice=3000)/, {
      timeout: 15000,
    });
  }

  const konamiEpicsRes = await gotoAuditRoute(
    page,
    "/browse?konami=unlinked&sortBy=epics_desc"
  );
  expect(konamiEpicsRes?.status(), "Unexpected status on /browse?konami=unlinked&sortBy=epics_desc").toBeLessThan(400);
  await expect(page.getByText("Unlinked Konami ID").first()).toBeVisible();

  const invalidBrowseRes = await gotoAuditRoute(
    page,
    "/browse?platform=bogus&minCoins=abc&minPrice=5000&maxPrice=1000"
  );
  expect(invalidBrowseRes?.status(), "Unexpected status on malformed /browse query").toBeLessThan(400);
  await expect(page.getByText("Your minimum price is higher than your maximum")).toBeVisible();
  await expect(page.getByText("NaN+ Coins")).toHaveCount(0);

  // Verify pre-filled /wanted?post=1 bridge from /browse empty states
  const wantedPrefillRes = await gotoAuditRoute(
    page,
    "/wanted?post=1&platform=ios&maxPrice=3000&minStrength=3200&search=Gullit"
  );
  expect(wantedPrefillRes?.status(), "Unexpected status on pre-filled /wanted").toBeLessThan(400);
  await expect(page.getByRole("dialog", { name: "Post Desired Account Request" })).toBeVisible();
  await expect(
    page.getByPlaceholder("e.g. Looking for 3200+ OVR with Blitz Curler Son + Vieira")
  ).toHaveValue(/iOS.*3200\+ OVR.*Gullit.*3,000/);
});

test("Interactive upgrades — Page 10 guest auth, validation and recovery failures", async ({ page }) => {
  test.slow();
  await applyThemeBeforeLoad(page, "light");

  const loginRes = await gotoAuditRoute(page, "/login?redirect=%2F%2Fevil.example");
  expect(loginRes?.status()).toBeLessThan(400);
  await expect(page.getByRole("heading", { name: "Sign in to eFootballMarket" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create Account" }))
    .toHaveAttribute("href", "/register?redirect=%2Fdashboard%2Fbuyer");
  await page.getByRole("button", { name: "OTP Code" }).click();
  await expect(page.getByRole("button", { name: "Send 8-Digit Code" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Account Email Address" })).toBeVisible();

  const registerRes = await gotoAuditRoute(page, "/register");
  expect(registerRes?.status()).toBeLessThan(400);
  const googleSignup = page.getByRole("button", { name: "Sign up with Google" });
  await expect(googleSignup).toBeDisabled();
  const consent = page.locator('form input[type="checkbox"]');
  await consent.nth(0).check();
  await consent.nth(1).check();
  await expect(googleSignup).toBeEnabled();
  // Exercise both consent API responses without starting OAuth or creating a user.
  const invalidConsent = await page.request.post("/api/auth/google-consent", {
    data: { termsAccepted: true, ageConfirmed: false },
    headers: { Origin: new URL(page.url()).origin },
  });
  expect(invalidConsent.status()).toBe(400);
  expect(invalidConsent.headers()["set-cookie"]).toBeUndefined();
  const acceptedConsent = await page.request.post("/api/auth/google-consent", {
    data: { termsAccepted: true, ageConfirmed: true },
    headers: { Origin: new URL(page.url()).origin },
  });
  expect(acceptedConsent.status()).toBe(200);
  expect(acceptedConsent.headers()["set-cookie"]).toContain("HttpOnly");
  const crossSiteLogout = await page.request.post("/api/auth/end-local-session", {
    headers: { Origin: "https://untrusted.example" },
  });
  expect(crossSiteLogout.status()).toBe(403);
  const fallbackLogout = await page.request.post("/api/auth/end-local-session", {
    headers: { Origin: new URL(page.url()).origin },
  });
  expect(fallbackLogout.status()).toBe(200);
  expect(fallbackLogout.headers()["cache-control"]).toContain("no-store");
  expect(fallbackLogout.headers()["set-cookie"]).toContain("efm_google_signup_consent=");
  await page.getByRole("textbox", { name: "Full Name" }).fill("Audit Tester");
  await page.getByRole("textbox", { name: "Username" }).fill("audit-trader");
  await page.getByRole("textbox", { name: "Email Address" }).fill("audit-guest@example.com");
  await page.getByRole("textbox", { name: "M-Pesa / WhatsApp Phone Number" }).fill("not-a-phone");
  await page.locator("#register-password").fill("Unique#Pass2026");
  await page.getByRole("button", { name: "Create Account" }).click();
  await expect(page.getByText(/Please enter a valid Kenyan number/)).toBeVisible();
  await page.getByRole("textbox", { name: "M-Pesa / WhatsApp Phone Number" }).fill("0712345678");
  await page.getByRole("textbox", { name: "Username" }).fill("support");
  await page.getByRole("button", { name: "Create Account" }).click();
  await expect(page.getByText(/staff names and your email address are not allowed/)).toBeVisible();
  // No account creation or email is sent during this anonymous audit.

  const recoveryRes = await gotoAuditRoute(page, "/auth/callback?error=access_denied&redirect=%2Freset-password");
  expect(recoveryRes?.status()).toBeLessThan(400);
  await expect(page).toHaveURL(/\/forgot-password\?message=link-expired/);
  await expect(page.getByText(/recovery link is invalid or expired/)).toBeVisible();
  const resetRes = await gotoAuditRoute(page, "/reset-password");
  expect(resetRes?.status()).toBeLessThan(400);
  await expect(page.getByRole("button", { name: "Save New Password" })).toBeDisabled();
});

test("Interactive upgrades — Page 10 support drafts and policy links", async ({ page }) => {
  test.slow();
  await applyThemeBeforeLoad(page, "light");

  const contactRes = await gotoAuditRoute(page, "/contact");
  expect(contactRes?.status()).toBeLessThan(400);
  await page.getByRole("button", { name: "M-Pesa Withdrawal Status" }).click();
  await page.getByRole("textbox", { name: /Reference/ }).fill("EFM-1024");
  await page.getByRole("textbox", { name: /Short summary/ }).fill("Please check my request");
  const draftHref = await page.getByRole("link", { name: "Open WhatsApp Draft" }).getAttribute("href");
  expect(draftHref).toBeTruthy();
  expect(new URL(draftHref!).searchParams.get("text")).toContain("Reference: EFM-1024");
  expect(new URL(draftHref!).searchParams.get("text")).toContain("Please check my request");
  const faq = page.getByRole("button", { name: /How do I verify a Clean Konami ID/ });
  await faq.click();
  await expect(faq).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText(/verify Google Play and Apple Game Center/)).toBeVisible();

  const policiesRes = await gotoAuditRoute(page, "/policies");
  expect(policiesRes?.status()).toBeLessThan(400);
  await expect(page.getByRole("heading", { name: "Trust, Safety & Policies Hub" })).toBeVisible();
  await page.getByRole("link", { name: "Open Policy", exact: true }).first().click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole("heading", { name: "Terms of Service", level: 1 })).toBeVisible();
});

test("Interactive upgrades — Page 10 private cases: guest gate and trackable submission UX", async ({ page }) => {
  test.slow();
  await applyThemeBeforeLoad(page, "light");

  // Real route checks are read-only; do not create a production case in CI.
  const guestCases = await page.request.get("/api/support/cases");
  expect(guestCases.status()).toBe(401);
  const guestSubmit = await page.request.post("/api/support/cases", {
    data: { requestId: "11111111-2222-4333-8444-555555555555", topic: "active_order", description: "Test guest request" },
  });
  expect(guestSubmit.status()).toBe(401);
  const staffCases = await page.request.get("/api/admin/support-cases");
  expect(staffCases.status()).toBe(401);
  const staffUpdate = await page.request.patch("/api/admin/support-cases", {
    data: { caseId: "11111111-2222-4333-8444-555555555555", revision: 1, status: "in_progress" },
  });
  expect(staffUpdate.status()).toBe(401);

  // Mock only the authenticated case API to exercise the browser UX without
  // touching a real account or creating real private customer information.
  const savedCase = {
    id: "11111111-2222-4333-8444-555555555555",
    case_number: "EFM-TEST-PRIVATE",
    order_id: null,
    topic: "withdrawal",
    reference: "EFM-1024",
    description: "Please check my withdrawal request.",
    status: "in_progress",
    public_response: "The desk is checking your request.",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  let created = false;
  const submissions: Array<Record<string, unknown>> = [];
  await page.route(/\/api\/support\/cases(?:\?.*)?$/, async (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ cases: created ? [savedCase] : [], total: created ? 1 : 0 }) });
    }
    submissions.push(route.request().postDataJSON());
    if (submissions.length === 1) {
      return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Temporary desk issue. Keep your draft and retry." }) });
    }
    created = true;
    return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ success: true, case: savedCase }) });
  });

  const contactRes = await gotoAuditRoute(page, "/contact");
  expect(contactRes?.status()).toBeLessThan(400);
  await page.getByRole("button", { name: "M-Pesa Withdrawal Status" }).click();
  await page.getByRole("textbox", { name: /Reference/ }).fill("EFM-1024");
  await page.getByRole("textbox", { name: /Short summary/ }).fill(savedCase.description);
  await page.getByRole("button", { name: "Submit Private Support Case" }).click();
  await expect(page.getByRole("alert").getByText(/Temporary desk issue/)).toBeVisible();
  await expect(page.getByRole("textbox", { name: /Short summary/ })).toHaveValue(savedCase.description);
  await page.getByRole("button", { name: "Submit Private Support Case" }).click();
  await expect(page.getByText(/Case EFM-TEST-PRIVATE was saved/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "EFM-TEST-PRIVATE" })).toBeVisible();
  await expect(page.getByText("The desk is checking your request.")).toBeVisible();
  expect(submissions).toHaveLength(2);
  expect(submissions[0]).toMatchObject({ topic: "withdrawal", reference: "EFM-1024", description: savedCase.description });
  expect(submissions[0].requestId).toMatch(/^[a-f\d-]{36}$/i);
  expect(submissions[1].requestId).toBe(submissions[0].requestId);

  const launcher = page.getByRole("button", { name: "Open Services and Help Desk" });
  await launcher.focus();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("dialog", { name: "Services and Support Desk" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("button", { name: "Close support menu" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#support-desk-panel a").first()).toBeFocused();
  await expect(panel.getByRole("link", { name: /Save \/ Track a Support Case/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(launcher).toBeFocused();
});

test("Interactive upgrades — Notifications Center private history, failures, controls and keyboard reader", async ({ page }) => {
  test.slow();
  await applyThemeBeforeLoad(page, "light");

  // Safe production checks: no session, account, payment or notification is
  // created. All authenticated views below are supplied by a browser mock.
  const guestList = await page.request.get("/api/notifications");
  expect(guestList.status()).toBe(401);
  const guestWrite = await page.request.patch("/api/notifications", { data: { markAll: true } });
  expect(guestWrite.status()).toBe(401);
  const guestDelete = await page.request.delete("/api/notifications?clearRead=true");
  expect(guestDelete.status()).toBe(401);
  const guestPage = await gotoAuditRoute(page, "/notifications");
  expect(guestPage?.status()).toBeLessThan(400);
  await expect(page.getByRole("heading", { name: "Sign in to see your private alerts" })).toBeVisible();
  await expect(page.getByText("No notifications yet")).toHaveCount(0);

  const id = (i: number) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
  let records = Array.from({ length: 62 }, (_, i) => ({
    id: id(i), recipient_id: "11111111-2222-4333-8444-555555555555",
    type: i === 0 ? "support_update" : i % 3 === 0 ? "new_message" : "order_update",
    title: i === 0 ? "Support reply" : `Order alert ${i}`,
    message: `Private notice EFM-${i}`,
    action_url: i === 0 ? "/%2foutside.example" : i === 1 ? "/contact#my-support-cases" : `/orders/${id(i)}`,
    is_read: i !== 0 && i < 55,
    created_at: new Date(Date.now() - i * 60_000).toISOString(),
  }));
  let failGet = false;
  let failMark = false;
  let failDelete = false;
  await page.route(/\/api\/notifications(?:\?.*)?$/, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const params = url.searchParams;
    const method = request.method();
    const reply = (status: number, body: object) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (method === "GET") {
      if (failGet) return reply(503, { error: "Notifications are temporarily unavailable. Please retry." });
      if (params.has("id")) {
        const item = records.find((n) => n.id === params.get("id"));
        return item ? reply(200, { notification: item }) : reply(404, { error: "Notification not found." });
      }
      let filtered = [...records];
      const filter = params.get("filter") || "all";
      if (filter === "unread") filtered = filtered.filter((n) => !n.is_read);
      if (filter === "messages") filtered = filtered.filter((n) => ["new_message", "support_update"].includes(n.type));
      if (filter === "orders") filtered = filtered.filter((n) => n.type === "order_update");
      const q = (params.get("q") || "").toLowerCase();
      if (q) filtered = filtered.filter((n) => [n.title, n.message, n.type].some((field) => field.toLowerCase().includes(q)));
      const start = Number(params.get("page") || 0) * 20;
      return reply(200, {
        notifications: filtered.slice(start, start + 20),
        page: Number(params.get("page") || 0), pageSize: 20, total: filtered.length,
        unreadCount: records.filter((n) => !n.is_read).length, inboxTotal: records.length,
      });
    }
    if (method === "PATCH") {
      if (failMark) return reply(503, { error: "Could not mark your notifications read. Please retry." });
      const body = request.postDataJSON();
      records = records.map((n) => body.markAll || n.id === body.id ? { ...n, is_read: true } : n);
      return reply(200, { success: true });
    }
    if (method === "DELETE") {
      if (failDelete) return reply(503, { error: "Could not clear alerts. Please retry." });
      records = records.filter((n) => params.get("clearRead") === "true" ? !n.is_read : n.id !== params.get("id"));
      return reply(200, { success: true });
    }
    return reply(405, { error: "Unsupported method" });
  });

  await gotoAuditRoute(page, "/notifications");
  await expect(page.getByText("8 unread alerts", { exact: false })).toBeVisible();
  await expect(page.getByText(/Showing 1–20 of 62/)).toBeVisible();
  const readerTrigger = page.getByRole("button", { name: "Read notification: Support reply" });
  await readerTrigger.focus();
  await page.keyboard.press("Enter");
  const reader = page.getByRole("dialog", { name: "Support reply" });
  await expect(reader).toBeVisible();
  await expect(reader.getByRole("button", { name: "Close notification" })).toBeFocused();
  await expect(reader.getByText("Private notice EFM-0")).toBeVisible();
  await expect(reader.getByRole("button", { name: /Open page/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(reader).toHaveCount(0);
  await expect(readerTrigger).toBeFocused();
  await expect(page.getByText("7 unread alerts", { exact: false })).toBeVisible();

  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText(/Showing 21–40 of 62/)).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText(/Showing 61–62 of 62/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Read notification: Order alert 61" })).toBeVisible();
  await page.getByRole("button", { name: /Unread \(7\)/ }).click();
  await expect(page.getByText(/Showing 1–7 of 7/)).toBeVisible();

  await page.getByRole("button", { name: /All \(62\)/ }).click();
  await page.getByRole("search", { name: "Search private notifications" }).getByRole("searchbox").fill("EFM-61");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText(/Showing 1–1 of 1 matching/)).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(page.getByText(/Showing 1–20 of 62/)).toBeVisible();

  failGet = true;
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("alert").getByText(/temporarily unavailable/)).toBeVisible();
  await expect(page.getByText("No notifications yet")).toHaveCount(0);
  failGet = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText(/Showing 1–20 of 62/)).toBeVisible();

  failDelete = true;
  await page.getByRole("button", { name: "Delete notification: Support reply" }).click();
  await expect(page.getByRole("alert").getByText(/Could not clear alerts/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Read notification: Support reply" })).toBeVisible();
  failDelete = false;

  failMark = true;
  await page.getByRole("button", { name: /Mark all read \(7\)/ }).click();
  await expect(page.getByRole("alert").getByText(/Could not mark your notifications read/)).toBeVisible();
  await expect(page.getByText("7 unread alerts", { exact: false })).toBeVisible();
  failMark = false;
  await page.getByRole("button", { name: /Mark all read \(7\)/ }).click();
  await expect(page.getByText("No unread alerts", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: /Clear read \(62\)/ }).click();
  const confirmation = page.getByRole("region", { name: "Confirm clearing read notifications" });
  await expect(confirmation.getByText(/permanently removes read alerts from your entire inbox/)).toBeVisible();
  await expect(confirmation.getByRole("button", { name: "Permanently clear read" })).toBeFocused();
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(confirmation).toHaveCount(0);
  await page.getByRole("button", { name: /Clear read \(62\)/ }).click();
  failDelete = true;
  await confirmation.getByRole("button", { name: "Permanently clear read" }).click();
  await expect(page.getByRole("alert").getByText(/Could not clear alerts/)).toBeVisible();
  await expect(confirmation).toBeVisible();
  failDelete = false;
  await confirmation.getByRole("button", { name: "Permanently clear read" }).click();
  await expect(page.getByRole("heading", { name: "No notifications yet" })).toBeVisible();
  expect(records).toHaveLength(0);
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((mode) => document.documentElement.setAttribute("data-theme", mode), theme);
    const audit = await auditContrastAndLayout(page);
    expect(audit.horizontalOverflow, `${theme} inbox overflow`).toBeLessThanOrEqual(2);
    expect(audit.lowContrastSamples, `${theme} inbox contrast`).toEqual([]);
  }
});

test("Interactive upgrades — Notifications Center bell and visible-tab toast stay account-scoped", async ({ page }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL), "Synthetic browser auth must only run on the local test build");
  test.slow();
  await applyThemeBeforeLoad(page, "light");
  await gotoAuditRoute(page, "/");
  const configuredOrigin = await page.evaluate(() =>
    document.querySelector('link[rel="preconnect"][href*=".supabase.co"]')?.getAttribute("href") || null);
  const projectRef = configuredOrigin ? new URL(configuredOrigin).hostname.split(".")[0] : "placeholder-project";
  const accountId = "11111111-2222-4333-8444-555555555555";
  const now = Math.floor(Date.now() / 1000);
  const user = {
    id: accountId, email: "synthetic@example.invalid", aud: "authenticated",
    app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {},
    created_at: new Date().toISOString(),
  };
  const token = `${Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify({ sub: accountId, aud: "authenticated", role: "authenticated", exp: now + 3600 })).toString("base64url")}.not-a-real-signature`;
  const cookie = `base64-${Buffer.from(JSON.stringify({
    access_token: token, token_type: "bearer", expires_at: now + 3600,
    expires_in: 3600, refresh_token: "synthetic-test-token", user,
  })).toString("base64url")}`;
  await page.addInitScript(({ name, value }) => {
    document.cookie = `${name}=${value}; Path=/; SameSite=Lax`;
  }, { name: `sb-${projectRef}-auth-token`, value: cookie });
  await page.route(/\/auth\/v1\/user(?:\?.*)?$/, (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify(user),
  }));
  await page.route(/\/rest\/v1\/rpc\/get_my_profile(?:\?.*)?$/, (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify([{ id: accountId, role: "buyer", username: "TestInbox" }]),
  }));

  const id = (i: number) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
  let records = Array.from({ length: 6 }, (_, i) => ({
    id: id(i), recipient_id: accountId, type: "new_message",
    title: `Message ${i}`, message: `Private inbox update ${i}`,
    action_url: `/notifications?id=${id(i)}`, is_read: false,
    created_at: new Date(Date.now() - i * 60_000).toISOString(),
  }));
  let previewRequests = 0;
  await page.route(/\/api\/notifications(?:\?.*)?$/, async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const reply = (body: object) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (route.request().method() === "PATCH") {
      const payload = route.request().postDataJSON();
      records = records.map((row) => payload.markAll || row.id === payload.id ? { ...row, is_read: true } : row);
      return reply({ success: true });
    }
    if (params.has("id")) return reply({ notification: records.find((row) => row.id === params.get("id")) });
    const isPreview = params.get("view") === "preview";
    if (isPreview) previewRequests++;
    const start = Number(params.get("page") || 0) * 20;
    return reply({
      notifications: isPreview ? records.slice(0, 5) : records.slice(start, start + 20),
      total: records.length, inboxTotal: records.length,
      unreadCount: records.filter((row) => !row.is_read).length,
    });
  });

  await gotoAuditRoute(page, "/notifications");
  const bell = page.getByRole("button", { name: "Open notifications, 6 unread" });
  await expect(bell).toBeVisible();
  await expect.poll(() => previewRequests).toBeGreaterThanOrEqual(2); // bell and live-manager baseline
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("efm:notification-snapshot", {
    detail: {
      userId: "22222222-2222-4222-8222-222222222222", unreadCount: 99,
      notifications: [{
        id: "00000000-0000-4000-8000-000000000999", title: "Another account's private message",
        message: "Never show this in the current account", is_read: false, type: "new_message",
        action_url: "/notifications", created_at: new Date().toISOString(),
      }],
    },
  })));
  await expect(page.getByRole("button", { name: "Open notifications, 6 unread" })).toBeVisible();
  await expect(page.getByText("Another account's private message")).toHaveCount(0);
  if ((page.viewportSize()?.width || 0) >= 640) {
    await bell.click();
    const preview = page.getByRole("dialog", { name: "Notifications preview" });
    await expect(preview).toBeVisible();
    await expect(preview.getByRole("button", { name: /Message \d/ })).toHaveCount(5);
    await expect(preview.getByText("6 unread across your inbox")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
  }

  // The manager suppresses old alerts on first visit. A newly inserted mock
  // row is delivered only while this tab is open and its account is active.
  await page.waitForTimeout(100);
  records.unshift({
    id: id(7), recipient_id: accountId, type: "new_message",
    title: "A newly arrived message", message: "Only visible in the open tab",
    action_url: `/notifications?id=${id(7)}`, is_read: false,
    created_at: new Date().toISOString(),
  });
  await page.evaluate(() => window.dispatchEvent(new Event("efm:notifications-changed")));
  await expect(page.getByText("A newly arrived message").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Open notifications, 7 unread" })).toBeVisible();
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  await expect(page.getByText("Only visible in the open tab")).toHaveCount(1); // still in the inbox

  if ((page.viewportSize()?.width || 0) < 640) {
    await page.getByRole("button", { name: "Open notifications, 7 unread" }).click();
    await expect(page).toHaveURL(/\/notifications$/);
  }
});

test("Interactive upgrades — pricing, escrow, legal, footer & safety routes behave accurately", async ({ page }) => {
  // This flow visits eight routes (pricing, escrow, privacy, terms, policies,
  // about, login, scammer-check) plus a 404; give it the same extended budget as
  // the other multi-route interactive audits so it is not flaky at the 30s default.
  test.slow();
  await applyThemeBeforeLoad(page, "light");

  // 1. Live Fee & Payout Calculator on /pricing
  const pricingRes = await gotoAuditRoute(page, "/pricing");
  expect(pricingRes?.status(), "Unexpected status on /pricing").toBeLessThan(400);
  const calcInput = page.locator("#calc-price-input");
  await expect(calcInput).toBeVisible();
  await calcInput.fill("20000");
  await expect(page.getByText("KES 15,600", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Capped at KES 500", { exact: true })).toBeVisible();

  // 2. Animated WebP + Interactive Steps on /escrow-guarantee
  const escrowRes = await gotoAuditRoute(page, "/escrow-guarantee");
  expect(escrowRes?.status(), "Unexpected status on /escrow-guarantee").toBeLessThan(400);
  const animatedImg = page.locator('img[src="/videos/konami-id-escrow-guide.webp"]');
  await expect(animatedImg).toBeVisible();
  await page.getByRole("button", { name: "Interactive Steps", exact: true }).click();
  await expect(page.getByText("01. Pay M-Pesa Till 1572931").first()).toBeVisible();

  // 3. Stripe/Vercel-style Legal Layout, TOC & Policy Navigation across /privacy, /terms, and /policies
  const privacyRes = await gotoAuditRoute(page, "/privacy");
  expect(privacyRes?.status(), "Unexpected status on /privacy").toBeLessThan(400);
  await expect(page.locator("#cookies-adsense")).toBeAttached();
  await expect(page.getByRole("navigation", { name: "Policy Breadcrumb" })).toBeVisible();
  await expect(page.getByText("In Plain English · Key Takeaways")).toBeVisible();
  const termsRes = await gotoAuditRoute(page, "/terms");
  expect(termsRes?.status(), "Unexpected status on /terms").toBeLessThan(400);
  await expect(page.locator("#delivery-inspection")).toBeAttached();
  await expect(page.getByRole("link", { name: "Open in New Tab" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Policy pagination" })).toBeVisible();

  const policiesRes = await gotoAuditRoute(page, "/policies");
  expect(policiesRes?.status(), "Unexpected status on /policies").toBeLessThan(400);
  await expect(page.getByRole("heading", { name: "Trust, Safety & Policies Hub" })).toBeVisible();
  await expect(page.locator("#policy-directory")).toBeAttached();

  // 4. Clean single-row footer renders on public pages, opens Manage cookies & same-tab links, and stays hidden on tools/auth/docs
  const aboutRes = await gotoAuditRoute(page, "/about");
  expect(aboutRes?.status(), "Unexpected status on /about").toBeLessThan(400);
  const footer = page.locator("footer");
  await expect(footer).toBeVisible();
  await expect(footer.getByRole("link", { name: "Terms" })).toBeVisible();
  await expect(footer.getByRole("link", { name: "Policies" })).toBeVisible();

  const manageCookiesBtn = footer.getByRole("button", { name: "Manage cookies" });
  await expect(manageCookiesBtn).toBeVisible();
  await manageCookiesBtn.click();
  await expect(page.getByRole("region", { name: "Cookie preferences" })).toBeVisible();
  await page.getByRole("button", { name: "Close cookie preferences" }).click();

  const termsFooterLink = footer.locator('a[href="/terms"]').first();
  await expect(termsFooterLink).not.toHaveAttribute("target", "_blank");
  await termsFooterLink.scrollIntoViewIfNeeded();
  await termsFooterLink.click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.locator("footer")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Terms of Service", level: 1 })).toBeVisible();

  const loginRes = await gotoAuditRoute(page, "/login");
  expect(loginRes?.status(), "Unexpected status on /login").toBeLessThan(400);
  await expect(page.locator("footer")).toHaveCount(0);

  // 5. Red Flag Checklist on /scammer-check (also hides footer clutter)
  const scammerRes = await gotoAuditRoute(page, "/scammer-check");
  expect(scammerRes?.status(), "Unexpected status on /scammer-check").toBeLessThan(400);
  await expect(page.locator("footer")).toHaveCount(0);
  await expect(page.getByText("0 red flags ticked")).toBeVisible();
  await page.locator('input[type="checkbox"]').first().check();
  await expect(page.getByText("1 red flag spotted")).toBeVisible();

  // 6. Helpful 404 page
  await gotoAuditRoute(page, "/this-route-does-not-exist-404");
  await expect(page.locator("footer")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Page or Squad Not Found" })).toBeVisible();
  await expect(page.getByText("Browse verified listings")).toBeVisible();
  await expect(page.getByText("Check 07.../01... numbers")).toBeVisible();
});

test("Interactive upgrades — compare, listing detail, checkout & order 404 flows behave accurately", async ({ page }) => {
  test.slow();
  await applyThemeBeforeLoad(page, "light");

  // 7. Seller create-listing shows honest review notice (no "Goes live immediately") & compare page preset works
  const compareRouteRes = await gotoAuditRoute(page, "/compare");
  expect(compareRouteRes?.status(), "Unexpected status on /compare").toBeLessThan(400);
  const topOvrBtn = page.getByRole("button", { name: "Compare Top OVR Squads" });
  if (await topOvrBtn.isVisible().catch(() => false)) {
    await topOvrBtn.click();
    await expect(page.getByText("Cost per Epic/BT")).toBeVisible();
    await expect(page.getByText("Key Players (Seller)")).toBeVisible();
  }

  // 8. Verify live Fair-Value Comps API & WhatsApp Status Card generator
  const compsRes = await page.request.get(
    "/api/listings/comps?ovr=3200&epics=10&coins=500&platform=android&konami=unlinked&price=2500"
  );
  expect(compsRes.status()).toBe(200);
  const compsJson = await compsRes.json();
  expect(typeof compsJson.fairPriceKes).toBe("number");
  expect(compsJson.fairPriceKes).toBeGreaterThanOrEqual(500);

  const listApiRes = await page.request.get("/api/listings?limit=2");
  if (listApiRes.ok()) {
    const listJson = await listApiRes.json();
    const firstId = listJson?.listings?.[0]?.id;
    const secondId = listJson?.listings?.[1]?.id;
    if (firstId && secondId) {
      // Page 5 (/compare?ids=...) SSR URL hydration, Value Index & Only Show Differences audit
      const p5UrlRes = await gotoAuditRoute(page, `/compare?ids=${firstId},${secondId}`);
      expect(p5UrlRes?.status(), "Unexpected status on /compare?ids=").toBeLessThan(400);
      await expect(page.getByRole("heading", { name: /Compare Squads \(2\/4\)/ })).toBeVisible();
      await expect(page.getByText("Value Index", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Only Show Differences" })).toBeVisible();
      await expect(page.getByRole("link", { name: /Ask Clan/i })).toBeVisible();
      const p5Audit = await auditContrastAndLayout(page);
      expect(p5Audit.horizontalOverflow, "Page 5 horizontal overflow").toBeLessThanOrEqual(2);
      expect(p5Audit.lowContrastSamples, "Page 5 contrast").toEqual([]);
    }
    if (firstId) {
      const cardRes = await page.request.get(`/api/listings/${firstId}/card?format=square`);
      expect(cardRes.status()).toBe(200);
      expect(cardRes.headers()["content-type"]).toContain("image/png");

      // 9. Page 3 (/listings/[id]) 20-point interactive + Fair Value Meter + Escrow Timeline audit
      const p3Res = await gotoAuditRoute(page, `/listings/${firstId}`);
      expect(p3Res?.status(), "Unexpected status on Page 3").toBeLessThan(400);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByRole("button", { name: /Status Card/i })).toBeVisible();
      await expect(page.getByRole("button", { name: /Ask Clan/i })).toBeVisible();
      await expect(page.getByText(/Value Index \d+\/100/)).toBeVisible();
      await expect(page.getByText("How Your 24h Escrow Works")).toBeVisible();
      await expect(page.getByText("Fair Value Meter")).toBeVisible({ timeout: 10000 });
      await expect(page.getByRole("button", { name: "Report", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /Report this listing/i })).toBeVisible();
      const p3Audit = await auditContrastAndLayout(page);
      expect(p3Audit.horizontalOverflow, "Page 3 horizontal overflow").toBeLessThanOrEqual(2);
      expect(p3Audit.lowContrastSamples, "Page 3 contrast").toEqual([]);

      // 10. Page 4 (/pay/[id]) checkout contrast, Value Index, STK phone preview & Manual Till toggle audit
      const p4Res = await gotoAuditRoute(page, `/pay/${firstId}`);
      expect(p4Res?.status(), "Unexpected status on Page 4").toBeLessThan(400);
      await expect(page.getByRole("heading", { name: "Verified Escrow Checkout", level: 1 })).toBeVisible();
      await expect(page.getByText(/Value Index \d+\/100/)).toBeVisible();
      await expect(page.getByText("What Happens After You Pay")).toBeVisible();
      await expect(page.getByText("KES 0 (Free)")).toBeVisible();
      const phoneInput = page.locator("#checkout-mpesa-phone");
      await expect(phoneInput).toBeVisible();
      await expect(page.locator("#checkout-buyer-name")).toHaveCount(0);
      await phoneInput.fill("0712345678");
      await expect(page.getByText(/Ready for M-Pesa STK Push: \+254 712 345 678/)).toBeVisible();
      await page.getByRole("button", { name: "Manual Till", exact: true }).click();
      await expect(page.locator("#manual-receipt-code")).toBeVisible();
      await page.getByRole("button", { name: "Instant STK Push", exact: true }).click();
      const p4Audit = await auditContrastAndLayout(page);
      expect(p4Audit.horizontalOverflow, "Page 4 horizontal overflow").toBeLessThanOrEqual(2);
      expect(p4Audit.lowContrastSamples, "Page 4 contrast").toEqual([]);
    }
  }

  // 11. Page 6 (/orders/[id] & /orders/[id]/chat) missing order returns clean 404 without crashing
  const missingOrderRes = await gotoAuditRoute(page, "/orders/00000000-0000-4000-8000-000000000000");
  expect(missingOrderRes?.status(), "Missing order should return 404").toBe(404);
  await expect(page.getByRole("heading", { name: "Page or Squad Not Found" })).toBeVisible();

  const missingChatRes = await gotoAuditRoute(page, "/orders/00000000-0000-4000-8000-000000000000/chat");
  expect(missingChatRes?.status(), "Missing order chat should return 404").toBe(404);
  await expect(page.getByRole("heading", { name: "Page or Squad Not Found" })).toBeVisible();
});

test("Interactive upgrades — tournaments arena, host & registration flows behave accurately", async ({ page }) => {
  test.slow();
  await applyThemeBeforeLoad(page, "light");

  // 12. Page 7 (/tournaments, /tournaments/host, /tournaments/register) interactive flows & contrast
  const p7Res = await gotoAuditRoute(page, "/tournaments");
  expect(p7Res?.status(), "Unexpected status on Page 7 (/tournaments)").toBeLessThan(400);
  await expect(
    page.getByRole("heading", { name: "1v1 Matches & Knockout Tournaments", level: 1 })
  ).toBeVisible();
  const tourneyApiRes = await page.request.get("/api/tournaments");
  expect(tourneyApiRes.status()).toBe(200);
  const tourneyApiJson = await tourneyApiRes.json();
  if (Array.isArray(tourneyApiJson?.tournaments) && tourneyApiJson.tournaments.length > 0) {
    await expect(page.getByRole("tab", { name: /^1v1 Duels/ })).toBeVisible();
    await page.getByRole("tab", { name: /^1v1 Duels/ }).click();
    await page.getByRole("tab", { name: /^All/ }).click();
    await expect(page.locator("#live-bracket-center")).toBeVisible();
    // Guest users must never see moderator-only score buttons
    await expect(page.getByRole("button", { name: "Post Match Result" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Update Score/i })).toHaveCount(0);
  }
  const p7Audit = await auditContrastAndLayout(page);
  expect(p7Audit.horizontalOverflow, "Page 7 horizontal overflow").toBeLessThanOrEqual(2);
  expect(p7Audit.lowContrastSamples, "Page 7 contrast").toEqual([]);

  const p7HostRes = await gotoAuditRoute(page, "/tournaments/host?type=tournament");
  expect(p7HostRes?.status(), "Unexpected status on /tournaments/host").toBeLessThan(400);
  await expect(
    page.getByRole("heading", { name: /Host a Community Tournament/i, level: 1 })
  ).toBeVisible();
  await expect(page.locator("#host-platform")).toBeVisible();
  await expect(page.locator("#host-max-players")).toBeVisible();
  await page.getByRole("button", { name: "KES 500", exact: true }).click();
  await expect(page.getByText("KES 4,000", { exact: true }).first()).toBeVisible();
  const p7HostAudit = await auditContrastAndLayout(page);
  expect(p7HostAudit.horizontalOverflow, "Page 7 host horizontal overflow").toBeLessThanOrEqual(2);
  expect(p7HostAudit.lowContrastSamples, "Page 7 host contrast").toEqual([]);

  const p7RegRes = await gotoAuditRoute(page, "/tournaments/register");
  expect(p7RegRes?.status(), "Unexpected status on /tournaments/register").toBeLessThan(400);
  await expect(
    page.getByRole("heading", { name: "Lock In Your Match Slot", level: 1 })
  ).toBeVisible();
  await expect(page.getByText("Loading open tournaments...")).toBeHidden({ timeout: 15000 });
  if (Array.isArray(tourneyApiJson?.tournaments) && tourneyApiJson.tournaments.length > 0) {
    const tourneyPhoneInput = page.getByPlaceholder("e.g. 0712345678 or 254712345678");
    if (await tourneyPhoneInput.isVisible().catch(() => false)) {
      await tourneyPhoneInput.fill("0712345678");
      await expect(page.getByText(/Ready for M-Pesa STK Push: \+254 712 345 678/)).toBeVisible();
      await expect(page.getByRole("link", { name: "Sign In to Complete Entry" })).toBeVisible();
    }
  }
  const p7RegAudit = await auditContrastAndLayout(page);
  expect(p7RegAudit.horizontalOverflow, "Page 7 register horizontal overflow").toBeLessThanOrEqual(2);
  expect(p7RegAudit.lowContrastSamples, "Page 7 register contrast").toEqual([]);

  // 13. Admin route & API protection guards (must gate unauthenticated callers cleanly)
  const adminRes = await gotoAuditRoute(page, "/admin");
  expect(adminRes?.status(), "Admin gate should redirect/render cleanly without 5xx").toBeLessThan(500);
  await page.waitForURL((url) => url.pathname.startsWith("/login"), { timeout: 10000 }).catch(() => {});

  for (const adminEndpoint of [
    "/api/admin/summary",
    "/api/admin/orders",
    "/api/admin/tournaments",
    "/api/admin/audit-logs",
    "/api/admin/settings",
  ]) {
    const apiGuardRes = await page.request.get(adminEndpoint);
    expect([401, 403], `${adminEndpoint} must block unauthenticated requests`).toContain(apiGuardRes.status());
  }
});

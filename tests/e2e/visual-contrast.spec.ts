import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

type ThemeMode = "light" | "dark";

const PUBLIC_ROUTES = [
  { path: "/", name: "home" },
  { path: "/browse", name: "browse" },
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

for (const theme of ["light", "dark"] as ThemeMode[]) {
  test.describe(`Visual, Contrast & Asset Audit [${theme}]`, () => {
    for (const route of PUBLIC_ROUTES) {
      test(`${route.name} (${route.path}) renders cleanly with high contrast in ${theme} mode`, async ({
        page,
      }, testInfo) => {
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

        await page.addInitScript(() => {
          (window as unknown as { __efmHydrationDebug?: unknown[] }).__efmHydrationDebug = [];
          window.addEventListener("error", (ev) => {
            const err = ev.error as (Error & { cause?: unknown; digest?: string }) | undefined;
            const cause =
              err && err.cause instanceof Error
                ? `${err.cause.message} :: ${(err.cause.stack || "").split("\n").slice(0, 5).join(" | ")}`
                : err?.cause
                  ? String(err.cause)
                  : undefined;
            (window as unknown as { __efmHydrationDebug?: unknown[] }).__efmHydrationDebug?.push({
              readyState: document.readyState,
              message: ev.message,
              digest: err?.digest,
              cause,
              stack: err?.stack ? err.stack.split("\n").slice(0, 6).join(" | ") : undefined,
              headCount: document.head?.children.length ?? 0,
              bodyPendingTemplates: document.querySelectorAll("template[id]").length,
            });
          });
        });

        let cdpDebug: Record<string, unknown> | null = null;
        if (process.env.PLAYWRIGHT_BASE_URL && route.path === "/" && theme === "light" && testInfo.project.name === "desktop-chromium") {
          const cdp = await page.context().newCDPSession(page);
          await cdp.send("Debugger.enable");
          const matchedScripts: string[] = [];
          cdp.on("Debugger.scriptParsed", (ev) => {
            if (ev.url.includes("4bd1b696")) {
              matchedScripts.push(ev.scriptId);
            }
          });
          await cdp.send("Debugger.setBreakpointByUrl", {
            urlRegex: "4bd1b696-.*\\.js",
            lineNumber: 0,
            columnNumber: 35050,
          });
          await cdp.send("Debugger.setBreakpointByUrl", {
            urlRegex: "4bd1b696-.*\\.js",
            lineNumber: 0,
            columnNumber: 35061,
          });
          cdp.on("Debugger.paused", async (pausedEv) => {
            try {
              const top = pausedEv.callFrames[0];
              const caller = pausedEv.callFrames[1];
              const readLocals = async (frame: typeof top | undefined) => {
                if (!frame) return [];
                const localScope = frame.scopeChain.find((s) => s.type === "local");
                if (!localScope?.object?.objectId) return [];
                const props = await cdp.send("Runtime.getProperties", {
                  objectId: localScope.object.objectId,
                  ownProperties: true,
                });
                const out: Record<string, unknown>[] = [];
                for (const p of props.result.slice(0, 8)) {
                  if (!p.value?.objectId) {
                    out.push({ name: p.name, value: p.value?.value });
                    continue;
                  }
                  const summary = await cdp.send("Runtime.callFunctionOn", {
                    objectId: p.value.objectId,
                    returnByValue: true,
                    functionDeclaration: `function() {
                      try {
                        if (this && typeof this === "object" && "tag" in this && "return" in this) {
                          const chain = [];
                          let f = this;
                          for (let i = 0; i < 18 && f; i++, f = f.return) {
                            const t = f.type;
                            const name = typeof t === "string" ? t : (t && (t.displayName || t.name)) || String(t);
                            const sn = f.stateNode;
                            const snInfo = sn && sn.nodeType === 1
                              ? "<" + sn.tagName.toLowerCase() + (sn.id ? "#" + sn.id : "") + (typeof sn.className === "string" && sn.className ? "." + sn.className.split(/\\s+/).slice(0, 3).join(".") : "") + ">"
                              : sn && sn.nodeType === 3 ? "#text(" + (sn.nodeValue || "").slice(0, 40) + ")" : undefined;
                            chain.push({ tag: f.tag, type: name.slice(0, 60), key: f.key, sn: snInfo });
                          }
                          const propsKeys = this.memoizedProps && typeof this.memoizedProps === "object" ? Object.keys(this.memoizedProps).slice(0, 8) : [];
                          return { fiberChain: chain, propsKeys };
                        }
                        if (this && this.nodeType) {
                          return {
                            nodeType: this.nodeType,
                            nodeName: this.nodeName,
                            outerHTML: this.outerHTML ? this.outerHTML.slice(0, 300) : (this.nodeValue || "").slice(0, 120),
                            parentHTML: this.parentNode && this.parentNode.outerHTML ? this.parentNode.outerHTML.slice(0, 260) : undefined
                          };
                        }
                        return { ctor: this.constructor && this.constructor.name };
                      } catch (err) {
                        return { evalErr: String(err) };
                      }
                    }`,
                  });
                  out.push({ name: p.name, summary: summary.result.value });
                }
                return out;
              };
              const callerId = caller?.callFrameId;
              let runtimeState: unknown = null;
              if (callerId) {
                const evalRes = await cdp.send("Debugger.evaluateOnCallFrame", {
                  callFrameId: callerId,
                  returnByValue: true,
                  expression: `(() => {
                    const desc = (node) => {
                      if (!node) return null;
                      if (node.nodeType === 3) return { nodeType: 3, text: (node.nodeValue || "").slice(0, 80) };
                      if (node.nodeType === 8) return { nodeType: 8, data: (node.data || "").slice(0, 80) };
                      return {
                        nodeType: node.nodeType,
                        tag: node.tagName,
                        id: node.id || null,
                        cls: typeof node.className === "string" ? node.className.slice(0, 60) : null,
                        outer: node.outerHTML ? node.outerHTML.slice(0, 220) : null
                      };
                    };
                    const mainEl = document.querySelector("main#main-content");
                    return {
                      rP_type: typeof rP !== "undefined" && rP ? String(rP.type && (rP.type.displayName || rP.type.name || rP.type)) : null,
                      rP_sn: typeof rP !== "undefined" && rP && rP.stateNode ? desc(rP.stateNode) : null,
                      rN: typeof rN !== "undefined" ? desc(rN) : "undef",
                      rN_next: typeof rN !== "undefined" && rN ? desc(rN.nextSibling) : null,
                      r_: typeof r_ !== "undefined" ? r_ : "undef",
                      bodyChildren: Array.from(document.body.childNodes).map((c) => desc(c)),
                      mainNextSiblings: mainEl ? [desc(mainEl.nextSibling), desc(mainEl.nextSibling && mainEl.nextSibling.nextSibling)] : null,
                      footerCount: document.querySelectorAll("footer").length,
                      footerParent: (() => { const f = document.querySelector("footer"); return f && f.parentNode ? desc(f.parentNode) : null; })()
                    };
                  })()`,
                });
                runtimeState = evalRes.result.value ?? evalRes.exceptionDetails;
              }
              cdpDebug = {
                hitColumn: top?.location?.columnNumber,
                runtimeState,
                topLocals: await readLocals(top),
              };
            } catch (dbgErr) {
              cdpDebug = { dbgErr: String(dbgErr) };
            } finally {
              await cdp.send("Debugger.resume").catch(() => {});
            }
          });
        }

        if (process.env.PLAYWRIGHT_BASE_URL) {
          await page.waitForTimeout(900);
        }

        const res = await page.goto(route.path, { waitUntil: "load" });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(250);
        expect(res?.status(), `Unexpected status for ${route.path}`).toBeLessThan(400);

        let hydrationDebugSummary = "";
        if (consoleErrors.length > 0) {
          const debugData = await page.evaluate(() => {
            const html = document.documentElement?.innerHTML || "";
            const markerIdx = html.indexOf("<!--$!-->");
            const headSummary = Array.from(document.head?.children || [])
              .slice(0, 25)
              .map((el) => {
                const tag = el.tagName.toLowerCase();
                const id = el.id ? `#${el.id}` : "";
                const rel = el.getAttribute("rel") ? `[rel=${el.getAttribute("rel")}]` : "";
                const asAttr = el.getAttribute("as") ? `[as=${el.getAttribute("as")}]` : "";
                const srcOrHref = el.getAttribute("src") || el.getAttribute("href") || "";
                return `${tag}${id}${rel}${asAttr}${srcOrHref ? `(${srcOrHref.slice(0, 48)})` : ""}`;
              });
            return {
              windowErrors: (window as unknown as { __efmHydrationDebug?: unknown[] }).__efmHydrationDebug || [],
              headSummary,
              hasFallbackMarker: markerIdx !== -1,
              markerContext: markerIdx !== -1 ? html.slice(Math.max(0, markerIdx - 120), markerIdx + 220) : null,
            };
          });
          const headers = res?.headers() || {};
          hydrationDebugSummary = ` | x-vercel-cache=${headers["x-vercel-cache"] || "none"} | cdp=${JSON.stringify(cdpDebug)} | debug=${JSON.stringify(debugData)}`;
        }

        const audit = await auditContrastAndLayout(page);
        expect(audit.horizontalOverflow, `Horizontal overflow on ${route.path} (${theme})`).toBeLessThanOrEqual(2);
        expect(failedSameOriginAssets, `Failed static assets on ${route.path}`).toEqual([]);
        expect(audit.brokenImages, `Broken <img> elements on ${route.path}`).toEqual([]);
        expect(
          consoleErrors,
          `Uncaught page errors on ${route.path}${consoleDiagnostics.length ? ` | console: ${consoleDiagnostics.join(" || ")}` : ""}${hydrationDebugSummary}`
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

test("Interactive upgrades & TOC jump links behave accurately", async ({ page }) => {
  await applyThemeBeforeLoad(page, "light");

  // 0. Page 1 (/): Interactive Smart Query Parser + Escrow Breakdown Simulator
  const homeRes = await page.goto("/", { waitUntil: "load" });
  expect(homeRes?.status(), "Unexpected status on /").toBeLessThan(400);
  const heroSearch = page.getByRole("combobox", { name: "Search squads by player, OVR, or coach" });
  await expect(heroSearch).toBeVisible();
  await heroSearch.fill("gullit ios under 3k 3200+ swap");
  await expect(page.getByText("Apply Smart Filters in Browse")).toBeVisible();
  await expect(page.getByText("<= KES 3,000")).toBeVisible();
  await expect(page.getByText("3200+ OVR", { exact: true }).first()).toBeVisible();
  await heroSearch.press("Escape");

  const step3Btn = page.getByRole("button", { name: /STEP 03/i });
  await step3Btn.scrollIntoViewIfNeeded();
  await step3Btn.click();
  await expect(page.getByText("24-Hour Inspection Window")).toBeVisible();

  const homeEscrowSim = page.locator("#home-escrow-sim-input");
  await homeEscrowSim.fill("20000");
  await expect(page.getByText("KES 15,600", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("KES 500", { exact: true }).first()).toBeVisible();

  // 1. Live Fee & Payout Calculator on /pricing
  await page.goto("/pricing", { waitUntil: "load" });
  const calcInput = page.locator("#calc-price-input");
  await expect(calcInput).toBeVisible();
  await calcInput.fill("20000");
  await expect(page.getByText("KES 15,600", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Capped at KES 500", { exact: true })).toBeVisible();

  // 2. Animated WebP + Interactive Steps on /escrow-guarantee
  await page.goto("/escrow-guarantee", { waitUntil: "load" });
  const animatedImg = page.locator('img[src="/videos/konami-id-escrow-guide.webp"]');
  await expect(animatedImg).toBeVisible();
  await page.getByRole("button", { name: "Interactive Steps", exact: true }).click();
  await expect(page.getByText("01. Pay M-Pesa Till 1572931").first()).toBeVisible();

  // 3. Stripe/Vercel-style Legal Layout, TOC & Policy Navigation across /privacy, /terms, and /policies
  await page.goto("/privacy", { waitUntil: "load" });
  await expect(page.locator("#cookies-adsense")).toBeAttached();
  await expect(page.getByRole("navigation", { name: "Policy Breadcrumb" })).toBeVisible();
  await expect(page.getByText("In Plain English · Key Takeaways")).toBeVisible();
  await page.goto("/terms", { waitUntil: "load" });
  await expect(page.locator("#delivery-inspection")).toBeAttached();
  await expect(page.getByRole("link", { name: "Open in New Tab" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Policy pagination" })).toBeVisible();

  await page.goto("/policies", { waitUntil: "load" });
  await expect(page.getByRole("heading", { name: "Trust, Safety & Policies Hub" })).toBeVisible();
  await expect(page.locator("#policy-directory")).toBeAttached();

  // 4. Clean single-row footer renders on public pages, opens Manage cookies & same-tab links, and stays hidden on tools/auth/docs
  await page.goto("/about", { waitUntil: "load" });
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

  await page.goto("/login", { waitUntil: "load" });
  await expect(page.locator("footer")).toHaveCount(0);

  // 5. Red Flag Checklist on /scammer-check (also hides footer clutter)
  await page.goto("/scammer-check", { waitUntil: "load" });
  await expect(page.locator("footer")).toHaveCount(0);
  await expect(page.getByText("0 red flags ticked")).toBeVisible();
  await page.locator('input[type="checkbox"]').first().check();
  await expect(page.getByText("1 red flag spotted")).toBeVisible();

  // 6. Helpful 404 page
  await page.goto("/this-route-does-not-exist-404", { waitUntil: "load" });
  await expect(page.locator("footer")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Page or Squad Not Found" })).toBeVisible();
  await expect(page.getByText("Browse verified listings")).toBeVisible();
  await expect(page.getByText("Check 07.../01... numbers")).toBeVisible();
});

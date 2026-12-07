import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";

import { POST as endLocalSession } from "@/app/api/auth/end-local-session/route";
import { isSuperAdminEmail, isUserAdmin } from "@/lib/security/adminAuth";
import { detectProhibitedOffPlatformContent } from "@/lib/security/chatFilter";
import {
  isValidUuid,
  maskPhoneNumber,
  sanitizeTransactionId,
  timingSafeCompare,
  verifyImageMagicBytes,
} from "@/lib/security/guards";
import {
  redactAccidentalPii,
  sanitizeListingForPublic,
  sanitizePublicUsername,
} from "@/lib/security/publicSanitizer";
import { parseSquadQuery } from "@/lib/search/parseSquadQuery";
import {
  computeHomeHeroStats,
  computeHomeMarketTiers,
  extractHomeHotTags,
  formatRelativePulseTime,
  selectSpotlightSquads,
} from "@/lib/home/homepageInsights";
import { evaluatePasswordPolicy } from "@/lib/security/passwordPolicy";
import { getSafeRedirectPath, getPostAuthPath, isCompleteEmailCode, isSessionForEmail } from "@/lib/auth/flow";
import { getSupabaseSessionCookieNames, hostOnlyExpiredSessionCookie } from "@/lib/auth/sessionCookies";
import {
  GOOGLE_SIGNUP_CONSENT_MAX_AGE,
  canProvisionGoogleProfile,
  isFreshGoogleSignupConsent,
} from "@/lib/auth/googleConsent";
import { getSignupUsername, isEmailDerivedUsername, isReservedUsername } from "@/lib/profile/username";
import { getMissingProfileDetails } from "@/lib/profile/completion";
import { normalizeAppPathname, shouldShowFooter } from "@/lib/layout/footerVisibility";
import {
  calculateEscrowCommission,
  formatCommissionSchedule,
  getCommissionCap,
} from "@/lib/utils/commission";
import { computeBrowseFacets,
  buildPreFilledWantedHref,
  computeMarketSnapshot,
  countMatchingListingsForWanted,
  expandManagerFilterAliases,
  expandSearchTokenAliases,
  groupDuplicateReposts,
  matchesListingFacet,
  parseListingFilterParams,
  suggestCanonicalListingText,
  tokenizeSearchQuery,
  type BrowseFacetEntry,
} from "@/lib/marketplace/listingFilters";
import { parseEfootballSquadText } from "@/lib/marketplace/screenshotAnalyzer";
import {
  computeListingFairValue,
  computeSquadValueIndex,
} from "@/lib/marketplace/fairValue";
import { hashDistance } from "@/lib/security/listingVerification";
import { savedSearchMatchesListing } from "@/lib/marketplace/savedSearchAlerts";
import { isKenyanMobileNumber, normalizePhoneNumber } from "@/lib/utils/phone";
import { MAX_WANTED_BUDGET_KES, MIN_WANTED_BUDGET_KES, parseWantedBudget } from "@/lib/wanted/budget";
import {
  buildCompareUrlPath,
  computeBestValuePick,
  computeCompareSnapshotValuation,
  computeCompareWinners,
  listingToCompareSnapshotData,
  parseCompareIdsParam,
} from "@/lib/compare/compareUtils";
import { ListingService } from "@/services/listingService";
import { getPlatformSettings, invalidatePlatformSettingsCache } from "@/lib/settings/platformSettings";
import { containsLikelySupportSecret, matchesSupportCaseInput, supportCaseInput, supportCaseUpdate, SUPPORT_TOPICS, SUPPORT_STATUSES } from "@/lib/support/cases";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";

const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8").replace(/\r\n/g, "\n");
}

function createMockListingSupabase(existing: { id: string; seller_id: string; status: string }) {
  let lastUpdatePayload: Record<string, any> | null = null;
  let activeOrder: { id: string; status: string } | null = null;

  const client: any = {
    setActiveOrder(order: { id: string; status: string } | null) {
      activeOrder = order;
    },
    getLastUpdatePayload() {
      return lastUpdatePayload;
    },
    from(table: string) {
      if (table === "listings") {
        let mode: "select" | "update" = "select";
        const builder: any = {
          select() {
            return builder;
          },
          update(payload: Record<string, any>) {
            mode = "update";
            lastUpdatePayload = payload;
            return builder;
          },
          eq() {
            return builder;
          },
          is() {
            return builder;
          },
          single() {
            if (mode === "update") {
              return Promise.resolve({
                data: { ...existing, ...lastUpdatePayload },
                error: null,
              });
            }
            return Promise.resolve({ data: existing, error: null });
          },
        };
        return builder;
      }

      if (table === "orders") {
        const builder: any = {
          select() {
            return builder;
          },
          eq() {
            return builder;
          },
          not() {
            return builder;
          },
          maybeSingle() {
            return Promise.resolve({ data: activeOrder, error: null });
          },
        };
        return builder;
      }

      throw new Error(`Unexpected table access in mock: ${table}`);
    },
  };

  return client;
}

test("adminAuth enforces RBAC and revokes access for suspended admins", () => {
  assert.equal(isSuperAdminEmail("brianokibo@gmail.com"), true);
  assert.equal(isSuperAdminEmail("other@example.com"), false);

  assert.equal(isUserAdmin("brianokibo@gmail.com", "user", false), true);
  assert.equal(isUserAdmin("brianokibo@gmail.com", "super_admin", true), false);
  assert.equal(isUserAdmin("mod@example.com", "admin", false), true);
  assert.equal(isUserAdmin("mod@example.com", "admin", true), false);
  assert.equal(isUserAdmin("buyer@example.com", "user", false), false);
  assert.equal(isUserAdmin(undefined, undefined, false), false);
});

test("security guards validate UUIDs, magic bytes, phone masking, and secret equality", () => {
  assert.equal(isValidUuid("550e8400-e29b-41d4-a716-446655440000"), true);
  assert.equal(isValidUuid("not-a-uuid"), false);
  assert.equal(sanitizeTransactionId("ws_CO_12345-abc;drop table"), "ws_CO_12345-abcdroptable");

  assert.equal(maskPhoneNumber("254712345678"), "254712***678");
  assert.equal(maskPhoneNumber("123"), "***");

  assert.equal(timingSafeCompare("secret-token", "secret-token"), true);
  assert.equal(timingSafeCompare("secret-token", "secret-tokeN"), false);
  assert.equal(timingSafeCompare("short", "longer"), false);

  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  assert.deepEqual(verifyImageMagicBytes(pngHeader), {
    valid: true,
    detectedExt: "png",
    detectedMime: "image/png",
  });

  const fakeSvg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
  assert.equal(verifyImageMagicBytes(fakeSvg).valid, false);
});

test("publicSanitizer and chatFilter redact leaked contact PII and off-platform lures", () => {
  assert.equal(sanitizePublicUsername("okibo@gmail.com"), "okibo");
  assert.equal(redactAccidentalPii("Call 0712345678 or mail foo@bar.com").includes("0712345678"), false);
  assert.equal(redactAccidentalPii("Call 0712345678 or mail foo@bar.com").includes("foo@bar.com"), false);

  assert.equal(detectProhibitedOffPlatformContent("DM me on WhatsApp 0712345678").isBlocked, true);
  assert.equal(detectProhibitedOffPlatformContent("Clean squad with Vieira and Gullit").isBlocked, false);
});

test("passwordPolicy matches Supabase Auth complexity configuration", () => {
  assert.equal(evaluatePasswordPolicy("short1!A").isValid, true);
  assert.equal(evaluatePasswordPolicy("Ab1!").isValid, false);
  assert.equal(evaluatePasswordPolicy("lowercase1!").hasUppercase, false);
  assert.equal(evaluatePasswordPolicy("UPPERCASE1!").hasLowercase, false);
  assert.equal(evaluatePasswordPolicy("NoNumber!").hasNumber, false);
  assert.equal(evaluatePasswordPolicy("NoSymbol123").hasSymbol, false);
});

test("ListingService.updateListing blocks seller status tampering and strips restricted fields", async () => {
  const sellerId = "11111111-1111-4111-8111-111111111111";
  const listingId = "22222222-2222-4222-8222-222222222222";

  // 1. Seller cannot self-publish a pending_review listing
  const pendingMock = createMockListingSupabase({
    id: listingId,
    seller_id: sellerId,
    status: "pending_review",
  });
  const pendingService = new ListingService(pendingMock);
  await assert.rejects(
    () => pendingService.updateListing(listingId, sellerId, { status: "published" }, undefined, false),
    /Pending review listings cannot be self-published/i
  );

  // 2. Seller cannot mark a published listing as sold or in_escrow
  const publishedMock = createMockListingSupabase({
    id: listingId,
    seller_id: sellerId,
    status: "published",
  });
  const publishedService = new ListingService(publishedMock);
  await assert.rejects(
    () => publishedService.updateListing(listingId, sellerId, { status: "sold" }, undefined, false),
    /cannot be manually set to sold or in_escrow/i
  );

  // 3. Seller payload cannot spoof verification_status, is_featured, or seller_id
  await publishedService.updateListing(
    listingId,
    sellerId,
    {
      title: "Updated Squad",
      is_featured: true,
      verification_status: "verified",
      seller_id: "99999999-9999-4999-8999-999999999999",
    } as any,
    undefined,
    false
  );
  const sentPayload = publishedMock.getLastUpdatePayload();
  assert.ok(sentPayload);
  assert.equal(sentPayload.title, "Updated Squad");
  assert.equal("is_featured" in sentPayload, false);
  assert.equal("verification_status" in sentPayload, false);
  assert.equal("seller_id" in sentPayload, false);

  // 4. Admin can reinstate pending_review -> published
  await pendingService.updateListing(listingId, "admin-id", { status: "published" }, undefined, true);
  assert.equal(pendingMock.getLastUpdatePayload()?.status, "published");
});

test("Regression guards for profile upsert bug, scammer check constraint, and user_roles sync", () => {
  const profilePage = readRepoFile("src/app/profile/page.tsx");
  assert.equal(profilePage.includes('.from("profiles").upsert('), false);
  assert.equal(profilePage.includes('fetch("/api/profile"'), true);

  const profileRoute = readRepoFile("src/app/api/profile/route.ts");
  assert.equal(profileRoute.includes('.from("profiles").update('), true);
  assert.equal(profileRoute.includes('.from("user_roles")'), true);

  const adminListingsRoute = readRepoFile("src/app/api/admin/listings/route.ts");
  assert.equal(adminListingsRoute.includes('status: "archived"'), true);
  assert.equal(adminListingsRoute.includes('status: "cancelled"'), false);

  const scammersRoute = readRepoFile("src/app/api/admin/scammers/route.ts");
  assert.equal(scammersRoute.includes('action === "remove" ? "appealed_removed" : "dismissed"'), true);
  assert.equal(scammersRoute.includes('isSafePublicIncidentSummary'), true);
  assert.equal(scammersRoute.includes('verified_status: "rejected"'), false);

  const scammerTab = readRepoFile("src/components/admin/AdminScammerTab.tsx");
  assert.equal(scammerTab.includes('id: "dismissed"'), true);

  const adminUsersRoute = readRepoFile("src/app/api/admin/users/route.ts");
  assert.equal(adminUsersRoute.includes('.from("user_roles")'), true);
  assert.equal(adminUsersRoute.includes("admin_suspend_user_atomic"), true);

  const emailAlert = readRepoFile("src/lib/notifications/emailAlert.ts");
  assert.equal(emailAlert.includes("8-digit"), true);
  assert.equal(emailAlert.includes("60 minutes"), true);
  assert.equal(emailAlert.includes("6-digit"), false);

  const offersRoute = readRepoFile("src/app/api/offers/route.ts");
  assert.equal(offersRoute.includes("MEMORY_OFFERS"), false);

  const wantedRoute = readRepoFile("src/app/api/wanted/route.ts");
  assert.equal(wantedRoute.includes("memoryRequests"), false);
});

test("Admin money-flow reconciliation gates hold (statement evidence, super admin, audit)", () => {
  const evidence = readRepoFile("src/lib/security/statementEvidence.ts");
  assert.equal(evidence.includes('statementOutcome: z.literal("no_transfer")'), true);
  assert.equal(evidence.includes("evidenceNote"), true);

  const ordersRoute = readRepoFile("src/app/api/admin/orders/route.ts");
  assert.equal(ordersRoute.includes('ctx.isSuperAdmin'), true);
  assert.equal(ordersRoute.includes("ADMIN_CANCEL_ABANDONED_ORDER"), true);
  assert.equal(ordersRoute.includes("statement_reference"), true);
  assert.equal(ordersRoute.includes('.in("status", ["pending", "processing"])'), true);
  assert.equal(ordersRoute.includes('"payment_pending"'), true);
  assert.equal(ordersRoute.includes("initial_released_at"), true);

  const paymentsRoute = readRepoFile("src/app/api/admin/payments/route.ts");
  assert.equal(paymentsRoute.includes('ctx.isSuperAdmin'), true);
  assert.equal(paymentsRoute.includes("ADMIN_REJECT_MANUAL_PAYMENT"), true);
  assert.equal(paymentsRoute.includes("buyer_submitted_receipt"), true);
  assert.equal(paymentsRoute.includes('.is("checkout_request_id", null)'), true);

  const adminApi = readRepoFile("src/lib/security/adminApi.ts");
  assert.equal(adminApi.includes("getAuthenticatorAssuranceLevel"), true);
  assert.equal(adminApi.includes("ADMIN_MFA_REQUIRED"), true);
});

test("SEO 404 robots guards hold — bogus content serves one noindex, never index,follow", () => {
  // Exactly-one-robots-tag contract on 404s (CORRECTION-LIST item 5).
  // Next injects its own noindex when notFound() fires, so the root layout
  // and not-found component must contribute nothing that duplicates or
  // contradicts it.
  const rootLayout = readRepoFile("src/app/layout.tsx");
  assert.equal(
    /robots:\s*\{[^{}]*index:\s*true/.test(rootLayout),
    false,
    "Root layout must not set top-level robots index metadata (Next notFound already injects noindex)"
  );

  const notFound = readRepoFile("src/app/not-found.tsx");
  assert.equal(
    /(noindex|robots)/i.test(notFound),
    false,
    "Not-found page must not inject its own robots metadata (would double-count with Next's noindex)"
  );

  // generateMetadata must re-throw NEXT_* digests so notFound() is not
  // swallowed by a bare catch (the 404 would silently render as 200).
  for (const rel of [
    "src/app/(marketplace)/listings/[id]/page.tsx",
    "src/app/(marketplace)/orders/[id]/page.tsx",
    "src/app/(marketplace)/orders/[id]/chat/page.tsx",
    "src/app/(marketplace)/u/[username]/page.tsx",
  ]) {
    const src = readRepoFile(rel);
    assert.equal(
      src.includes('startsWith("NEXT_")') || src.includes('startsWith?.("NEXT_")'),
      true,
      `${rel} must re-throw NEXT_ digests inside generateMetadata`
    );
    assert.equal(src.includes("notFound()"), true, rel);
  }

  // The checkout route throws notFound() before a bare catch exists — that is
  // equally safe, so assert notFound() only.
  assert.equal(
    readRepoFile("src/app/(marketplace)/pay/[id]/page.tsx").includes("notFound()"),
    true,
    "checkout generateMetadata must call notFound() on bogus listing ids"
  );
});

test("Every isUserAdmin call passes is_suspended and SEO 404 guards remain intact", () => {
  const rootLoadingExists = fs.existsSync(path.join(ROOT, "src/app/loading.tsx"));
  assert.equal(rootLoadingExists, false);

  for (const rel of [
    "src/app/(marketplace)/listings/[id]/page.tsx",
    "src/app/(marketplace)/orders/[id]/page.tsx",
    "src/app/(marketplace)/u/[username]/page.tsx",
  ]) {
    const src = readRepoFile(rel);
    assert.equal(src.includes('startsWith("NEXT_")') || src.includes('startsWith?.("NEXT_")'), true, rel);
    assert.equal(src.includes("notFound()"), true, rel);
  }

  for (const rel of [
    "src/app/api/admin/recall-claims/route.ts",
    "src/app/api/listings/[id]/route.ts",
    "src/app/api/listings/availability/route.ts",
    "src/app/api/news/route.ts",
    "src/app/api/news/[id]/route.ts",
    "src/app/api/offers/route.ts",
    "src/app/api/tournaments/route.ts",
    "src/app/api/tournaments/brackets/route.ts",
    "src/app/api/tournaments/matches/route.ts",
    "src/lib/security/guards.ts",
  ]) {
    const src = readRepoFile(rel);
    assert.equal(
      src.includes("is_suspended") || src.includes("requireAdminContext"),
      true,
      `${rel} must check is_suspended`
    );
  }

  const newsPage = readRepoFile("src/app/(marketplace)/news/[slug]/page.tsx");
  assert.equal(newsPage.includes("isValidNewsIdentifier(slug)"), true);
  assert.equal(newsPage.includes("notFound()"), true);
  assert.equal(newsPage.includes("safelyDecodeSlug"), false, "Next.js route params are already decoded");
  assert.equal(newsPage.includes("recordView(article.id)"), true);

  const migrationSql = readRepoFile("supabase/migrations/20261129_security_and_integrity_hardening.sql");
  assert.equal(
    migrationSql.includes("REVOKE INSERT, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON public.profiles FROM anon, authenticated;"),
    true
  );
  assert.equal(migrationSql.includes("REVOKE UPDATE ON public.profiles FROM anon;"), true);
  assert.equal(migrationSql.includes("ALTER EXTENSION"), false);

  const anonRlsMigration = readRepoFile("supabase/migrations/20261129165458_fix_anon_listings_rls.sql");
  assert.equal(anonRlsMigration.includes('CREATE POLICY "Public published listings viewable"'), true);
  assert.equal(anonRlsMigration.includes("TO anon"), true);

  const homePageSrc = readRepoFile("src/app/page.tsx");
  assert.equal(homePageSrc.includes("Promise.allSettled"), true);
  assert.equal(homePageSrc.includes("listingsLoadError"), true);
});

test("Site-wide visual, asset, and UX regression guards hold", () => {
  const walkTs = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkTs(rel));
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(rel);
    }
    return out;
  };

  for (const rel of walkTs("src")) {
    const src = readRepoFile(rel);
    assert.equal(
      /\bshadow-sx-(elevated|card)\b/.test(src),
      false,
      `${rel} must not reference undefined Tailwind shadow-sx-* tokens`
    );
    assert.equal(
      src.includes("bg-sx-ink text-white"),
      false,
      `${rel} must use bg-sx-contrast text-sx-contrast-fg instead of bg-sx-ink text-white`
    );
    for (const m of Array.from(src.matchAll(/["'](\/images\/[^"']+\.(?:jpg|jpeg|png|webp|svg|gif))["']/g))) {
      const assetPath = path.join(ROOT, "public", m[1].replace(/^\//, ""));
      assert.equal(
        fs.existsSync(assetPath),
        true,
        `${rel} references missing public asset ${m[1]}`
      );
    }
    for (const m of Array.from(src.matchAll(/["'](\/videos\/[^"']+\.(?:mp4|webm|jpg|jpeg|png|webp))["']/g))) {
      const assetPath = path.join(ROOT, "public", m[1].replace(/^\//, ""));
      assert.equal(
        fs.existsSync(assetPath),
        true,
        `${rel} references missing public video/poster asset ${m[1]}`
      );
    }
  }

  for (const adaptiveRel of [
    "src/app/seller/verification/page.tsx",
    "src/app/admin/verifications/page.tsx",
    "src/components/marketplace/VerifiedSellerBadge.tsx",
    "src/components/marketplace/TrustBadgeGuide.tsx",
    "src/components/admin/AdminAvailabilityPingsPanel.tsx",
    "src/components/admin/AdminWhatsAppChannelQueue.tsx",
  ]) {
    const adaptiveSrc = readRepoFile(adaptiveRel);
    assert.equal(
      /\btext-(?:emerald|amber|sky|rose)-[123]00\b/.test(adaptiveSrc),
      false,
      `${adaptiveRel} must use theme-adaptive sx-* text tokens instead of low-contrast light-mode dark-only colors`
    );
  }

  assert.equal(readRepoFile("src/components/layout/Header.tsx").includes("isUserAdmin"), true);
  assert.equal(readRepoFile("src/app/(marketplace)/orders/[id]/page.tsx").includes("isUserAdmin"), true);
  assert.equal(readRepoFile("src/app/(marketplace)/orders/[id]/chat/page.tsx").includes("isUserAdmin"), true);
  assert.equal(readRepoFile("src/app/(marketplace)/pay/[id]/page.tsx").includes('listing.status !== "published"'), true);
  assert.equal(readRepoFile("src/app/(marketplace)/news/[slug]/page.tsx").includes("safeNewsLink"), true);

  // Walkthrough clip & legal TOC regression checks
  const clipPath = path.join(ROOT, "public/videos/konami-id-escrow-guide.webp");
  assert.equal(fs.existsSync(clipPath), true, "Animated escrow walkthrough WebP must exist");
  const clipBuf = fs.readFileSync(clipPath);
  assert.equal(clipBuf.length > 50_000 && clipBuf.length <= 512 * 1024, true, "Walkthrough WebP must be 50KB-512KB");
  assert.equal(clipBuf.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(clipBuf.subarray(8, 12).toString("ascii"), "WEBP");
  assert.equal(clipBuf.includes(Buffer.from("ANIM")), true, "Walkthrough WebP must contain ANIM frames");

  const privacySrc = readRepoFile("src/app/privacy/page.tsx");
  const termsSrc = readRepoFile("src/app/terms/page.tsx");
  const sellerGuideSrc = readRepoFile("src/app/seller/guidelines/page.tsx");
  const fraudPolicySrc = readRepoFile("src/app/fraud-prevention/page.tsx");
  const policiesHubSrc = readRepoFile("src/app/policies/page.tsx");
  const footerSrc = readRepoFile("src/components/layout/Footer.tsx");
  assert.equal(privacySrc.includes('id="cookies-adsense"'), true);
  assert.equal(termsSrc.includes('id="delivery-inspection"'), true);
  assert.equal(sellerGuideSrc.includes('id="clean-konami-id"'), true);
  assert.equal(fraudPolicySrc.includes('id="verified-receipts"'), true);
  assert.equal(policiesHubSrc.includes('id="policy-directory"'), true);
  assert.equal(footerSrc.includes("SITE_POLICIES"), true);
  assert.equal(footerSrc.includes("footerLabel"), true);
  assert.equal(footerSrc.includes("shouldShowFooter"), true);
  assert.equal(footerSrc.includes("Manage cookies"), true);

  // Clean minimal footer appears only on primary public discovery/editorial/info pages
  for (const visibleRoute of ["/", "/index", "/index/", "/browse", "/browse/", "/marketplace", "/news", "/news/guide-1", "/blog", "/tournaments", "/about", "/contact"]) {
    assert.equal(shouldShowFooter(visibleRoute), true, `Expected footer on ${visibleRoute}`);
  }
  assert.equal(normalizeAppPathname("/index"), "/");
  assert.equal(normalizeAppPathname("/index/"), "/");
  assert.equal(normalizeAppPathname("/browse/"), "/browse");
  assert.equal(shouldShowFooter(null), false);
  assert.equal(shouldShowFooter(undefined), false);
  for (const hiddenRoute of [
    "/login",
    "/register",
    "/dashboard/buyer",
    "/orders/123",
    "/orders/123/chat",
    "/pay/123",
    "/listings/123",
    "/seller/create-listing",
    "/admin",
    "/scammer-check",
    "/compare",
    "/wanted",
    "/tournaments/host",
    "/policies",
    "/terms",
    "/privacy",
    "/pricing",
  ]) {
    assert.equal(shouldShowFooter(hiddenRoute), false, `Expected footer hidden on ${hiddenRoute}`);
  }
});

test("Page 1 smart query parser, spotlight deduplication, market tiers, and public sanitizer hold", () => {
  // 1. Multi-token natural search parser
  const parsedMulti = parseSquadQuery("gullit ios under 3k 3200+ swap");
  assert.equal(parsedMulti.platform, "ios");
  assert.equal(parsedMulti.maxPrice, 3000);
  assert.equal(parsedMulti.minStrength, 3200);
  assert.equal(parsedMulti.allowsSwap, true);
  assert.equal(parsedMulti.searchText, "gullit");
  assert.equal(parsedMulti.hasStructuredFilters, true);
  assert.equal(
    parsedMulti.browseHref,
    "/browse?search=gullit&platform=ios&maxPrice=3000&minStrength=3200&swap=1"
  );

  const parsedEpics = parseSquadQuery("android under 1500 10+ epics cheapest");
  assert.equal(parsedEpics.platform, "android");
  assert.equal(parsedEpics.maxPrice, 1500);
  assert.equal(parsedEpics.minEpics, 10);
  assert.equal(parsedEpics.sortBy, "price_asc");
  assert.equal(parsedEpics.searchText, "");

  const parsedPlain = parseSquadQuery("Maldini");
  assert.equal(parsedPlain.hasStructuredFilters, false);
  assert.equal(parsedPlain.searchText, "Maldini");

  // 2. Public sanitizer omits internal moderation & reservation IDs
  const sanitized = sanitizeListingForPublic({
    id: "listing-1",
    seller_id: "seller-1",
    title: "3200 OVR Squad call 0712345678",
    description: "Clean account",
    price: 1500,
    currency: "KES",
    platform: "android",
    game_version: "v4.0.0",
    region: "Global",
    account_level: 1,
    overall_team_strength: 3200,
    gp_balance: 0,
    coin_balance: 100,
    efootball_points: 0,
    contract_renewal_tickets: 0,
    booster_tokens: 0,
    training_programs: 0,
    player_slots: 500,
    legend_players_count: 0,
    epic_players_count: 10,
    big_time_players_count: 0,
    highlight_players_count: 0,
    featured_players_count: 0,
    key_players_list: [],
    manager_name: null,
    formation: null,
    primary_playstyle: "quick_counter",
    possession_rating: 70,
    quick_counter_rating: 88,
    long_ball_counter_rating: 70,
    out_wide_rating: 70,
    long_ball_rating: 70,
    current_division: 1,
    highest_division: 1,
    dream_team_name: null,
    matches_played: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    goals_scored: 0,
    goals_conceded: 0,
    account_age_months: 12,
    konami_id_status: "linked_changeable",
    linked_email_status: "transferable_full_access",
    status: "published",
    verification_status: "rejected",
    verification_notes: "Internal duplicate hash mismatch note",
    reserved_order_id: "99999999-9999-4999-8999-999999999999",
    views_count: 0,
    favorites_count: 0,
    is_featured: false,
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
    deleted_at: null,
  });
  assert.equal("verification_notes" in sanitized, false);
  assert.equal("reserved_order_id" in sanitized, false);
  assert.equal(sanitized.title.includes("0712345678"), false);

  // 3. Spotlight deduplication + market tier computation
  const dupA: any = {
    id: "dup-1",
    seller_id: "s-rtech",
    title: "3183 OVR Android Squad",
    price: 400,
    platform: "android",
    overall_team_strength: 3183,
    epic_players_count: 6,
    big_time_players_count: 0,
    allows_swap: false,
    images: [{ id: "i1", image_url: "/images/sx-hero-banner.jpg", is_primary: true, display_order: 0 }],
    seller: { completed_sales_count: 0, is_verified_seller: false },
  };
  const dupB = { ...dupA, id: "dup-2" };
  const provenTop = {
    ...dupA,
    id: "top-1",
    seller_id: "s-okibo",
    title: "3269 OVR 25-Epic Squad",
    price: 5000,
    overall_team_strength: 3269,
    epic_players_count: 25,
    allows_swap: true,
    seller: { completed_sales_count: 2, is_verified_seller: false },
  };
  const spotlight = selectSpotlightSquads([dupA, dupB, provenTop], 4);
  assert.equal(spotlight.length, 2);
  assert.equal(spotlight[0].id, "top-1");

  const provenSecond = {
    ...dupA,
    id: "top-2",
    seller_id: "s-okibo-2",
    title: "3190 OVR Android Squad",
    price: 900,
    overall_team_strength: 3190,
    epic_players_count: 8,
    allows_swap: false,
    seller: { completed_sales_count: 1, is_verified_seller: true },
  };
  const tiers = computeHomeMarketTiers([dupA, provenTop, provenSecond]);
  assert.equal(tiers.some((t) => t.id === "budget" && t.floorPriceKes === 400), true);
  assert.equal(tiers.some((t) => t.id === "meta" && t.count === 1), true);
  assert.equal(tiers.some((t) => t.id === "trusted" && t.count === 2), true);
  // The paused-swap tier is intentionally no longer emitted to buyers.
  assert.equal(tiers.some((t) => (t as { id: string }).id === "swap"), false);

  // 4. Deterministic pulse timestamp & recent activity SQL migration guard
  assert.equal(
    formatRelativePulseTime("2026-11-29T10:00:00.000Z", Date.parse("2026-11-29T12:30:00.000Z")),
    "2h ago"
  );
  const pulseMigration = readRepoFile("supabase/migrations/20261129171613_add_public_recent_activity_rpc.sql");
  assert.equal(pulseMigration.includes("get_public_recent_activity()"), true);
  assert.equal(pulseMigration.includes("GRANT EXECUTE ON FUNCTION public.get_public_recent_activity() TO anon, authenticated"), true);

  const cacheSrc = readRepoFile("src/lib/cache/publicHomepageCache.ts");
  assert.equal(cacheSrc.includes("unstable_cache"), true);
  assert.equal(cacheSrc.includes("PUBLIC_HOMEPAGE_TAG"), true);
});

test("Page 2 browse filter validation, tokenizer, API parity, and HTML guards hold", () => {
  // 1. Unknown enums and malformed integers must be dropped cleanly
  const badQuery = parseListingFilterParams({
    platform: "invalid_console" as any,
    playstyle: "bogus_style" as any,
    sortBy: "hacked" as any,
    minStrength: "abc",
    minCoins: "-50",
    minEpics: "NaN",
    minPrice: "5000",
    maxPrice: "1000",
    page: "0",
    swap: "1",
    search: "  Tevez Puskas  ",
  });
  assert.equal(badQuery.platform, undefined);
  assert.equal(badQuery.playstyle, undefined);
  assert.equal(badQuery.sortBy, "newest");
  assert.equal(badQuery.minStrength, undefined);
  assert.equal(badQuery.minCoins, undefined);
  assert.equal(badQuery.minEpics, undefined);
  assert.equal(badQuery.priceRangeInverted, true);
  assert.equal(badQuery.minPrice, undefined);
  assert.equal(badQuery.maxPrice, undefined);
  assert.equal(badQuery.page, 1);
  assert.equal(badQuery.allowsSwap, true);
  assert.equal(badQuery.search, "Tevez Puskas");

  // 2. Valid params parse accurately
  const validQuery = parseListingFilterParams(
    new URLSearchParams("platform=ios&minPrice=500&maxPrice=3000&minCoins=100&sortBy=price_asc&page=2")
  );
  assert.equal(validQuery.platform, "ios");
  assert.equal(validQuery.minPrice, 500);
  assert.equal(validQuery.maxPrice, 3000);
  assert.equal(validQuery.priceRangeInverted, false);
  assert.equal(validQuery.minCoins, 100);
  assert.equal(validQuery.sortBy, "price_asc");
  assert.equal(validQuery.page, 2);

  // 3. Multi-word search tokenizer strips PostgREST delimiters safely
  assert.deepEqual(tokenizeSearchQuery("Blitz, (Del) Piero%"), {
    cleanedPhrase: "Blitz Del Piero",
    tokens: ["Blitz", "Del", "Piero"],
  });
  assert.deepEqual(tokenizeSearchQuery("3200+"), {
    cleanedPhrase: "3200+",
    minOvrPlus: 3200,
    tokens: [],
  });
  assert.deepEqual(tokenizeSearchQuery("messi Messi MESSI 111"), {
    cleanedPhrase: "messi Messi MESSI 111",
    tokens: ["messi", "111"],
  });

  // 4. Middleware edge HEAD count & /api/listings validation parity
  const middlewareSrc = readRepoFile("src/middleware.ts");
  assert.equal(middlewareSrc.includes("deleted_at=is.null"), true);

  const listingsApiSrc = readRepoFile("src/app/api/listings/route.ts");
  assert.equal(listingsApiSrc.includes("parseListingFilterParams"), true);

  // 5. No nested <Link><Button> interactive controls on /browse routes or grid
  for (const rel of [
    "src/app/(marketplace)/browse/page.tsx",
    "src/components/marketplace/ListingGrid.tsx",
    "src/components/marketplace/QuickInspectDrawer.tsx",
    "src/app/(marketplace)/browse/error.tsx",
  ]) {
    const src = readRepoFile(rel);
    assert.equal(
      /<Link\b[^>]*>[\s\S]{0,120}<Button\b/.test(src),
      false,
      `${rel} must not nest <Button> inside <Link>`
    );
  }

  // 6. Extended Page 2 features: konami filter, epics_desc sort, dynamic facets, saved search matcher, duplicate grouping, wanted prefill
  const konamiSortQuery = parseListingFilterParams(
    new URLSearchParams("konami=unlinked&sortBy=epics_desc&platform=ios&maxPrice=3000")
  );
  assert.equal(konamiSortQuery.konamiStatus, "unlinked");
  assert.equal(konamiSortQuery.sortBy, "epics_desc");
  assert.equal(
    parseListingFilterParams({ konami: "bogus" }).konamiStatus,
    undefined
  );

  const facetEntries: BrowseFacetEntry[] = [
    {
      id: "l1",
      title: "3240 OVR 20-Epic (Maddison & Sneijder) Android Squad",
      description: "Clean unlinked squad",
      price: 2100,
      platform: "android",
      primary_playstyle: "long_ball_counter",
      overall_team_strength: 3240,
      coin_balance: 100,
      epic_players_count: 20,
      big_time_players_count: 0,
      allows_swap: true,
      konami_id_status: "unlinked",
      manager_name: "Jose Mourinho",
      dream_team_name: null,
      key_players_list: ["Maddison", "Sneijder"],
    },
    {
      id: "l2",
      title: "3248 OVR Quick Counter iOS Squad",
      description: "Ready",
      price: 2500,
      platform: "ios",
      primary_playstyle: "quick_counter",
      overall_team_strength: 3248,
      coin_balance: 200,
      epic_players_count: 10,
      big_time_players_count: 0,
      allows_swap: false,
      konami_id_status: "linked_changeable",
      manager_name: "CAPELLO",
      dream_team_name: null,
      key_players_list: ["Del Piero"],
    },
  ];

  const facets = computeBrowseFacets(facetEntries);
  assert.equal(facets.totalLive, 2);
  assert.equal(facets.presetCounts.unlinked, 1);
  assert.equal(facets.presetCounts.changeable, 1);
  assert.equal(facets.presetCounts.ios, 1);
  assert.equal(facets.topManagers.some((m) => m.value === "Mourinho" && m.count === 1), true);
  assert.equal(facets.topPlayers.some((p) => p.value === "Del Piero" && p.count === 1), true);
  assert.equal(
    matchesListingFacet(facetEntries[0], {
      platform: "android",
      konamiStatus: "unlinked",
      search: "Sneijder",
      maxPrice: 2500,
    }),
    true
  );
  assert.equal(
    matchesListingFacet(facetEntries[0], { konamiStatus: "linked_changeable" }),
    false
  );

  // Saved search matcher aligns cleanly with Page 2 filter semantics
  assert.equal(
    savedSearchMatchesListing(
      {
        search_query: "Del Piero",
        filters: { platform: "ios", maxPrice: 3000, konamiStatus: "linked_changeable" },
      },
      facetEntries[1]
    ),
    true
  );
  assert.equal(
    savedSearchMatchesListing(
      {
        search_query: "Del Piero",
        filters: { platform: "android", maxPrice: 3000 },
      },
      facetEntries[1]
    ),
    false
  );

  // Duplicate grouping + market snapshot + Wanted prefill URL
  const mockL1: any = { ...facetEntries[0], seller_id: "rtech" };
  const mockL1Dup: any = { ...facetEntries[0], id: "l1-dup", seller_id: "rtech" };
  const mockL2: any = { ...facetEntries[1], seller_id: "seller-2" };
  const grouped = groupDuplicateReposts([mockL1, mockL1Dup, mockL2]);
  assert.equal(grouped.primary.length, 2);
  assert.equal(grouped.hiddenDuplicates.length, 1);
  assert.equal(grouped.duplicateIds.has("l1-dup"), true);

  const snap = computeMarketSnapshot([mockL1, mockL1Dup, mockL2]);
  assert.ok(snap);
  assert.equal(snap.minPrice, 2100);
  assert.equal(snap.maxPrice, 2500);
  assert.equal(snap.medianPrice, 2100);
  assert.equal(snap.peakOvr, 3248);
  assert.equal(snap.peakEpics, 20);

  assert.equal(
    buildPreFilledWantedHref({
      platform: "ios",
      maxPrice: 3000,
      minStrength: 3200,
      search: "Gullit",
    }),
    "/wanted?post=1&platform=ios&minStrength=3200&maxPrice=3000&search=Gullit"
  );

  const savedSearchMigration = readRepoFile("supabase/migrations/20261129195441_enable_saved_searches_policies.sql");
  assert.equal(savedSearchMigration.includes("saved_searches_select_own"), true);
  assert.equal(savedSearchMigration.includes("auth.uid() = user_id"), true);

  // 7. Fuzzy/alias normalization across real seller typos, Wanted Board matching, and Page 1 unlinked parser
  const parsedUnlinked = parseSquadQuery("android unlinked under 2k");
  assert.equal(parsedUnlinked.platform, "android");
  assert.equal(parsedUnlinked.maxPrice, 2000);
  assert.equal(parsedUnlinked.konamiStatus, "unlinked");
  assert.equal(parsedUnlinked.browseHref, "/browse?platform=android&maxPrice=2000&konami=unlinked");

  assert.equal(expandSearchTokenAliases("Bergkamp").includes("bargkamp"), true);
  assert.equal(expandManagerFilterAliases("Beckenbauer").includes("backenbauer"), true);
  assert.equal(expandSearchTokenAliases("Davids", { forPostgrestIlike: true }).includes("david_s"), true);

  const typoEntryA: BrowseFacetEntry = {
    id: "typo-1",
    title: "3200 OVR Double Booster Dennis Bargkamp",
    description: "With Steven Gerald and edger David's plus Van Baten",
    price: 1800,
    platform: "android",
    primary_playstyle: "quick_counter",
    overall_team_strength: 3200,
    coin_balance: 50,
    epic_players_count: 10,
    big_time_players_count: 0,
    allows_swap: true,
    konami_id_status: "unlinked",
    manager_name: "F.Backenbauer",
    dream_team_name: null,
    key_players_list: ["Dennis Bargkamp", "Steven Gerald", "edger David's", "k.kavaratskhelia"],
  };
  const typoEntryB: BrowseFacetEntry = {
    id: "typo-2",
    title: "3190 OVR Quick Counter",
    description: "Andry shevchenko gaol poacher",
    price: 1500,
    platform: "ios",
    primary_playstyle: "possession",
    overall_team_strength: 3190,
    coin_balance: 0,
    epic_players_count: 8,
    big_time_players_count: 0,
    allows_swap: false,
    konami_id_status: "linked_changeable",
    manager_name: "José morinho",
    dream_team_name: null,
    key_players_list: ["Andry shevchenko", "Johan Cryuff 89"],
  };

  assert.equal(matchesListingFacet(typoEntryA, { search: "Bergkamp" }), true);
  assert.equal(matchesListingFacet(typoEntryA, { search: "Gerrard" }), true);
  assert.equal(matchesListingFacet(typoEntryA, { search: "Edgar Davids" }), true);
  assert.equal(matchesListingFacet(typoEntryA, { search: "Van Basten" }), true);
  assert.equal(matchesListingFacet(typoEntryA, { search: "Kvaratskhelia" }), true);
  assert.equal(matchesListingFacet(typoEntryA, { manager: "Beckenbauer" }), true);
  assert.equal(matchesListingFacet(typoEntryB, { manager: "Mourinho" }), true);
  assert.equal(matchesListingFacet(typoEntryB, { search: "Cruyff" }), true);

  const typoFacets = computeBrowseFacets([typoEntryA, typoEntryB]);
  assert.equal(typoFacets.topManagers.some((m) => m.label === "Beckenbauer" && m.count === 1), true);
  assert.equal(typoFacets.topManagers.some((m) => m.label === "Mourinho" && m.count === 1), true);
  assert.equal(typoFacets.topPlayers.some((p) => p.label === "Bergkamp" && p.count === 1), true);
  assert.equal(typoFacets.topPlayers.some((p) => p.label === "Gerrard" && p.count === 1), true);
  assert.equal(typoFacets.topPlayers.some((p) => p.label === "Davids" && p.count === 1), true);

  const wantedMatch = countMatchingListingsForWanted([typoEntryA as any, typoEntryB as any], {
    preferred_platform: "android",
    min_overall_rating: 3180,
    budget_kes: 2000,
  });
  assert.equal(wantedMatch.count, 1);
  assert.equal(wantedMatch.browseHref, "/browse?platform=android&minStrength=3180&maxPrice=2000");

  // 8. Verify Page 1 QuickInspectDrawer, duplicate collapsing, and live CI WAF sharding
  const homeCatalogSrc = readRepoFile("src/components/home/HomeSquadCatalog.tsx");
  assert.equal(homeCatalogSrc.includes("QuickInspectDrawer"), true);
  assert.equal(homeCatalogSrc.includes("groupDuplicateReposts"), true);
  assert.equal(homeCatalogSrc.includes("konami=unlinked"), true);

  const ciSrc = readRepoFile(".github/workflows/ci.yml");
  assert.equal(ciSrc.includes("desktop-light"), true);
  assert.equal(ciSrc.includes("mobile-dark"), true);

  // 9. Verify unified checkout routing, real session view tracking, counter-accept API, and create-listing fixes
  assert.equal(
    suggestCanonicalListingText("Dennis Bargkamp, Steven Gerald, edger David's"),
    "Dennis Bergkamp, Steven Gerrard, Edgar Davids"
  );
  assert.equal(suggestCanonicalListingText("F. Backenbauer"), "F. Beckenbauer");
  assert.equal(suggestCanonicalListingText("Gullit, Vieira"), null);

  const buyNowSrc = readRepoFile("src/components/marketplace/BuyNowButton.tsx");
  assert.equal(buyNowSrc.includes("/pay/"), true);
  assert.equal(buyNowSrc.includes("/api/orders"), false);

  const createListingSrc = readRepoFile("src/app/seller/create-listing/page.tsx");
  assert.equal(createListingSrc.includes("Goes live immediately"), false);
  assert.equal(createListingSrc.includes("Submitted for quick admin review"), true);
  assert.equal(createListingSrc.includes("linked_changeable"), true);
  assert.equal(createListingSrc.includes("/seller/verification"), true);

  const offersApiSrc = readRepoFile("src/app/api/offers/route.ts");
  assert.equal(offersApiSrc.includes("buyer_accept_counter"), true);
  assert.equal(offersApiSrc.includes('.eq("status", "countered")'), true);

  const viewApiSrc = readRepoFile("src/app/api/listings/[id]/view/route.ts");
  assert.equal(viewApiSrc.includes("increment_listing_views"), true);
  assert.equal(viewApiSrc.includes("BOT_UA_PATTERN"), true);

  const listingServiceSrc = readRepoFile("src/services/listingService.ts");
  assert.equal(listingServiceSrc.includes("options?.trackView"), true);

  const compareWorkspaceSrc = readRepoFile("src/components/marketplace/CompareSquadsWorkspace.tsx");
  assert.equal(compareWorkspaceSrc.includes("Cost per Epic/BT"), true);
  assert.equal(compareWorkspaceSrc.includes("Key Players (Seller)"), true);

  const comparePageSrc = readRepoFile("src/app/(marketplace)/compare/page.tsx");
  assert.equal(comparePageSrc.includes("getListingsByIds"), true);
  assert.equal(comparePageSrc.includes("groupDuplicateReposts"), true);

  // 10. Homepage overhaul checks: hero telemetry, hot player tags, tier fallback, and de-duplicated sections
  const heroStats = computeHomeHeroStats([typoEntryA as any, typoEntryB as any], 10);
  assert.equal(heroStats.liveCount, 10);
  assert.equal(heroStats.unlinkedCount, 1);
  assert.equal(heroStats.floorPriceKes, 1500);
  assert.equal(heroStats.medianPriceKes, 1650);
  assert.equal(heroStats.peakOvr, 3200);

  const hotTags = extractHomeHotTags([typoEntryA as any, typoEntryB as any]);
  assert.equal(hotTags.some((t) => t.kind === "player" && t.label === "Bergkamp"), true);
  assert.equal(hotTags.some((t) => t.kind === "manager" && t.label === "Beckenbauer"), true);

  const tiersWithoutMultipleProven = computeHomeMarketTiers([
    { ...typoEntryA, price: 1100, epic_players_count: 18, big_time_players_count: 0, seller: { completed_sales_count: 1 } } as any,
    { ...typoEntryB, price: 2200, epic_players_count: 16, big_time_players_count: 0 } as any,
  ]);
  assert.equal(tiersWithoutMultipleProven.some((t) => t.id === "epics"), true);
  assert.equal(tiersWithoutMultipleProven.some((t) => t.id === "trusted"), false);

  const homePageSrc = readRepoFile("src/app/page.tsx");
  assert.equal(homePageSrc.includes("Protected On Both Sides"), false);
  assert.equal(homePageSrc.includes("Unlinked clean IDs"), true);
  assert.equal(homePageSrc.includes("computeHomeHeroStats"), true);

  // 11. Five Pro Features invariants: OCR Smart-Paste parser, Fair Value Comps, dHash distance,
  //     Spotlight Trust Boost, Duplicate Screenshot Block, Drop Alerts, and Dual-Sided Swap Escrow
  const pasted = parseEfootballSquadText(
    "Selling my 3218 OVR Android squad! 14 Epic & Big Time cards, Gullit, Vieira, Messi, Maldini. Manager Xabi Alonso 88. 650 coins. Clean Unlinked Konami ID. Price 3,500 KES"
  );
  assert.equal(pasted.overallTeamStrength, 3218);
  assert.equal(pasted.epicPlayersCount, 14);
  assert.equal(pasted.coinBalance, 650);
  assert.equal(pasted.platform, "android");
  assert.equal(pasted.konamiIdStatus, "unlinked");
  assert.equal(pasted.managerName, "Xabi Alonso 88");
  assert.equal(pasted.priceKes, 3500);
  assert.equal(pasted.keyPlayers.includes("Gullit"), true);
  assert.equal(pasted.keyPlayers.includes("Vieira"), true);

  assert.equal(hashDistance("01010101", "01010101"), 0);
  assert.equal(hashDistance("01010101", "01010100"), 1);

  const comps = computeListingFairValue(
    {
      overall_team_strength: 3210,
      epic_players_count: 12,
      coin_balance: 500,
      platform: "android",
      konami_id_status: "unlinked",
      price: 1500,
    },
    [
      { price: 2400, overall_team_strength: 3200, epic_players_count: 11, platform: "android" },
      { price: 2600, overall_team_strength: 3220, epic_players_count: 13, platform: "android" },
      { price: 2800, overall_team_strength: 3215, epic_players_count: 12, platform: "android" },
      { price: 2200, overall_team_strength: 3190, epic_players_count: 10, platform: "ios" },
    ]
  );
  assert.equal(comps.sampleSize, 4);
  assert.equal(comps.verdict, "steal");
  assert.ok(comps.fairPriceKes >= 2200 && comps.fairPriceKes <= 2800);

  const trustBoosted = selectSpotlightSquads([
    {
      id: "unverified-a",
      price: 2000,
      overall_team_strength: 3200,
      epic_players_count: 10,
      views_count: 20,
      seller: { is_efm_trust_verified: false },
      images: [{ image_url: "https://example.com/a.jpg" }],
    } as any,
    {
      id: "verified-b",
      price: 2000,
      overall_team_strength: 3190,
      epic_players_count: 10,
      views_count: 5,
      seller: { is_efm_trust_verified: true },
      images: [{ image_url: "https://example.com/b.jpg" }],
    } as any,
  ]);
  assert.equal(trustBoosted[0]?.id, "verified-b");

  const uploadSrc = readRepoFile("src/app/api/upload/route.ts");
  assert.equal(uploadSrc.includes("DUPLICATE_SCREENSHOT"), true);
  assert.equal(uploadSrc.includes("listing_image_fingerprints"), true);

  const escrowServiceSrc = readRepoFile("src/services/escrowService.ts");
  assert.equal(escrowServiceSrc.includes("confirmSwapSide"), false,
    "No legacy swap confirmation may call the purchase-only payout RPC");
  assert.equal(escrowServiceSrc.includes("swap_buyer_confirmed_at"), false,
    "No service method may write a swap payout confirmation while swaps are paused");
  assert.equal(escrowServiceSrc.includes("deliverySide"), true);

  const controllerSrc = readRepoFile("src/components/escrow/OrderEscrowController.tsx");
  assert.equal(controllerSrc.includes("2-Sided Swap Escrow Room"), true);
  assert.equal(controllerSrc.includes("/api/escrow/swap-confirm"), false,
    "No swap top-up may release through the legacy purchase-only payout path");
  assert.equal(controllerSrc.includes("Swap Delivery &amp; Confirmation Paused"), true);

  const dropAlertsSrc = readRepoFile("src/app/api/drop-alerts/route.ts");
  assert.equal(dropAlertsSrc.includes("guest_drop_alerts"), true);

  // 12. Page 3 (/listings/[id]) 20-point upgrades, de-clutter guards & 3 bonuses
  const stealIndex = computeSquadValueIndex(
    {
      overall_team_strength: 3255,
      epic_players_count: 25,
      coin_balance: 900,
      konami_id_status: "unlinked",
      screenshot_verified: true,
    },
    {
      askingPriceKes: 1100,
      fairPriceKes: 3500,
      fastSaleKes: 3000,
      maxRecommendedKes: 4100,
      kesPerEpic: 44,
      marketMedianKesPerEpic: 175,
      deltaPercent: -69,
      verdict: "steal",
      verdictLabel: "69% Below Market",
      priceDropPercent: null,
      sampleSize: 10,
    }
  );
  assert.equal(stealIndex.score >= 85, true);
  assert.equal(stealIndex.grade, "S-Tier Deal");

  const page3Src = readRepoFile("src/app/(marketplace)/listings/[id]/page.tsx");
  assert.equal(page3Src.includes("<FairValueMeter"), true);
  assert.equal(page3Src.includes("<ShareStatusCardButton"), true);
  assert.equal(page3Src.includes("<ListingEscrowTimeline"), true);
  assert.equal(page3Src.includes("<ListingSectionNav"), true);
  assert.equal(page3Src.includes("<CompareWithLastViewedButton"), true);
  assert.equal(page3Src.includes("computeSquadValueIndex"), true);
  assert.equal(page3Src.includes("lastSaleAgeLabel"), true);
  assert.equal(page3Src.includes("showReport={false}"), true);
  assert.equal(page3Src.includes("showQuickBids={true}"), true);
  assert.equal(page3Src.includes("Track Price Drop"), true);
  assert.equal(page3Src.includes("nonZeroTiers"), true);
  assert.equal(page3Src.includes("groupDuplicateReposts"), true);
  assert.equal(page3Src.includes("Compare Side-by-Side"), true);
  assert.equal(page3Src.includes("AdBanner"), false);

  // 13. Page 4 (/pay/[id]) checkout fixes: self-reservation detection, auto offer detection, manual Till self-serve & E.164 phone checks
  assert.equal(normalizePhoneNumber("0712 345 678").digits, "254712345678");
  assert.equal(normalizePhoneNumber("0110 123 456").isValid, true);
  assert.equal(normalizePhoneNumber("12345").isValid, false);

  const page4Src = readRepoFile("src/app/(marketplace)/pay/[id]/page.tsx");
  assert.equal(page4Src.includes("isReservedByCurrentUser"), true);
  assert.equal(page4Src.includes("isReservedByOther"), true);
  assert.equal(page4Src.includes("autoDetectedOffer"), true);
  assert.equal(page4Src.includes("computeSquadValueIndex"), true);
  assert.equal(page4Src.includes("hasPaymentAttempt"), true);

  const directCheckoutApiSrc = readRepoFile("src/app/api/payments/direct-checkout/route.ts");
  assert.equal(directCheckoutApiSrc.includes('paymentMode: z.enum(["stk", "manual"])'), true);
  assert.equal(directCheckoutApiSrc.includes("manualMode: true"), true);

  const ordersApiSrc = readRepoFile("src/app/api/orders/[id]/route.ts");
  assert.equal(ordersApiSrc.includes('rpc("cancel_unpaid_order_atomic"'), false,
    "Self-cancellation cannot prove an offline Till transfer did not happen");
  assert.equal(ordersApiSrc.includes('rpc("release_listing_reservation"'), false);

  const directCheckoutFormSrc = readRepoFile("src/components/marketplace/DirectCheckoutForm.tsx");
  assert.equal(directCheckoutFormSrc.includes("activePendingOrder"), true);
  assert.equal(directCheckoutFormSrc.includes('forceCheck: "true"'), true);
  assert.equal(directCheckoutFormSrc.includes("handleSubmitReceiptCode"), true);
  assert.equal(directCheckoutFormSrc.includes("handleReleaseHold"), false);
  assert.equal(directCheckoutFormSrc.includes("cancel_unpaid"), false);
  assert.equal(directCheckoutFormSrc.includes("manualInstructionsReady"), true);
  assert.equal(directCheckoutFormSrc.includes("direct-checkout-order-"), false,
    "Private orders are not published to Realtime; a status change is not provider proof");
  assert.equal(directCheckoutFormSrc.includes("checkout-buyer-name"), false);
  assert.equal(directCheckoutFormSrc.includes("What Happens After You Pay"), true);

  // 14. Page 5 (/compare) SSR ?ids= hydration, duplicate collapsing, Value Index & Best Value Pick
  const parsedCompareIds = parseCompareIdsParam(
    "EA667C18-B873-4EBA-8141-BBDCB95195E8,ea667c18-b873-4eba-8141-bbdcb95195e8,95a8b5fa-d4cf-4dcf-879b-493de6ce594b,not-a-uuid,11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222,33333333-3333-4333-8333-333333333333"
  );
  assert.deepEqual(parsedCompareIds, [
    "ea667c18-b873-4eba-8141-bbdcb95195e8",
    "95a8b5fa-d4cf-4dcf-879b-493de6ce594b",
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
  ]);
  assert.equal(buildCompareUrlPath([]), "/compare");
  assert.equal(
    buildCompareUrlPath(["ea667c18-b873-4eba-8141-bbdcb95195e8", "95a8b5fa-d4cf-4dcf-879b-493de6ce594b"]),
    "/compare?ids=ea667c18-b873-4eba-8141-bbdcb95195e8%2C95a8b5fa-d4cf-4dcf-879b-493de6ce594b"
  );

  const cmpSnapA = listingToCompareSnapshotData(
    {
      id: "ea667c18-b873-4eba-8141-bbdcb95195e8",
      title: "3255 OVR God Squad",
      price: 1100,
      currency: "KES",
      platform: "android",
      overall_team_strength: 3255,
      epic_players_count: 20,
      big_time_players_count: 5,
      coin_balance: 900,
      gp_balance: 500000,
      highest_division: 1,
      current_division: 1,
      konami_id_status: "unlinked",
      allows_swap: false,
      screenshot_verified: true,
      seller: { username: "verified_seller", is_efm_trust_verified: true, completed_sales_count: 3 },
    } as any,
    "3255 OVR God Squad"
  );
  const cmpSnapB = listingToCompareSnapshotData(
    {
      id: "95a8b5fa-d4cf-4dcf-879b-493de6ce594b",
      title: "3180 OVR Starter",
      price: 2500,
      currency: "KES",
      platform: "ios",
      overall_team_strength: 3180,
      epic_players_count: 5,
      big_time_players_count: 0,
      coin_balance: 100,
      gp_balance: 100000,
      highest_division: 3,
      current_division: 4,
      konami_id_status: "linked",
      allows_swap: true,
      screenshot_verified: false,
      seller: { username: "other_seller", is_efm_trust_verified: false, completed_sales_count: 0 },
    } as any,
    "3180 OVR Starter"
  );
  const cmpCompsPool = [cmpSnapA, cmpSnapB].map((s) => ({
    price: s.price,
    overall_team_strength: s.overall_team_strength,
    epic_players_count: s.epic_players_count + s.big_time_players_count,
    platform: s.platform,
    konami_id_status: s.konami_id_status,
  }));
  const cmpValuations = {
    [cmpSnapA.id]: computeCompareSnapshotValuation(cmpSnapA, cmpCompsPool),
    [cmpSnapB.id]: computeCompareSnapshotValuation(cmpSnapB, cmpCompsPool),
  };
  const cmpWinners = computeCompareWinners([cmpSnapA, cmpSnapB], cmpValuations);
  assert.equal(cmpWinners.lowestPrice, 1100);
  assert.equal(cmpWinners.highestOvr, 3255);
  assert.equal(cmpWinners.mostStackedCards, 25);
  assert.equal(cmpWinners.highestValueIndex, cmpValuations[cmpSnapA.id].valueIndex.score);
  const cmpBestPick = computeBestValuePick([cmpSnapA, cmpSnapB], cmpValuations);
  assert.equal(cmpBestPick?.snapshot.id, cmpSnapA.id);

  assert.equal(listingServiceSrc.includes("getListingsByIds"), true);
  const compareListingsApiSrc = readRepoFile("src/app/api/listings/route.ts");
  assert.equal(compareListingsApiSrc.includes("parseCompareIdsParam"), true);
  assert.equal(compareListingsApiSrc.includes("getListingsByIds"), true);
  assert.equal(compareWorkspaceSrc.includes("Value Index"), true);
  assert.equal(compareWorkspaceSrc.includes("Only Show Differences"), true);
  assert.equal(compareWorkspaceSrc.includes("Ask Clan"), true);
  assert.equal(compareWorkspaceSrc.includes("Unlinked Clean IDs"), true);
  assert.equal(compareWorkspaceSrc.includes("window.history.replaceState"), true);

  // 15. Page 6 (/orders/[id] & /orders/[id]/chat) lifecycle completeness, contrast, payment parity & privacy guards
  const orderServiceSrc = readRepoFile("src/services/orderService.ts");
  assert.equal(orderServiceSrc.includes("sanitizeListingForPublic"), true);
  assert.equal(orderServiceSrc.includes("sanitizePublicSellerProfile"), true);

  const page6Src = readRepoFile("src/app/(marketplace)/orders/[id]/page.tsx");
  assert.equal(page6Src.includes("getKonamiIdStatusInfo"), true);
  assert.equal(page6Src.includes("sanitizePublicUsername"), true);
  assert.equal(page6Src.includes("paymentMeta"), true);
  assert.equal(page6Src.includes("deliveryMeta"), true);
  assert.equal(page6Src.includes("recallClaim"), true);

  const page6ChatSrc = readRepoFile("src/app/(marketplace)/orders/[id]/chat/page.tsx");
  assert.equal(page6ChatSrc.includes("sanitizePublicUsername"), true);
  assert.equal(page6ChatSrc.includes("Confirm Release in Escrow Room"), true);

  const escrowControllerSrc = readRepoFile("src/components/escrow/OrderEscrowController.tsx");
  assert.equal(escrowControllerSrc.includes('currentStatus === "recall_window"'), true);
  assert.equal(escrowControllerSrc.includes('currentStatus === "buyer_reviewing"'), true);
  assert.equal(escrowControllerSrc.includes('currentStatus === "cancelled" || currentStatus === "refunded"'), true);
  assert.equal(escrowControllerSrc.includes("cancel_unpaid"), false);
  assert.equal(escrowControllerSrc.includes("EscrowLiveCountdown"), true);
  assert.equal(escrowControllerSrc.includes("Update / Re-Encrypt Credentials"), true);

  const stepperSrc = readRepoFile("src/components/escrow/EscrowStatusStepper.tsx");
  assert.equal(stepperSrc.includes("7d Recall Hold"), true);
  assert.equal(stepperSrc.includes("animate-spin text-sx-ink"), false);

  const receiptModalSrc = readRepoFile("src/components/escrow/EscrowReceiptModal.tsx");
  assert.equal(receiptModalSrc.includes("recall_window:"), true);

  const mpesaModalSrc = readRepoFile("src/components/payments/MpesaPaymentModal.tsx");
  assert.equal(mpesaModalSrc.includes("Manual Till"), true);
  assert.equal(mpesaModalSrc.includes("defaultPhone"), true);

  const messagesApiSrc = readRepoFile("src/app/api/messages/route.ts");
  assert.equal(messagesApiSrc.includes("isUserAdmin"), true);

  // 16. Pre-Page-7 cleanup & security hardening regression guards
  const housekeepingSrc = readRepoFile("src/app/api/cron/housekeeping/route.ts");
  assert.equal(housekeepingSrc.includes('"buyer_reviewing"'), true);

  const rateApiSrc = readRepoFile("src/app/api/orders/[id]/rate/route.ts");
  assert.equal(rateApiSrc.includes('"recall_window"'), true);

  const legacyOrdersApiSrc = readRepoFile("src/app/api/orders/route.ts");
  assert.equal(legacyOrdersApiSrc.includes("410"), true);

  const deliverApiSrc = readRepoFile("src/app/api/escrow/deliver/route.ts");
  assert.equal(deliverApiSrc.includes("checkRateLimit"), true);
  assert.equal(deliverApiSrc.includes("getClientIp"), true);

  const whatsappWebhookSrc = readRepoFile("src/app/api/whatsapp/webhook/route.ts");
  assert.equal(whatsappWebhookSrc.includes("503"), true);

  const blogRedirectSrc = readRepoFile("src/app/(marketplace)/blog/page.tsx");
  assert.equal(blogRedirectSrc.includes('permanentRedirect("/news")'), true);

  const dashboardProfileRedirectSrc = readRepoFile("src/app/dashboard/profile/page.tsx");
  assert.equal(dashboardProfileRedirectSrc.includes('permanentRedirect("/profile")'), true);

  const pkgJsonSrc = readRepoFile("package.json");
  assert.equal(pkgJsonSrc.includes("tesseract.js"), false);
  assert.equal(fs.existsSync(path.join(ROOT, "src/components/common/AdBanner.tsx")), false);
  assert.equal(fs.existsSync(path.join(ROOT, "src/app/api/analytics/overview/route.ts")), false);
  assert.equal(fs.existsSync(path.join(ROOT, "src/services/analyticsService.ts")), false);

  const sellerVerificationSrc = readRepoFile("src/app/seller/verification/page.tsx");
  assert.equal(sellerVerificationSrc.includes("from-sx-green-tint/70"), false);

  const uploadVaultSrc = readRepoFile("src/app/api/upload/route.ts");
  assert.equal(uploadVaultSrc.includes('from("listing_fingerprints")'), false);

  // 17. Clickjacking, dead Realtime subscription & contrast-coverage guards
  const nextConfigSrc = readRepoFile("next.config.mjs");
  assert.equal(nextConfigSrc.includes("X-Frame-Options"), true);
  assert.equal(nextConfigSrc.includes("SAMEORIGIN"), true);

  const directCheckoutSrc = readRepoFile("src/components/marketplace/DirectCheckoutForm.tsx");
  assert.equal(directCheckoutSrc.includes('table: "payments"'), false);

  const mpesaModalFullSrc = readRepoFile("src/components/payments/MpesaPaymentModal.tsx");
  assert.equal(mpesaModalFullSrc.includes('table: "payments"'), false);

  const visualSpecSrc = readRepoFile("tests/e2e/visual-contrast.spec.ts");
  assert.equal(visualSpecSrc.includes('path: "/news"'), true);
  assert.equal(visualSpecSrc.includes('path: "/tournaments"'), true);
  assert.equal(visualSpecSrc.includes('path: "/wanted"'), true);

  assert.equal(housekeepingSrc.includes('rpc("prune_runtime_state")'), true);
  assert.equal(fs.existsSync(path.join(ROOT, "src/app/(marketplace)/marketplace/page.tsx")), false);
  assert.equal(fs.existsSync(path.join(ROOT, "src/app/seller/page.tsx")), false);
  assert.equal(fs.existsSync(path.join(ROOT, "src/app/seller/orders/page.tsx")), false);
  assert.equal(fs.existsSync(path.join(ROOT, "src/app/seller/orders/[id]/page.tsx")), false);

  // 18. Page 7 (/tournaments, /tournaments/host, /tournaments/register) modularization, STK push hardening & UI guards
  assert.equal(fs.existsSync(path.join(ROOT, "src/components/tournaments/TournamentAuthModal.tsx")), false);
  assert.equal(fs.existsSync(path.join(ROOT, "src/lib/tournaments/registrationDraft.ts")), false);

  const tournamentsClientSrc = readRepoFile("src/app/(marketplace)/tournaments/TournamentsClient.tsx");
  assert.equal(tournamentsClientSrc.includes("isRegisterOpen"), false);
  assert.equal(tournamentsClientSrc.includes("window.alert"), false);
  assert.equal(tournamentsClientSrc.includes("alert("), false);
  assert.equal(tournamentsClientSrc.includes("confirm("), false);
  assert.equal(tournamentsClientSrc.includes("TournamentCard"), true);
  assert.equal(tournamentsClientSrc.includes("TournamentBracketView"), true);

  const tournamentCardSrc = readRepoFile("src/components/tournaments/TournamentCard.tsx");
  assert.equal(tournamentCardSrc.includes("pending payment"), true);
  assert.equal(tournamentCardSrc.includes("confirmingDeleteId"), true);
  assert.equal(tournamentCardSrc.includes("Tracked Prize Pool"), true);
  assert.equal(tournamentCardSrc.includes("Escrowed Prize Pool"), false);

  const bracketViewSrc = readRepoFile("src/components/tournaments/TournamentBracketView.tsx");
  assert.equal(bracketViewSrc.includes("isModerator &&"), true);
  assert.equal(bracketViewSrc.includes("Update Score (Moderator)"), false);
  assert.equal(bracketViewSrc.includes("Set Room Code"), true);
  assert.equal(bracketViewSrc.includes("Send Proof"), true);

  const tournamentRegisterSrc = readRepoFile("src/app/(marketplace)/tournaments/register/page.tsx");
  assert.equal(tournamentRegisterSrc.includes("}, [selectedTourney, user, phone]);"), false);
  assert.equal(tournamentRegisterSrc.includes("MAX_STK_POLLS"), true);
  assert.equal(tournamentRegisterSrc.includes("normalizePhoneNumber"), true);
  assert.equal(tournamentRegisterSrc.includes("normalized.digits"), true);
  assert.equal(tournamentRegisterSrc.includes("normalized.display"), true);
  assert.equal(tournamentRegisterSrc.includes("Sign In to Complete Entry"), true);
  assert.equal(tournamentRegisterSrc.includes("hasUnconfirmedEntry"), true);
  assert.equal(tournamentRegisterSrc.includes("Brian Okibo"), false);

  const tournamentHostSrc = readRepoFile("src/app/(marketplace)/tournaments/host/page.tsx");
  assert.equal(tournamentHostSrc.includes('htmlFor="host-platform"'), true);
  assert.equal(tournamentHostSrc.includes('htmlFor="host-max-players"'), true);
  assert.equal(tournamentHostSrc.includes("fair deal"), false);
  assert.equal(tournamentHostSrc.includes("3. Match Details"), true);
  assert.equal(tournamentHostSrc.includes("⏱"), false);

  const tournamentStkSrc = readRepoFile("src/app/api/tournaments/stkpush/route.ts");
  assert.equal(tournamentStkSrc.includes("TOURNAMENT_STK_PAUSED"), true);
  assert.equal(tournamentStkSrc.includes('process.env.TOURNAMENT_MPESA_V3_ENABLED !== "true"'), true);
  assert.equal(tournamentStkSrc.includes("prepareTournamentMpesaIntent"), true);
  assert.equal(tournamentRegisterSrc.includes("New M-Pesa prompts are paused"), true);
  assert.equal(tournamentRegisterSrc.includes('process.env.NEXT_PUBLIC_TOURNAMENT_MPESA_V3_ENABLED === "true"'), true);

  const tournamentServiceSrc = readRepoFile("src/services/tournamentService.ts");
  assert.equal(tournamentServiceSrc.includes("hasConfiguredSupabase"), true);
  assert.equal(tournamentServiceSrc.includes("getParticipantPhoneForAdminAlert"), true);
  assert.equal(tournamentServiceSrc.includes("setMatchRoomCode"), true);

  const tournamentMatchesSrc = readRepoFile("src/app/api/tournaments/matches/route.ts");
  assert.equal(tournamentMatchesSrc.includes("getParticipantPhoneForAdminAlert"), true);
  assert.equal(tournamentMatchesSrc.includes("export async function PATCH"), true);
});

test("Admin Control Center overhaul (Phase 1-3 unification, RBAC & UI regression guards)", () => {
  const adminApiHelperSrc = readRepoFile("src/lib/security/adminApi.ts");
  assert.equal(adminApiHelperSrc.includes("export async function requireAdminContext"), true);
  assert.equal(adminApiHelperSrc.includes("export async function writeAdminAuditLog"), true);
  assert.equal(adminApiHelperSrc.includes("export function isMpesaB2CConfigured"), true);

  for (const routeFile of [
    "src/app/api/admin/summary/route.ts",
    "src/app/api/admin/orders/route.ts",
    "src/app/api/admin/tournaments/route.ts",
    "src/app/api/admin/audit-logs/route.ts",
    "src/app/api/admin/settings/route.ts",
    "src/app/api/admin/listings/route.ts",
    "src/app/api/admin/disputes/route.ts",
    "src/app/api/admin/users/route.ts",
    "src/app/api/admin/withdrawals/route.ts",
    "src/app/api/admin/payments/route.ts",
    "src/app/api/admin/reports/route.ts",
    "src/app/api/admin/scammers/route.ts",
    "src/app/api/admin/seller-verifications/route.ts",
    "src/app/api/admin/recall-claims/route.ts",
    "src/app/api/admin/whatsapp-channel/route.ts",
  ]) {
    const src = readRepoFile(routeFile);
    assert.equal(src.includes("requireAdminContext"), true, `${routeFile} must use requireAdminContext`);
  }

  const alertTestSrc = readRepoFile("src/app/api/admin/alert-test/route.ts");
  assert.equal(alertTestSrc.includes("timingSafeCompare"), true);

  const adminLayoutSrc = readRepoFile("src/app/admin/layout.tsx");
  assert.equal(adminLayoutSrc.includes("isSuperAdminEmail"), true);
  assert.equal(adminLayoutSrc.includes("get_my_profile"), true);
  assert.equal(adminLayoutSrc.includes("is_suspended"), true);

  const adminHeaderSrc = readRepoFile("src/components/layout/Header.tsx");
  assert.equal(adminHeaderSrc.includes('pathname?.startsWith("/admin")'), true);

  const adminSupportWidgetSrc = readRepoFile("src/components/support/SupportHubWidget.tsx");
  assert.equal(adminSupportWidgetSrc.includes('pathname?.startsWith("/admin")'), true);

  const adminPageSrc = readRepoFile("src/app/admin/page.tsx");
  assert.equal(adminPageSrc.includes("handleCreateNews"), false);
  assert.equal(adminPageSrc.includes("handleDeleteNews"), false);
  assert.equal(adminPageSrc.includes("window.alert"), false);
  assert.equal(adminPageSrc.includes("alert("), false);
  assert.equal(adminPageSrc.includes("confirm("), false);
  assert.equal(adminPageSrc.includes("AdminActionInbox"), true);
  assert.equal(adminPageSrc.includes("AdminOrdersTab"), true);
  assert.equal(adminPageSrc.includes("AdminTournamentsTab"), true);
  assert.equal(adminPageSrc.includes("AdminAuditLogsTab"), true);
  assert.equal(adminPageSrc.includes("AdminSettingsTab"), true);

  const adminWithdrawalsUiSrc = readRepoFile("src/components/admin/AdminWithdrawalsTab.tsx");
  assert.equal(adminWithdrawalsUiSrc.includes("confirm("), false);
  assert.equal(adminWithdrawalsUiSrc.includes("New withdrawal requests, B2C dispatches"), false);
  assert.equal(adminWithdrawalsUiSrc.includes("b2cConfigured"), true);
  assert.equal(adminWithdrawalsUiSrc.includes("rejectModalTarget"), true);
  assert.equal(adminWithdrawalsUiSrc.includes("manualReference"), true);
  assert.equal(adminWithdrawalsUiSrc.includes("Record Paid"), true);
  assert.equal(adminWithdrawalsUiSrc.includes("animate-pulse"), false);

  const adminDisputesUiSrc = readRepoFile("src/components/admin/AdminDisputesTab.tsx");
  assert.equal(adminDisputesUiSrc.includes('"under_review"'), true);
  assert.equal(adminDisputesUiSrc.includes("uploaderRole"), true);
  assert.equal(adminDisputesUiSrc.includes("escrow_state"), true);

  const adminUsersUiSrc = readRepoFile("src/components/admin/AdminUsersTab.tsx");
  assert.equal(adminUsersUiSrc.includes("{!isSuperAdmin &&"), false);
  assert.equal(adminUsersUiSrc.includes("banTarget"), true);
  assert.equal(adminUsersUiSrc.includes("openInspector"), true);

  const adminRecallPageSrc = readRepoFile("src/app/admin/recall-claims/page.tsx");
  assert.equal(adminRecallPageSrc.includes("window.confirm"), false);
  assert.equal(adminRecallPageSrc.includes("confirmDecision"), true);

  const adminBloggerUiSrc = readRepoFile("src/components/admin/AdminBloggerStudio.tsx");
  assert.equal(adminBloggerUiSrc.includes("confirm("), false);
  assert.equal(adminBloggerUiSrc.includes("deleteCandidate"), true);
});

test("Security, RLS, system_settings wiring, and payment hygiene audit regressions (Section 20)", () => {
  const migrationOne = readRepoFile("supabase/migrations/20261130180000_audit_security_and_integrity_fixes.sql");
  assert.equal(migrationOne.includes("status::text IN ('draft', 'pending_review')"), true);
  assert.equal(migrationOne.includes("guard_tournament_funded_mutations"), true);
  assert.equal(migrationOne.includes("REVOKE SELECT (first_name, last_name, role, is_suspended) ON TABLE public.profiles FROM authenticated"), true);
  assert.equal(migrationOne.includes("Authenticated upload own folder listing images"), true);

  const migrationTwo = readRepoFile("supabase/migrations/20261130180500_revoke_pii_table_select_grants.sql");
  assert.equal(migrationTwo.includes("REVOKE SELECT ON TABLE public.scammer_reports FROM PUBLIC, anon, authenticated"), true);
  assert.equal(migrationTwo.includes("REVOKE SELECT ON TABLE public.wanted_requests FROM PUBLIC, anon, authenticated"), true);
  assert.equal(migrationTwo.includes("reporter_contact"), false);
  assert.equal(migrationTwo.includes("buyer_phone"), false);

  const messagesRoute = readRepoFile("src/app/api/messages/route.ts");
  assert.equal(messagesRoute.includes("RASTER_DATA_IMAGE_REGEX"), true);
  assert.equal(messagesRoute.includes('u.startsWith("data:image/")'), false);

  const platformSettingsSrc = readRepoFile("src/lib/settings/platformSettings.ts");
  assert.equal(platformSettingsSrc.includes("export async function getPlatformSettings"), true);
  assert.equal(platformSettingsSrc.includes("export function invalidatePlatformSettingsCache"), true);

  for (const wiredFile of [
    "src/app/api/payments/direct-checkout/route.ts",
    "src/services/escrowService.ts",
    "src/services/orderService.ts",
    "src/app/api/cron/housekeeping/route.ts",
    "src/app/pricing/page.tsx",
  ]) {
    const src = readRepoFile(wiredFile);
    assert.equal(src.includes("getPlatformSettings"), true, `${wiredFile} must wire live system_settings`);
  }

  const sellerWithdrawalRoute = readRepoFile("src/app/api/withdrawals/route.ts");
  assert.equal(sellerWithdrawalRoute.includes("New withdrawal requests are paused"), false);
  assert.equal(sellerWithdrawalRoute.includes('"request_seller_withdrawal"'), true);
  const earningsPage = readRepoFile("src/app/seller/earnings/page.tsx");
  assert.equal(earningsPage.includes("New withdrawal requests and payouts are paused"), false);
  assert.equal(earningsPage.includes("reviewed and arranged manually"), true);

  const adminSettingsApi = readRepoFile("src/app/api/admin/settings/route.ts");
  assert.equal(adminSettingsApi.includes("invalidatePlatformSettingsCache"), true);
  assert.equal(adminSettingsApi.includes("paywaveConfigured"), true);
  assert.equal(adminSettingsApi.includes("incomingPaymentProvider"), true);

  const paymentStatusApi = readRepoFile("src/app/api/payments/status/route.ts");
  assert.equal(paymentStatusApi.includes("(?=.*[A-Z])(?=.*\\d)[A-Z0-9]{10}"), true);

  const registerAlertApi = readRepoFile("src/app/api/auth/register-alert/route.ts");
  assert.equal(registerAlertApi.includes("supabase.auth.getUser()"), true);
  assert.equal(registerAlertApi.includes("claimIdempotencyKey"), true);

  const registerPage = readRepoFile("src/app/(auth)/register/page.tsx");
  assert.equal(registerPage.includes("/api/auth/register-alert"), false);

  const middlewareSrc = readRepoFile("src/middleware.ts");
  assert.equal(middlewareSrc.includes("get_my_profile"), true);

  const reviewServiceSrc = readRepoFile("src/services/reviewService.ts");
  assert.equal(reviewServiceSrc.includes('select("id, username, first_name")'), false);

  const uploadRouteSrc = readRepoFile("src/app/api/upload/route.ts");
  assert.equal(uploadRouteSrc.includes("`${user.id}/${fileName}`"), true);

  const passwordPolicySrc = readRepoFile("src/lib/security/passwordPolicy.ts");
  assert.equal(passwordPolicySrc.includes("COMMON_WEAK_PASSWORDS"), true);

  for (const guardedRoute of [
    "src/app/api/listings/route.ts",
    "src/app/api/listings/availability/route.ts",
    "src/app/api/offers/route.ts",
    "src/services/escrowService.ts",
  ]) {
    const src = readRepoFile(guardedRoute);
    assert.equal(
      src.includes('rpc("get_my_profile")'),
      true,
      `${guardedRoute} must use get_my_profile() instead of direct restricted profile selects`
    );
  }
  const invitationRoute = readRepoFile("src/app/api/invite/route.ts");
  assert.equal(invitationRoute.includes("hasServiceRoleKey()"), true);
  assert.equal(invitationRoute.includes("supabase.auth.getUser()"), true);
  assert.equal(invitationRoute.includes('admin.from("profiles")'), true,
    "Private inviter fields must come from a service-role client after auth");
});

test("Page 8 Seller Hub, Listing Creation, Edit Listing, and Payout safeguards (Section 21)", () => {
  // Commission formatting & scaled caps align with calculateEscrowCommission
  assert.equal(calculateEscrowCommission(4000, 5), 200);
  assert.equal(calculateEscrowCommission(20000, 5), 500);
  assert.equal(calculateEscrowCommission(4000, 0), 0);
  assert.equal(getCommissionCap(5), 500);
  assert.equal(getCommissionCap(8), 800);
  assert.equal(formatCommissionSchedule(5), "5% (min KES 50, max KES 500)");
  assert.equal(formatCommissionSchedule(0), "0% (Promo — free transfer)");

  const publicSettingsRoute = readRepoFile("src/app/api/settings/public/route.ts");
  assert.equal(publicSettingsRoute.includes("getPlatformSettings"), true);
  assert.equal(publicSettingsRoute.includes("platformFeePercent"), true);
  assert.equal(publicSettingsRoute.includes("escrowInspectionHours"), true);
  assert.equal(publicSettingsRoute.includes("minWithdrawalAmount"), true);

  for (const file of [
    "src/app/dashboard/seller/page.tsx",
    "src/app/seller/earnings/page.tsx",
    "src/app/api/listings/[id]/route.ts",
  ]) {
    const src = readRepoFile(file);
    assert.equal(
      src.includes('rpc("get_my_profile")'),
      true,
      `${file} must use get_my_profile() in non-service-role fallback`
    );
  }

  const guidelinesSrc = readRepoFile("src/app/seller/guidelines/page.tsx");
  assert.equal(guidelinesSrc.includes("getPlatformSettings"), true);

  const listingsRouteSrc = readRepoFile("src/app/api/listings/route.ts");
  assert.equal(listingsRouteSrc.includes('rawListingData.status === "draft"'), true);
  assert.equal(listingsRouteSrc.includes('if (listing.status !== "draft")'), true);

  const createListingSrc = readRepoFile("src/app/seller/create-listing/page.tsx");
  assert.equal(createListingSrc.includes("/api/settings/public"), true);
  assert.equal(createListingSrc.includes("Save Draft"), true);
  assert.equal(createListingSrc.includes("efm_create_listing_draft_v1"), true);

  const editListingSrc = readRepoFile("src/app/seller/edit-listing/[id]/page.tsx");
  assert.equal(editListingSrc.includes("window.confirm"), false);
  assert.equal(editListingSrc.includes("confirmingDelete"), true);
  assert.equal(editListingSrc.includes('/login?redirect=/seller/edit-listing/'), true);
  assert.equal(editListingSrc.includes('originalStatus === "published"'), true);
  assert.equal(editListingSrc.includes("/api/settings/public"), true);
  assert.equal(editListingSrc.includes("setFormation"), true);

  const flyerSrc = readRepoFile("src/components/seller/WhatsAppFlyerModal.tsx");
  assert.equal(flyerSrc.includes('typeof listing.current_division === "number" && listing.current_division > 0'), true);
  assert.equal(flyerSrc.includes('if (event.key === "Escape") onClose()'), true);

  const withdrawSrc = readRepoFile("src/components/seller/WithdrawModal.tsx");
  assert.equal(withdrawSrc.includes("New withdrawals are paused"), false);
  assert.equal(withdrawSrc.includes('fetch("/api/withdrawals"'), true);
  assert.equal(withdrawSrc.includes("We are not accepting new withdrawal requests"), false);

  const pingPanelSrc = readRepoFile("src/components/seller/SellerAvailabilityPingsPanel.tsx");
  assert.equal(pingPanelSrc.includes("animate-bounce"), false);
  assert.equal(pingPanelSrc.includes("setErrorMsg"), true);
});

test("Pages 9-10 fallback resilience, buyer confirm modal, audit trail, and lookup safety (Section 22)", () => {
  const adminApiSrc = readRepoFile("src/lib/security/adminApi.ts");
  assert.equal(adminApiSrc.includes("export async function getCallerProfileSafe"), true);
  assert.equal(adminApiSrc.includes('rpc("get_my_profile")'), true);

  for (const file of [
    "src/app/auth/callback/route.ts",
    "src/app/api/auth/sync-profile/route.ts",
  ]) {
    const src = readRepoFile(file);
    assert.equal(
      src.includes('rpc("get_my_profile")'),
      true,
      `${file} must fall back to get_my_profile() when service role key is absent`
    );
  }

  for (const file of [
    "src/app/(marketplace)/orders/[id]/page.tsx",
    "src/app/(marketplace)/orders/[id]/chat/page.tsx",
    "src/app/(marketplace)/tournaments/page.tsx",
    "src/app/api/orders/[id]/route.ts",
    "src/app/api/orders/[id]/rate/route.ts",
    "src/app/api/escrow/dispute/route.ts",
  ]) {
    const src = readRepoFile(file);
    assert.equal(
      src.includes("getCallerProfileSafe"),
      true,
      `${file} must use getCallerProfileSafe() for private profile role/suspension checks`
    );
  }
  for (const file of ["src/app/api/news/route.ts", "src/app/api/news/[id]/route.ts"]) {
    assert.equal(readRepoFile(file).includes("requireAdminContext({ requireServiceRole: true })"), true,
      `${file} must enforce the centralized private admin role/suspension gate`);
  }

  const buyerDashSrc = readRepoFile("src/components/dashboard/BuyerDashboardView.tsx");
  assert.equal(buyerDashSrc.includes("window.confirm"), false);
  assert.equal(buyerDashSrc.includes("confirmCancelOrder"), true);
  assert.equal(buyerDashSrc.includes('role="dialog"'), true);

  const waChannelSrc = readRepoFile("src/app/api/admin/whatsapp-channel/route.ts");
  assert.equal(waChannelSrc.includes("writeAdminAuditLog"), true);
  assert.equal(waChannelSrc.includes("/news/${encodeURIComponent(String(article.slug))}"), true);
  assert.equal(waChannelSrc.includes("/blog/${encodeURIComponent"), false);

  const blogSlugSrc = readRepoFile("src/app/(marketplace)/blog/[slug]/page.tsx");
  assert.equal(blogSlugSrc.includes("permanentRedirect"), true);

  const scammersApiSrc = readRepoFile("src/app/api/scammers/route.ts");
  assert.equal(scammersApiSrc.includes("hasServiceRoleKey()"), true);

  const scammerToolSrc = readRepoFile("src/components/scammer/ScammerLookupTool.tsx");
  assert.equal(scammerToolSrc.includes("lookupError"), true);
  assert.equal(scammerToolSrc.includes("if (!res.ok)"), true);

  const housekeepingSrc = readRepoFile("src/app/api/cron/housekeeping/route.ts");
  assert.equal(housekeepingSrc.includes('rpc("cancel_unpaid_order_atomic"'), false,
    "Cron cannot prove that a missing payment row means no Manual Till transfer occurred");
  assert.equal(housekeepingSrc.includes('rpc("housekeeping_unlock_unfunded_listing"'), false);
  assert.equal(housekeepingSrc.includes('.from("payments")'), false,
    "Cron must not expire a provider or manual claim without reconciliation");

  const inviteSrc = readRepoFile("src/app/invite/page.tsx");
  assert.equal(inviteSrc.includes("/api/settings/public"), true);

  const loginSrc = readRepoFile("src/app/(auth)/login/page.tsx");
  assert.equal(loginSrc.includes("verifiedParam"), true);

  const profileSrc = readRepoFile("src/app/profile/page.tsx");
  assert.equal(profileSrc.includes('emailRedirectTo: `${appOrigin}/auth/callback?redirect=/profile`'), true);
});

test("Page 8 & Page 9 hardening: buyer recall/rated badges, notifications error/filter/a11y, dynamic storefront settings, and wanted prefill (Section 23)", () => {
  const buyerPageSrc = readRepoFile("src/app/dashboard/buyer/page.tsx");
  assert.equal(buyerPageSrc.includes("ratedOrderIds"), true);

  const buyerDashSrc = readRepoFile("src/components/dashboard/BuyerDashboardView.tsx");
  assert.equal(buyerDashSrc.includes('case "recall_window":'), true);
  assert.equal(buyerDashSrc.includes("ratedOrderIdSet"), true);

  const notificationsSrc = readRepoFile("src/app/notifications/page.tsx");
  assert.equal(notificationsSrc.includes("actionError"), true);
  assert.equal(notificationsSrc.includes("readerError"), true);
  assert.equal(notificationsSrc.includes("notificationActionPath(reader.action_url)"), true);
  assert.equal(notificationsSrc.includes('aria-labelledby="notification-reader-title"'), true);
  assert.equal(notificationsSrc.includes('aria-label="Notification pages"'), true);
  assert.equal(notificationsSrc.includes('role="button"'), false, "A notification card must not nest buttons inside a button-like parent");

  const storefrontSrc = readRepoFile("src/app/(marketplace)/u/[username]/page.tsx");
  assert.equal(storefrontSrc.includes("getPlatformSettings"), true);
  assert.equal(storefrontSrc.includes("inspectionHours={inspectionHours}"), true);

  const sellerReviewsSrc = readRepoFile("src/components/marketplace/SellerReviewsSection.tsx");
  assert.equal(sellerReviewsSrc.includes("inspectionHours = 24"), true);

  const shareBarSrc = readRepoFile("src/components/marketplace/ShareStorefrontBar.tsx");
  assert.equal(shareBarSrc.includes("window.location.origin"), true);

  const wantedPageSrc = readRepoFile("src/app/(marketplace)/wanted/page.tsx");
  assert.equal(wantedPageSrc.includes("/seller/create-listing?platform="), true);

  const wantedModalSrc = readRepoFile("src/components/wanted/WantedRequestModal.tsx");
  assert.equal(wantedModalSrc.includes('aria-label="Close squad request modal"'), true);
  assert.equal(wantedModalSrc.includes("bg-pitch-card"), false);

  const profileSrc = readRepoFile("src/app/profile/page.tsx");
  assert.equal(profileSrc.includes('setAppOrigin(window.location.origin)'), true);
  assert.equal(profileSrc.includes('"noopener,noreferrer"'), true);

  const sellerGuidelinesSrc = readRepoFile("src/app/seller/guidelines/page.tsx");
  assert.equal(sellerGuidelinesSrc.includes("settings.escrowInspectionHours}h elapses cleanly"), false,
    "An elapsed inspection timer cannot claim to release a paused payout");
  assert.equal(sellerGuidelinesSrc.includes("scheduled decisions are paused"), true);

  const sellerDashViewSrc = readRepoFile("src/components/seller/SellerDashboardView.tsx");
  assert.equal(sellerDashViewSrc.includes("${inspectionHours}h Buyer Inspection"), true);
});

test("Page 8/9 edge cases: failed payouts, seller recall hold, and bounded wanted budgets (Section 24)", () => {
  const earningsSrc = readRepoFile("src/app/seller/earnings/page.tsx");
  assert.equal(earningsSrc.includes('const isFailed = w.status === "failed"'), true);
  assert.equal(earningsSrc.includes('{isFailed ? "PAYOUT FAILED" : "REJECTED"}'), true);
  assert.equal((earningsSrc.match(/\{\(isRejected \|\| isFailed\) && \(/g) || []).length, 2,
    "Both the failed badge and the failure reason must render, not just a trailing separator");
  assert.equal(earningsSrc.includes("`Reason: ${w.failure_reason}`"), true);

  const sellerDashSrc = readRepoFile("src/components/seller/SellerDashboardView.tsx");
  assert.match(sellerDashSrc, /case "recall_window":\s*return \{\s*badge: "7-Day Recall Hold/);
  assert.equal(sellerDashSrc.includes('cta: "View Recall Status"'), true);

  assert.equal(MIN_WANTED_BUDGET_KES, 100);
  assert.equal(MAX_WANTED_BUDGET_KES, 1_000_000);
  for (const input of [100, "100", 1_000_000, "1000000"]) {
    assert.equal(parseWantedBudget(input), Number(input));
  }
  for (const input of [99, 1_000_001, "1000001", -100, 100.5, "100.5", "", "  ", "Infinity", "1e100", null, true]) {
    assert.equal(parseWantedBudget(input), null, `Reject invalid wanted budget ${String(input)}`);
  }

  const wantedApiSrc = readRepoFile("src/app/api/wanted/route.ts");
  assert.match(wantedApiSrc, /const budgetNum = parseWantedBudget\(budget_kes\);\s*if \(budgetNum === null\)/);
  assert.ok(wantedApiSrc.indexOf("parseWantedBudget(budget_kes)") < wantedApiSrc.indexOf('.from("wanted_requests").insert(newRequest)'),
    "Reject over-limit budgets before database insertion");

  const wantedPageSrc = readRepoFile("src/app/(marketplace)/wanted/page.tsx");
  assert.equal(wantedPageSrc.includes("parseWantedBudget(reqBudget)"), true);
  assert.equal(wantedPageSrc.includes("parseWantedBudget(maxBudget)"), true);
  const wantedModalSrc = readRepoFile("src/components/wanted/WantedRequestModal.tsx");
  assert.equal(wantedModalSrc.includes("min={MIN_WANTED_BUDGET_KES}"), true);
  assert.equal(wantedModalSrc.includes("max={MAX_WANTED_BUDGET_KES}"), true);
});

test("Page 10: safe auth destinations, numeric OTPs, and matching sessions", () => {
  const safe = "/orders/123?tab=chat";
  assert.equal(getSafeRedirectPath(safe), safe);
  for (const input of [null, "", " https://evil.example", "//evil.example", "/\\evil.example", "/ok\nInjected", "/auth/callback?code=secret", "/api/orders", "a".repeat(2050)]) {
    assert.equal(getSafeRedirectPath(input), "/dashboard/buyer", `Unsafe redirect: ${String(input)}`);
  }
  assert.equal(getPostAuthPath(safe, false), safe);
  assert.equal(
    getPostAuthPath(safe, true),
    "/profile?profile_setup=required&continue=%2Forders%2F123%3Ftab%3Dchat"
  );
  assert.equal(getPostAuthPath("//evil.example", null), "/profile?profile_setup=retry&continue=%2Fdashboard%2Fbuyer");

  assert.equal(isCompleteEmailCode("12345678"), true);
  for (const code of ["123456", "1234567", "123456789", "1234abcd", "", "12 345678"]) {
    assert.equal(isCompleteEmailCode(code), false);
  }
  assert.equal(isSessionForEmail({ user: { email: "TRADER@Example.COM" } }, "trader@example.com"), true);
  assert.equal(isSessionForEmail(null, "trader@example.com"), false);
  assert.equal(isSessionForEmail({ user: { email: "other@example.com" } }, "trader@example.com"), false);
  assert.equal(isSessionForEmail({ user: null }, "trader@example.com"), false);
});

test("Page 10: signup protects public usernames, payout contacts and Google consent intent", () => {
  const userId = "11111111-2222-4333-8444-555555555555";
  assert.equal(getSignupUsername("Good_Trader", userId, "other@example.com"), "good_trader");
  for (const candidate of ["ADMIN", "support", "efootballmarket", "abc@example.com", " a ", null]) {
    assert.equal(getSignupUsername(candidate, userId, "abc@example.com"), "trader_111111112222");
  }
  assert.equal(isReservedUsername("  Official  "), true);
  assert.equal(isReservedUsername("regular-trader"), false);
  assert.equal(isEmailDerivedUsername("janedoe", "Jane.Doe@example.com"), true);
  assert.equal(isEmailDerivedUsername("othertrader", "Jane.Doe@example.com"), false);
  assert.equal(getSignupUsername("janedoe", userId, "Jane.Doe@example.com"), "trader_111111112222");

  for (const number of ["0712345678", "0105472373", "+254712345678", "254105472373"]) {
    assert.equal(isKenyanMobileNumber(number), true, `Expected Kenyan mobile: ${number}`);
  }
  for (const number of ["+254312345678", "+256712345678", "1234567890", "0712345678abc", "", "+25470000000"]) {
    assert.equal(isKenyanMobileNumber(number), false, `Reject non-Kenyan / malformed contact: ${number}`);
  }
  assert.deepEqual(getMissingProfileDetails({ first_name: "Jane", username: "jane_254", phone_number: "+256712345678" }), ["phoneNumber"]);
  assert.deepEqual(getMissingProfileDetails({ first_name: "Jane", username: "janedoe", phone_number: "+254712345678" }, "Jane.Doe@example.com"), ["username"]);
  assert.deepEqual(getMissingProfileDetails({ first_name: "Jane", username: "unique-jane", phone_number: "+254712345678" }, "Jane.Doe@example.com"), []);

  const now = 1_797_000_000_000;
  assert.equal(isFreshGoogleSignupConsent(String(now), now), true);
  assert.equal(isFreshGoogleSignupConsent(String(now - GOOGLE_SIGNUP_CONSENT_MAX_AGE * 1000 + 1), now), true);
  for (const value of [null, "garbage", String(now + 1), String(now - GOOGLE_SIGNUP_CONSENT_MAX_AGE * 1000)]) {
    assert.equal(isFreshGoogleSignupConsent(value, now), false);
  }

  assert.equal(canProvisionGoogleProfile({ app_metadata: { provider: "email" } }), true);
  assert.equal(canProvisionGoogleProfile({ app_metadata: { provider: "google" } }), false);
  assert.equal(canProvisionGoogleProfile({ app_metadata: { providers: ["email", "google"] } }), false);
  assert.equal(canProvisionGoogleProfile({ identities: [{ provider: "google" }] }), false);
  assert.equal(canProvisionGoogleProfile({ app_metadata: {
    provider: "google",
    efm_google_signup_consented_at: "2026-11-29T00:00:00.000Z",
  } }), true);

  assert.deepEqual(getSupabaseSessionCookieNames("https://project-ref.supabase.co", [
    { name: "sb-project-ref-auth-token.0" },
    { name: "sb-project-ref-auth-token.1" },
    { name: "sb-project-ref-auth-token-code-verifier" },
    { name: "sb-project-ref-auth-token.0" },
    { name: "sb-other-project-auth-token" },
    { name: "sb-project-ref-auth-token.bad" },
    { name: "efm_google_signup_consent" },
  ]), [
    "sb-project-ref-auth-token.0",
    "sb-project-ref-auth-token.1",
    "sb-project-ref-auth-token-code-verifier",
  ]);
  assert.equal(hostOnlyExpiredSessionCookie("sb-project-ref-auth-token.0", true),
    "sb-project-ref-auth-token.0=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; SameSite=Lax; Secure");
  assert.throws(() => hostOnlyExpiredSessionCookie("bad; name", true), /Invalid session cookie name/);
});

test("Page 10: device logout expires both Supabase cookie scopes without calling auth", async () => {
  const priorUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project-ref.supabase.co";
  try {
    const request = new NextRequest("https://www.efootballmarket.co.ke/api/auth/end-local-session", {
      method: "POST",
      headers: {
        Cookie: "sb-project-ref-auth-token.0=part0; sb-project-ref-auth-token.1=part1; " +
          "sb-project-ref-auth-token-code-verifier=pkce; sb-other-auth-token=keep; " +
          "efm_remember_device=1; efm_google_signup_consent=1234567890123",
      },
    });
    const response = await endLocalSession(request);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true });
    assert.match(response.headers.get("Cache-Control") || "", /no-store/);
    const setCookies = response.headers.getSetCookie();
    for (const name of [
      "sb-project-ref-auth-token.0", "sb-project-ref-auth-token.1",
      "sb-project-ref-auth-token-code-verifier",
    ]) {
      const expired = setCookies.filter((header) => header.startsWith(`${name}=`));
      assert.equal(expired.length, 2, `${name}: expire both host-only and domain-scoped cookies`);
      assert.ok(expired.some((header) => header.includes("Domain=.efootballmarket.co.ke")));
      assert.ok(expired.some((header) => !header.includes("Domain=")));
      assert.ok(expired.every((header) => header.includes("Max-Age=0")));
    }
    assert.ok(setCookies.some((header) => header.startsWith("efm_remember_device=")));
    assert.ok(setCookies.some((header) => header.startsWith("efm_google_signup_consent=")));
    assert.equal(setCookies.some((header) => header.includes("sb-other-auth-token=")), false);
  } finally {
    if (priorUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = priorUrl;
  }
});

test("Page 10: auth, support and policy routes use the guarded flows", () => {
  const login = readRepoFile("src/app/(auth)/login/page.tsx");
  const register = readRepoFile("src/app/(auth)/register/page.tsx");
  const recovery = readRepoFile("src/app/(auth)/forgot-password/page.tsx");
  const reset = readRepoFile("src/app/(auth)/reset-password/page.tsx");
  for (const [route, src] of [["login", login], ["register", register], ["recovery", recovery]] as const) {
    assert.ok(src.includes("isCompleteEmailCode(token)"), `${route} must require a complete OTP`);
    assert.ok(src.includes("isSessionForEmail"), `${route} must check the resulting session`);
  }
  assert.ok(login.includes("if (resendError)"), "Unconfirmed email cannot claim resend succeeded on error");
  assert.ok(login.includes("getPostAuthPath(redirect, needsProfileCompletion)"));
  assert.ok(register.includes("getPostAuthPath(redirect, needsProfileCompletion)"));
  assert.ok(reset.includes("hasAuthenticatedSession !== true"), "An anonymous visitor must not submit a reset");
  assert.ok(reset.includes("supabase.auth.signOut()"), "A completed reset signs out the recovery session");

  const callback = readRepoFile("src/app/auth/callback/route.ts");
  assert.ok(callback.includes('redirectTarget !== "/reset-password"'), "Recovery should reach the reset form before profile setup");
  assert.ok(callback.includes("/forgot-password?message=link-expired"), "Expired links go to recovery, not login");
  assert.ok(callback.includes("isFreshGoogleSignupConsent"), "New Google profiles require a recent age/terms self-attestation");
  assert.ok(callback.includes("terms_accepted_at: acceptedAt"));
  assert.ok(callback.includes("auth.admin.updateUserById(user.id"), "Only the server records new Google consent");
  assert.ok(callback.includes("authIntent !== \"signup\" || !hasSignupConsent"), "Unknown Google identities cannot sign in and bypass consent");
  assert.ok(callback.includes('signOut({ scope: "local" })'), "Reject only this OAuth session, not every device");
  assert.ok(callback.includes("if (sessionExchanged) await endExchangedSession()"), "Failed post-exchange validation must clear auth cookies");
  assert.ok(callback.includes("if (redirectedMissingGoogleAccount)"), "Rejected Google sessions must clear auth cookies even when sign-out fails");
  const logoutApi = readRepoFile("src/app/api/auth/end-local-session/route.ts");
  assert.ok(logoutApi.includes("request.cookies.getAll()"));
  assert.ok(!logoutApi.includes("auth.signOut("), "Fallback must not wait for an unavailable auth service");
  assert.ok(logoutApi.includes('response.cookies.set(name, "", {'), "A failed sign-out must still expire session cookies");
  assert.ok(logoutApi.includes('response.cookies.set(GOOGLE_SIGNUP_CONSENT_COOKIE, "", {'));
  const authHook = readRepoFile("src/hooks/useAuth.ts");
  assert.ok(authHook.includes("await createClient().auth.signOut()"), "Header logout should first attempt token revocation");
  assert.ok(authHook.includes("const ended = await endLocalSessionFallback()"), "Always expire both cookie scopes");
  assert.ok(authHook.includes("if (signOutPending.current) return;"), "Wait for cookie expiry before hiding the user");
  assert.ok(authHook.indexOf("if (!ended) {") < authHook.indexOf("setUser(null);"), "Never hide the user before logout succeeds");
  assert.ok(reset.includes("Retry Sign Out"), "A failed recovery logout needs an actionable retry");
  const trigger = readRepoFile("supabase/migrations/20261201081822_google_oauth_consented_profile_bootstrap.sql");
  assert.match(trigger, /IF NEW\.raw_app_meta_data->>'provider' = 'google'[\s\S]*?RETURN NEW;/);
  assert.ok(trigger.indexOf("RETURN NEW;") < trigger.indexOf("INSERT INTO public.profiles"), "A new Google auth user cannot auto-create an app profile");
  const consentApi = readRepoFile("src/app/api/auth/google-consent/route.ts");
  assert.ok(consentApi.includes("httpOnly: true"));
  assert.ok(consentApi.includes("input?.termsAccepted !== true || input?.ageConfirmed !== true"));
  assert.ok(readRepoFile("src/components/auth/GoogleSignInButton.tsx").includes('fetch("/api/auth/google-consent"'));
  assert.ok(readRepoFile("src/app/api/auth/sync-profile/route.ts").includes("getSignupUsername("));
  assert.ok(readRepoFile("src/app/api/profile/route.ts").includes("isReservedUsername(input.username)"));
  for (const route of [
    "src/app/api/auth/sync-profile/route.ts",
    "src/app/api/profile/route.ts",
    "src/app/api/listings/route.ts",
    "src/app/api/payments/direct-checkout/route.ts",
    "src/app/(marketplace)/u/[username]/page.tsx",
  ]) {
    assert.ok(readRepoFile(route).includes("canProvisionGoogleProfile("), `${route} must not silently provision unconsented Google profiles`);
  }
  const profile = readRepoFile("src/app/profile/page.tsx");
  assert.ok(profile.includes("await finishProfileSetup()"));
  assert.ok(profile.includes("getSafeRedirectPath(currentUrl.searchParams.get(\"continue\"))"));

  for (const doc of ["about", "contact", "policies", "terms", "dispute-policy", "escrow-guarantee", "pricing"]) {
    assert.ok(readRepoFile(`src/app/${doc}/page.tsx`).includes("getPlatformSettings"), `${doc} must show the current fee/inspection settings`);
  }
  assert.ok(readRepoFile("src/components/support/SupportMessageBuilder.tsx").includes("buildSupportWhatsAppUrl(assembledMessage)"));
  const feeCalculator = readRepoFile("src/components/pricing/FeeBreakdownCalculator.tsx");
  assert.equal(feeCalculator.includes("calculate the 5% service fee"), false);
  assert.ok(feeCalculator.includes("getCommissionCap(feePercent)"), "Cap copy must follow the configured rate");
  assert.equal(readRepoFile("src/lib/policies/catalog.ts").includes("5% seller fee"), false);
});

test("Page 10 follow-up: private support case validation, access boundaries and safe statuses", () => {
  const requestId = "11111111-2222-4333-8444-555555555555";
  const caseId = "77777777-2222-4333-8444-555555555555";
  assert.deepEqual(SUPPORT_TOPICS, ["active_order", "withdrawal", "verification", "scammer_appeal", "custom_squad", "other"]);
  assert.deepEqual(SUPPORT_STATUSES, ["open", "in_progress", "resolved"]);
  assert.equal(supportCaseInput.safeParse({ requestId, topic: "active_order", description: "Where is my order?" }).success, true);
  assert.equal(supportCaseInput.safeParse({ requestId, topic: "active_order", description: "Where is my order?", orderId: caseId }).success, true);
  for (const invalid of [
    { requestId: "bad", topic: "active_order", description: "Where is my order?" },
    { requestId, topic: "bad", description: "Where is my order?" },
    { requestId, topic: "active_order", description: "short" },
    { requestId, topic: "active_order", description: "A".repeat(1501) },
    { requestId, topic: "active_order", description: "Where is my order?", orderId: "bad" },
    { requestId, topic: "withdrawal", description: "Where is my withdrawal?", orderId: caseId },
    { requestId, topic: "active_order", description: "My M-Pesa PIN is 1234, please help." },
    { requestId, topic: "active_order", description: "M-Pesa PIN 1234; please help." },
    { requestId, topic: "active_order", description: "OTP: 123456 for my account." },
    { requestId, topic: "active_order", description: "password=supersecret for my account" },
    { requestId, topic: "active_order", description: "Where is my order?", user_id: caseId },
  ]) {
    assert.equal(supportCaseInput.safeParse(invalid).success, false, `Reject malformed/privileged input: ${JSON.stringify(invalid).slice(0, 130)}`);
  }
  assert.equal(supportCaseUpdate.safeParse({ caseId, revision: 1, status: "resolved" }).success, false, "Resolution needs a customer-visible response");
  assert.equal(supportCaseUpdate.safeParse({ caseId, revision: 1, status: "resolved", publicResponse: "We checked your order and will reply." }).success, true);
  assert.equal(supportCaseUpdate.safeParse({ caseId, revision: 0, status: "open" }).success, false, "Updates require a positive revision");
  assert.equal(supportCaseUpdate.safeParse({ caseId, status: "open" }).success, false, "Updates require the current revision");
  assert.equal(supportCaseUpdate.safeParse({ caseId, revision: 1, status: "paid", publicResponse: "No money moved." }).success, false, "Support cases never change payment status");
  assert.equal(supportCaseUpdate.safeParse({ caseId, revision: 1, status: "in_progress", publicResponse: "Your OTP is 123456." }).success, false);
  assert.equal(containsLikelySupportSecret("Do not send your PIN to anyone."), false);
  const input = supportCaseInput.parse({ requestId, topic: "active_order", description: "Where is my order?", reference: "EFM-42", orderId: caseId });
  const saved = { topic: input.topic, order_id: caseId, reference: "EFM-verified", description: input.description };
  assert.equal(matchesSupportCaseInput(saved, input), true, "Verified order number replaces the typed reference");
  assert.equal(matchesSupportCaseInput(saved, { ...input, description: "This is a different draft." }), false);
  assert.equal(matchesSupportCaseInput({ ...saved, order_id: null }, input), false);
  assert.equal(matchesSupportCaseInput({ ...saved, order_id: null, reference: "EFM-42" }, { ...input, orderId: undefined }), true);

  const migration = fs.readdirSync(path.join(ROOT, "supabase/migrations"))
    .find((name) => name.endsWith("_private_support_cases.sql"));
  assert.ok(migration, "Support case table needs a tracked SQL migration");
  const sql = readRepoFile(`supabase/migrations/${migration}`);
  assert.match(sql, /ALTER TABLE public\.support_cases ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON TABLE public\.support_cases FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /user_id uuid NOT NULL REFERENCES auth\.users \(id\) ON DELETE CASCADE/);
  assert.match(sql, /order_id uuid REFERENCES public\.orders \(id\) ON DELETE SET NULL/);
  assert.match(sql, /CONSTRAINT support_cases_user_request_unique UNIQUE \(user_id, request_id\)/);
  assert.match(sql, /revision integer NOT NULL DEFAULT 1 CHECK \(revision > 0\)/);

  const customerRoute = readRepoFile("src/app/api/support/cases/route.ts");
  assert.match(customerRoute, /supabase\.auth\.getUser\(\)/);
  assert.match(customerRoute, /\.eq\("user_id", user\.id\)/);
  assert.match(customerRoute, /order\.data\.buyer_id !== user\.id && order\.data\.seller_id !== user\.id/);
  assert.match(customerRoute, /checkRateLimit\(`support:cases:user:\$\{user\.id\}`/);
  assert.match(customerRoute, /\.range\(page \* pageSize, \(page \+ 1\) \* pageSize - 1\)/);
  assert.match(customerRoute, /matchesSupportCaseInput\(existing\.data, input\)/);
  assert.match(customerRoute, /readBoundedRequestText\(req, 12_000\)/, "Customer payloads should have a streaming byte cap");
  const adminRoute = readRepoFile("src/app/api/admin/support-cases/route.ts");
  assert.match(adminRoute, /requireAdminContext\(\{ requireServiceRole: true \}\)/);
  assert.match(adminRoute, /writeAdminAuditLog/);
  assert.match(adminRoute, /\.eq\("revision", revision\)/);
  assert.match(adminRoute, /recipient_id: updated\.user_id/);
  assert.match(adminRoute, /catch \{\s*\/\/ Never tell staff a saved update failed/, "A notification outage must not turn a saved update into a false failure");
  const summaryRoute = readRepoFile("src/app/api/admin/summary/route.ts");
  assert.match(summaryRoute, /openSupportRes, pendingPaymentsRes/);
  assert.match(summaryRoute, /openSupportRowsRes, pendingWithdrawalRowsRes/);
  assert.match(summaryRoute, /countResults\.some\(\(res\) => res\.error \|\| !Number\.isSafeInteger\(res\.count\)/);
  assert.match(summaryRoute, /rowResults\.some\(\(res\) => res\.error \|\| !Array\.isArray\(res\.data\)\)/);
  assert.match(readRepoFile("src/components/admin/AdminActionInbox.tsx"), /Queue counts and audit data are unavailable, not zero/);
  assert.match(readRepoFile("src/components/admin/AdminSidebar.tsx"), /Queue counts unavailable/);
  assert.ok(readRepoFile("src/app/privacy/page.tsx").includes("Private Support Cases"));
});

test("Page 10 follow-up: chunked case payloads stop at the byte cap", async () => {
  const valid = JSON.stringify({ text: "Safe test case" });
  const request = new Request("https://example.invalid/case", { method: "POST", body: valid });
  assert.equal(await readBoundedRequestText(request, Buffer.byteLength(valid)), valid);
  const oversized = new Request("https://example.invalid/case", { method: "POST", body: valid });
  assert.equal(await readBoundedRequestText(oversized, Buffer.byteLength(valid) - 1), null);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("small piece"));
      controller.enqueue(new TextEncoder().encode(" followed by too much content"));
      controller.close();
    },
  });
  assert.equal(await readBoundedRequestText({ body: stream } as Request, 14), null);
});

test("Page 10 follow-up: live policy values come from the same settings source", async () => {
  const fakeClient = {
    from(name: string) {
      assert.equal(name, "system_settings");
      return {
        select(fields: string) {
          assert.equal(fields, "key, value");
          return {
            async in(key: string, names: string[]) {
              assert.equal(key, "key");
              assert.deepEqual(names.sort(), ["platform_fee_percent", "escrow_inspection_hours", "min_withdrawal_amount"].sort());
              return { data: [
                { key: "platform_fee_percent", value: 8 },
                { key: "escrow_inspection_hours", value: 48 },
                { key: "min_withdrawal_amount", value: 400 },
              ], error: null };
            },
          };
        },
      };
    },
  };
  invalidatePlatformSettingsCache();
  try {
    const settings = await getPlatformSettings(fakeClient as any);
    assert.equal(settings.source, "database");
    assert.deepEqual([settings.platformFeePercent, settings.escrowInspectionHours, settings.minWithdrawalAmount], [8, 48, 400]);
    for (const doc of ["contact", "terms", "pricing", "dispute-policy", "escrow-guarantee", "policies"]) {
      const source = readRepoFile(`src/app/${doc}/page.tsx`);
      assert.ok(source.includes("getPlatformSettings"), `${doc} must not publish a hard-coded fee or inspection duration`);
      assert.doesNotMatch(source, /24[- ]hour (?:inspection|buyer check)/i);
    }
  } finally {
    invalidatePlatformSettingsCache();
  }
  const support = readRepoFile("src/components/support/SupportMessageBuilder.tsx");
  assert.ok(support.includes("getFaqs(inspectionHours)"));
});

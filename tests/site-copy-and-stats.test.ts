import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { computeHomeHeroStats } from "@/lib/home/homepageInsights";
import { computeMarketSnapshot, groupDuplicateReposts } from "@/lib/marketplace/listingFilters";
import type { Listing } from "@/types/database";

const source = (name: string) => fs.readFileSync(path.join(process.cwd(), name), "utf8");

test("catalogue labels its per-page median rather than claiming to price the entire market", () => {
  const listings = [1000, 2000, 3000, 4000, 5000].map((price) => ({ price } as Listing));
  assert.equal(computeHomeHeroStats(listings, listings.length).medianPriceKes, 3000);
  assert.equal(computeMarketSnapshot(listings.slice(1))?.medianPrice, 3500);
  const reposts = [1000, 1000, 2000, 4000].map((price, index) => ({
    id: String(index), price, seller_id: "one-seller", title: "same squad",
    overall_team_strength: 3200, platform: "android",
  } as Listing));
  assert.equal(computeMarketSnapshot(reposts)?.medianPrice, 1500);
  assert.equal(computeMarketSnapshot(groupDuplicateReposts(reposts).primary)?.medianPrice, 2000);
  assert.equal(groupDuplicateReposts(reposts).hiddenDuplicates.length, 1);
  const browse = source("src/components/marketplace/ListingGrid.tsx");
  assert.match(browse, /computeMarketSnapshot\(visibleListings\)/);
  assert.match(browse, /Page median/);
  assert.match(browse, /Page Range:/);
});

test("checkout and listing describe manual refund review and the 80\/20 hold without guaranteed instant refunds", () => {
  const listing = source("src/components/marketplace/ListingEscrowTimeline.tsx");
  const checkout = source("src/components/marketplace/DirectCheckoutForm.tsx");
  assert.doesNotMatch(listing, /100% M-Pesa refund|instant cancellation|100% protected payout/);
  assert.doesNotMatch(checkout, /Release or 100% Refund|payment stays held safely inside Till/);
  assert.match(listing, /M-Pesa refund is arranged manually/);
  assert.match(listing, /Final hold released after the 7-day recall check/);
  assert.doesNotMatch(listing, /80% net now|title: "Pay Till/);
  assert.match(checkout, /An upheld dispute may qualify for a manual refund/);
  assert.doesNotMatch(checkout, /No payment was taken|Release Hold|cancel_unpaid/);
  assert.match(checkout, /Only send the exact amount when the Till instructions appear/);
  assert.match(checkout, /manualInstructionsReady/);
  const orderModal = source("src/components/payments/MpesaPaymentModal.tsx");
  assert.match(orderModal, /submit the original receipt code for statement reconciliation/);
  assert.doesNotMatch(orderModal, /copyValue\("till"|Use Till 1572931|Retry STK Push/);
  const orderRoom = source("src/components/escrow/OrderEscrowController.tsx");
  assert.doesNotMatch(orderRoom, /Housekeeping Auto-Release|Releases automatically when the 7-day window/);
  assert.match(orderRoom, /Payout Deferred for Review/);
  const orderPage = source("src/app/(marketplace)/orders/[id]/page.tsx");
  assert.doesNotMatch(orderPage, /This order was cancelled before funding|releases automatically unless/);
  assert.match(source("src/app/terms/page.tsx"), /timer alone does not authorize release/);
});

test("checkout retries are evidence-based and lost responses stay locked", () => {
  const checkout = source("src/components/marketplace/DirectCheckoutForm.tsx");
  const room = source("src/components/escrow/OrderEscrowController.tsx");
  const chat = source("src/components/chat/OrderChatBox.tsx");
  const modal = source("src/components/payments/MpesaPaymentModal.tsx");
  // The form only locks on genuine uncertainty; a definitive no-payment server
  // response (retrySafe) re-enables the pay button, while a lost/ambiguous
  // response keeps it locked. The server re-verifies safety on every attempt.
  assert.match(checkout, /if \(checkoutAttemptUncertain\)/);
  assert.match(checkout, /retrySafe = data\?\.retrySafe === true/);
  assert.match(checkout, /setCheckoutAttemptUncertain\(!retrySafe\)/);
  assert.match(checkout, /setActiveOrderState\(\{/);
  assert.doesNotMatch(checkout, /Existing unpaid hold|No payment was taken/);
  assert.match(checkout, /Original Checkout: Reconcile Before Paying/);
  assert.match(room, /allowStkPayment=\{false\}/);
  assert.match(room, /Check Original Payment Status/);
  assert.doesNotMatch(room, /Pay via M-Pesa STK Push|Start a protected STK request/);
  assert.match(chat, /allowStkPayment=\{false\}/);
  assert.match(chat, /Submit an Existing M-Pesa Receipt/);
  assert.doesNotMatch(chat, /Pay .* via M-Pesa Escrow/);
  assert.match(modal, /allowStkPayment = false/);
  assert.match(modal, /Status could not be checked\. A transfer may still be in flight/);
});

test("seller balances are withdrawable through reviewed manual M-Pesa payouts, not advertised as instant", () => {
  const guide = source("src/app/seller/guidelines/page.tsx");
  const pricing = source("src/app/pricing/page.tsx");
  const terms = source("src/app/terms/page.tsx");
  const earnings = source("src/app/seller/earnings/page.tsx");
  const dashboard = source("src/components/seller/SellerDashboardView.tsx");
  const staff = source("src/components/admin/AdminWithdrawalsTab.tsx");
  const create = source("src/app/seller/create-listing/page.tsx");
  assert.match(guide, /Reviewed manual M-Pesa withdrawals/);
  assert.doesNotMatch(guide, /M-Pesa withdrawals paused/);
  assert.match(pricing, /Withdrawals are separate and processed manually/);
  assert.match(terms, /reviewed and arranged manually/);
  assert.doesNotMatch(terms, /withdrawal requests are currently paused/);
  assert.match(earnings, /reviewed and arranged manually/);
  assert.doesNotMatch(earnings, /New withdrawal requests and payouts are paused/);
  assert.match(dashboard, /Withdraw to M-Pesa/);
  assert.doesNotMatch(dashboard, /Withdrawal Pause Details|Released to M-Pesa wallet once buyer verifies/);
  assert.match(staff, /Record Paid/);
  assert.match(staff, /Reject &amp; Restore/);
  assert.doesNotMatch(staff, /no payout retry or balance restoration/);
  assert.doesNotMatch(create, /Your Net M-Pesa Payout/);
});

test("swaps are not advertised anywhere; the room stays fail-closed", () => {
  const contact = source("src/app/contact/page.tsx");
  const faq = source("src/components/support/SupportMessageBuilder.tsx");
  const home = source("src/app/page.tsx");
  const search = source("src/components/marketplace/SmartSearchBar.tsx");
  const grid = source("src/components/marketplace/ListingGrid.tsx");
  const catalogue = source("src/lib/home/homepageInsights.ts");
  assert.doesNotMatch(contact, /Browse squads marked open to swaps and send a proposal|swap proposals, or scammer reports/);
  assert.match(contact, /New swap proposals, top-ups, and credential handovers are paused/);
  assert.doesNotMatch(faq, /before retrying so you do not pay twice/);
  assert.match(faq, /Do not start another STK prompt or send a new Till transfer/);
  assert.doesNotMatch(home, /Swap-Open Squads|Swap Open/);
  // The site does not surface swap suggestions or "Swaps Paused" chrome.
  assert.doesNotMatch(search, /Swaps Paused|Historical Swap Preferences/);
  assert.doesNotMatch(grid, /Swaps Paused|swap=1/);
  // Listing tiles no longer render a paused-swap tier for buyers.
  assert.doesNotMatch(catalogue, /Swaps Paused|no new proposals/);
  assert.match(source("src/app/api/admin/recall-claims/route.ts"), /outcome === "rejected"/);
  assert.match(source("src/app/api/admin/disputes/route.ts"), /action !== "refund_buyer"/);
});

test("payment confirmation requires the verified status endpoint rather than a Realtime status change", () => {
  const modal = source("src/components/payments/MpesaPaymentModal.tsx");
  assert.match(modal, /data\.status === "completed"/);
  assert.match(modal, /\/api\/payments\/status/);
  assert.doesNotMatch(modal, /postgres_changes|payload\.new\.status !== "payment_pending"/);
  const checkout = source("src/components/marketplace/DirectCheckoutForm.tsx");
  assert.match(checkout, /data\.status === "completed"/);
  assert.doesNotMatch(checkout, /postgres_changes|data\.status === "success"/);
});

test("private order rooms poll state safely and purchase checkout never reuses a swap top-up", () => {
  const orderRoom = source("src/components/escrow/OrderEscrowController.tsx");
  const checkout = source("src/app/api/payments/direct-checkout/route.ts");
  assert.match(orderRoom, /fetch\(`\/api\/orders\/\$\{encodeURIComponent\(order.id\)\}`/);
  assert.match(orderRoom, /document.visibilityState !== "visible"/);
  assert.match(orderRoom, /orderStateFingerprint\(latest\)/);
  assert.doesNotMatch(orderRoom, /postgres_changes|createClient\(/,
    "An unpublished Realtime table must not be the source of order state");
  assert.match(checkout, /\.eq\("order_type", "purchase"\)/);
  assert.match(checkout, /\.is\("swap_buyer_listing_id", null\)/);
});


test("blocked listing actions and payment guidance agree with current safety pauses", () => {
  const detail = source("src/app/(marketplace)/listings/[id]/page.tsx");
  const sticky = source("src/components/marketplace/ListingStickyBottomBar.tsx");
  const browse = source("src/app/(marketplace)/browse/page.tsx");
  assert.match(detail, /checkoutBlocked=\{!checkoutHistoryVerified \|\| hasPriorCheckout \|\| Boolean\(listing.reserved_until\)\}/);
  assert.match(sticky, /checkoutBlocked \? \(/);
  assert.match(sticky, /Contact Escrow Desk/);
  assert.match(browse, /reviewed manual M-Pesa withdrawals/);
  assert.doesNotMatch(browse, /Pay into M-Pesa Till/);
  // The viewer's OWN in-progress checkout is a resumable reservation, not a
  // hostile "prior checkout": the page offers Continue instead of the banner.
  assert.match(detail, /canResumeOwnCheckout/);
  assert.match(detail, /Your Checkout Is In Progress/);
  assert.match(detail, /Continue to Checkout/);
  assert.match(sticky, /resumeCheckoutHref/);
  assert.match(sticky, /Resume Checkout/);
});

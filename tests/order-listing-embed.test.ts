import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

// orders has TWO foreign keys to listings (listing_id and swap_buyer_listing_id).
// An unhinted PostgREST embed `listing:listings(...)` from an orders query is
// ambiguous and errors with PGRST201, which surfaced as "Order not found" for an
// order that exists and silently blocked every STK prompt and settlement read.
// Every orders->listings embed must hint the FK with `!listing_id`, exactly like
// the existing `profiles!buyer_id` / `profiles!seller_id` disambiguation.

// Files whose `listing:listings(...)` embed is rooted at the orders table
// (directly or via a nested order:orders(...) embed).
// Files whose ONLY listing embeds are rooted at orders, so no unhinted
// `listing:listings(` may remain anywhere in the file.
const ordersOnlyEmbedFiles = [
  "src/services/paymentService.ts",
  "src/services/escrowService.ts",
  "src/app/api/payments/status/route.ts",
  "src/app/api/admin/payments/route.ts",
  "src/app/api/admin/orders/route.ts",
  "src/app/api/admin/disputes/route.ts",
  "src/app/api/admin/summary/route.ts",
  "src/app/api/escrow/dispute/evidence/route.ts",
];

test("orders-only files disambiguate every listing embed with the listing_id FK", () => {
  for (const file of ordersOnlyEmbedFiles) {
    const src = fs.readFileSync(file, "utf8");
    assert.ok(/listing:listings[!(]/.test(src), `${file} should embed the order's listing`);
    assert.equal(
      /listing:listings\(/.test(src),
      false,
      `${file} still has an ambiguous unhinted listing:listings( embed`
    );
    assert.ok(
      /listing:listings!listing_id\(/.test(src),
      `${file} must hint the listing_id FK on its orders->listings embed`
    );
  }
});

test("the seller dashboard hints its orders embed but keeps the listing_offers embed plain", () => {
  const src = fs.readFileSync("src/app/dashboard/seller/page.tsx", "utf8");
  // The orders query (no price/manager_name) must be hinted.
  assert.ok(
    src.includes("listing:listings!listing_id(id, title, platform, overall_team_strength)"),
    "the seller dashboard orders->listings embed must hint the listing_id FK"
  );
  // The listing_offers query (single FK) stays unhinted.
  assert.ok(
    src.includes("listing:listings(id, title, price, platform, overall_team_strength, manager_name)"),
    "the seller dashboard listing_offers embed is unambiguous and stays plain"
  );
});

test("the STK initiation re-fetch and settlement read both hint the FK", () => {
  const service = fs.readFileSync("src/services/paymentService.ts", "utf8");
  assert.ok(
    service.includes('.select("*, listing:listings!listing_id(title)")'),
    "initiateOrderPayment must re-fetch the order with a disambiguated listing embed"
  );
  assert.ok(
    service.includes("order:orders(*, listing:listings!listing_id(title))"),
    "markPaymentSuccessful must read the order's listing with a disambiguated embed"
  );
});

test("single-FK tables keep their plain embed (no over-correction)", () => {
  // listing_offers and availability_pings have exactly one FK to listings, so
  // their embeds are unambiguous and must NOT be rewritten.
  const offers = fs.readFileSync("src/app/api/offers/route.ts", "utf8");
  assert.ok(/listing:listings\(/.test(offers), "listing_offers embeds stay unhinted");
  assert.equal(/listing:listings!listing_id\(/.test(offers), false);
});

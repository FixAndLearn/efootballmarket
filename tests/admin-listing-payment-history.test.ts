import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest, NextResponse } from "next/server";

type Row = Record<string, any>;
const listing = "11111111-1111-4111-8111-111111111111";
const another = "22222222-2222-4222-8222-222222222222";
class FakeDb {
  tables: Record<string, Row[]> = { listings: [{ id: listing, title: "Test", status: "published" }], orders: [], payments: [], escrow_accounts: [], mpesa_settlement_receipts: [], listing_payment_review_observations: [] };
  fail = "";
  incomplete = "";
  from(table: string) {
    const db = this;
    let filters: Array<(row: Row) => boolean> = [];
    let limit = Infinity;
    const query = {
      select(_fields: string, _options?: unknown) { return query; },
      eq(key: string, value: unknown) { filters.push(row => row[key] === value); return query; },
      in(key: string, values: unknown[]) { filters.push(row => values.includes(row[key])); return query; },
      or(value: string) {
        assert.equal(value, `listing_id.eq.${listing},swap_buyer_listing_id.eq.${listing}`);
        filters.push(row => row.listing_id === listing || row.swap_buyer_listing_id === listing);
        return query;
      },
      order(_key: string, _options: unknown) { return query; },
      limit(n: number) { limit = n; return query; },
      async maybeSingle() { return db.fail === table ? { data: null, error: {} } : { data: db.tables[table].find(row => filters.every(f => f(row))) || null, error: null }; },
      then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
        const rows = db.tables[table].filter(row => filters.every(f => f(row)));
        const result = db.fail === table ? { data: null, count: null, error: {} }
          : { data: rows.slice(0, limit), count: rows.length + (db.incomplete === table ? 1 : 0), error: null };
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    return query;
  }
}
const auth = require("@/lib/security/adminApi") as { requireAdminContext: any };
const original = auth.requireAdminContext;
const route: typeof import("@/app/api/admin/payments/listing-history/route") = require("@/app/api/admin/payments/listing-history/route");
const req = (value: string) => new NextRequest(`https://example.test/api/admin/payments/listing-history?listingId=${encodeURIComponent(value)}`);
async function withDb(fn: (db: FakeDb) => Promise<void>) {
  const db = new FakeDb();
  auth.requireAdminContext = async () => ({ admin: db });
  try { await fn(db); } finally { auth.requireAdminContext = original; }
}
function seed(db: FakeDb) {
  db.tables.orders = [
    { id: "order-1", listing_id: listing, status: "cancelled", order_number: "EFM-1" },
    { id: "order-2", listing_id: another, swap_buyer_listing_id: listing, status: "cancelled", order_number: "EFM-2" },
    { id: "other", listing_id: another },
  ];
  db.tables.payments = [
    { id: "payment-1", order_id: "order-1", status: "failed", raw_callback: { receipt_code: "BUYER-CLAIM", private_token: "do-not-return" } },
    { id: "payment-2", order_id: "order-1", status: "pending" },
  ];
  db.tables.escrow_accounts = [{ id: "escrow-1", order_id: "order-1", escrow_state: "pending" }];
  db.tables.mpesa_settlement_receipts = [
    { receipt_number: "TEST1", source: "marketplace", entity_id: "payment-1" },
    { receipt_number: "OTHER", source: "tournament", entity_id: "payment-1" },
  ];
}

test("listing review is admin-only and validates the listing identifier", async () => {
  auth.requireAdminContext = async () => ({ error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) });
  try { assert.equal((await route.GET(req(listing))).status, 403); } finally { auth.requireAdminContext = original; }
  await withDb(async () => {
    assert.equal((await route.GET(req("not-a-uuid,other"))).status, 400);
    assert.equal((await route.GET(req(another))).status, 404);
  });
});

test("listing review includes cancelled swap orders and orders without payment rows", async () => {
  await withDb(async db => {
    seed(db);
    const response = await route.GET(req(listing));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const result = await response.json();
    assert.equal(result.orders.length, 2);
    assert.equal(result.orders[1].attempts.length, 0);
    assert.equal(result.orders[0].attempts.length, 2);
    assert.equal(result.orders[0].attempts[0].submittedReceipt, "BUYER-CLAIM");
    assert.equal(result.orders[0].attempts[0].settlementReceipts.length, 1);
    assert.equal(result.orders[0].attempts[0].raw_callback, undefined);
    assert.equal(result.orders[0].escrow.length, 1);
    assert.match(result.warning, /not an atomic snapshot/i);
    assert.match(result.warning, /Reopening is not enabled/i);
  });
});

test("listing review fails closed on errors and truncated evidence", async () => {
  for (const table of ["orders", "payments", "escrow_accounts", "mpesa_settlement_receipts", "listing_payment_review_observations"]) {
    for (const mode of ["fail", "incomplete"] as const) {
      await withDb(async db => {
        seed(db); db[mode] = table;
        const response = await route.GET(req(listing));
        assert.equal(response.status, 503, `${mode} ${table}`);
        assert.match((await response.json()).error, /Do not treat this history as clear/);
      });
    }
  }
  await withDb(async db => {
    db.fail = "listings";
    assert.equal((await route.GET(req(listing))).status, 503);
  });
});

test("evidence observations require an authenticated admin and bind the actor to the session", async () => {
  const actor = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const payment = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  let calls = 0;
  let args: any;
  const input = { listingId: listing, orderId: another, paymentId: payment, source: "customer_report", outcome: "cancelled", reference: "case-12345", coverageStart: null, coverageEnd: null };
  const post = (body: any) => new NextRequest("https://example.test/api/admin/payments/listing-history", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  auth.requireAdminContext = async () => ({ user: { id: actor }, admin: { rpc: async (name: string, value: any) => { calls++; assert.equal(name, "record_listing_payment_observation"); args = value; return { data: payment, error: null }; } } });
  try {
    assert.equal((await route.POST(post({ ...input, actorId: "attacker" }))).status, 400);
    assert.equal((await route.POST(post({ ...input, source: "merchant_statement", outcome: "cancelled" }))).status, 400);
    assert.equal((await route.POST(post({ ...input, source: "provider_record", paymentId: null }))).status, 400);
    assert.equal(calls, 0);
    const response = await route.POST(post(input));
    assert.equal(response.status, 201);
    assert.equal(args.p_actor_id, actor);
    assert.equal(args.p_evidence_source, "customer_report");
    assert.match((await response.json()).message, /remains blocked/);
  } finally { auth.requireAdminContext = original; }
});

test("clearance approval is flag-gated and restricted to an explicitly confirming super-admin", async () => {
  const actor = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const flag = process.env.LISTING_CLEARANCE_V3_ENABLED;
  let superAdmin = false; let calls = 0;
  const post = (body: any) => new NextRequest("https://example.test/api/admin/payments/listing-history", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const body = { action: "approve_clearance", listingId: listing, confirmation: "I verified every buyer, provider attempt, and current merchant statement" };
  auth.requireAdminContext = async () => ({ user: { id: actor }, isSuperAdmin: superAdmin, admin: { rpc: async (name: string, args: any) => {
    calls++; assert.equal(name, "review_listing_checkout_clearance_v3"); assert.equal(args.p_actor_id, actor); return { data: another, error: null };
  } } });
  try {
    delete process.env.LISTING_CLEARANCE_V3_ENABLED;
    assert.equal((await route.POST(post(body))).status, 403);
    process.env.LISTING_CLEARANCE_V3_ENABLED = "true";
    assert.equal((await route.POST(post(body))).status, 403);
    superAdmin = true;
    assert.equal((await route.POST(post({ ...body, confirmation: "yes" }))).status, 400);
    assert.equal(calls, 0);
    assert.equal((await route.POST(post(body))).status, 201);
    assert.equal(calls, 1);
  } finally { auth.requireAdminContext = original; if (flag === undefined) delete process.env.LISTING_CLEARANCE_V3_ENABLED; else process.env.LISTING_CLEARANCE_V3_ENABLED = flag; }
});

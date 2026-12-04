import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

const listingId = "33333333-3333-4333-8333-333333333333";
const orderId = "44444444-4444-4444-8444-444444444444";
const buyerId = "55555555-5555-4555-8555-555555555555";
const sellerId = "66666666-6666-4666-8666-666666666666";
const failure = { message: "synthetic ledger failure", code: "DB_DOWN" };
const listing = { id: listingId, seller_id: sellerId, status: "published", price: 2000,
  title: "Protected squad", currency: "KES", deleted_at: null,
  seller: { username: "seller", is_suspended: false } };
const order = { id: orderId, listing_id: listingId, buyer_id: buyerId, seller_id: sellerId,
  order_number: "EFM-TEST", total_amount: 2000, platform_fee: 100,
  seller_net_amount: 1900, currency: "KES", status: "payment_pending", order_type: "purchase" };
const escrow = { id: "77777777-7777-4777-8777-777777777777", buyer_id: buyerId,
  seller_id: sellerId, gross_amount: 2000, fee_amount: 100, net_amount: 1900,
  currency: "KES", escrow_state: "pending" };
const adminModule = require("@/lib/supabase/admin") as {
  createAdminClient: () => unknown; hasServiceRoleKey: () => boolean;
};
const serverModule = require("@/lib/supabase/server") as { createServerSupabaseClient: () => Promise<unknown> };
const rateModule = require("@/lib/security/rateLimiter") as {
  checkRateLimit: () => Promise<unknown>;
  claimIdempotencyKey: () => Promise<unknown>;
  completeIdempotencyKey: (...args: any[]) => Promise<unknown>;
  releaseIdempotencyKey: () => Promise<unknown>;
};
const settingsModule = require("@/lib/settings/platformSettings") as { getPlatformSettings: () => Promise<unknown> };
const alertsModule = require("@/lib/notifications/adminAlert") as { dispatchAdminWhatsAppAlert: () => Promise<unknown> };
const paymentModule = require("@/services/paymentService") as {
  PaymentService: { prototype: { initiateOrderPayment: () => Promise<unknown> } };
};
const checkout: typeof import("@/app/api/payments/direct-checkout/route") = require("@/app/api/payments/direct-checkout/route");
const stk: typeof import("@/app/api/payments/mpesa/stkpush/route") = require("@/app/api/payments/mpesa/stkpush/route");
const saved = { client: adminModule.createAdminClient, key: adminModule.hasServiceRoleKey,
  server: serverModule.createServerSupabaseClient, check: rateModule.checkRateLimit,
  claim: rateModule.claimIdempotencyKey, complete: rateModule.completeIdempotencyKey,
  release: rateModule.releaseIdempotencyKey, settings: settingsModule.getPlatformSettings,
  alert: alertsModule.dispatchAdminWhatsAppAlert,
  initiate: paymentModule.PaymentService.prototype.initiateOrderPayment };

function fakeDb() {
  const db = {
    calls: [] as Array<{ table: string; op: string; payload?: any; filters: Record<string, any> }>,
    rpcs: [] as Array<{ name: string; args?: any }>,
    attempts: [] as any[],
    reused: false,
    prepared: false,
    missingPrepareRpc: false,
    canPrepare: true,
    canReserve: true,
    attemptReadError: false,
    attemptCountOffset: 0,
    insertError: false,
    orderReadError: false,
    escrowMissing: false,
    isSwap: false,
    protocolVersion: 1,
    rpc(name: string, args?: any) {
      this.rpcs.push({ name, args });
      if (name === "create_protected_purchase_order_v2") {
        if (this.missingPrepareRpc) return Promise.resolve({ data: null, error: failure });
        if (!this.canPrepare) return Promise.resolve({ data: null, error: null });
        this.prepared = true;
        return Promise.resolve({ data: orderId, error: null });
      }
      if (name === "reserve_protected_purchase_checkout_v2") {
        return Promise.resolve({ data: this.canReserve, error: null });
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
    from(table: string) {
      const database = this;
      let op = "select";
      let payload: any;
      const filters: Record<string, any> = {};
      const query: any = {
        select() { return query; },
        insert(data: any) { op = "insert"; payload = data; return query; },
        eq(key: string, value: any) { filters[key] = value; return query; },
        is(key: string, value: any) { filters[key] = value; return query; },
        order() { return query; }, limit() { return query; },
        single() { return run(); }, maybeSingle() { return run(); },
        then(onFulfilled: (reply: any) => unknown, onRejected?: (error: unknown) => unknown) {
          return Promise.resolve(run()).then(onFulfilled, onRejected);
        },
      };
      function run() {
        database.calls.push({ table, op, payload, filters: { ...filters } });
        if (table === "listings") return { data: listing, error: null };
        if (table === "profiles") return { data: { id: buyerId }, error: null };
        if (table === "orders") {
          if (op !== "select") throw new Error("Order creation must be atomic in the versioned RPC");
          if (database.orderReadError) return { data: null, error: failure };
          // Buyer's existing order query is filtered by price. The new order
          // readback is filtered by id, and the STK ownership read is also by id.
          const exists = filters.total_amount !== undefined ? database.reused :
            database.prepared || database.reused;
          const baseOrder = { ...order, checkout_protocol_version: database.protocolVersion };
          return { data: exists ? (database.isSwap ? { ...baseOrder, order_type: "swap" } : baseOrder) : null,
            error: null };
        }
        if (table === "escrow_accounts") return { data: database.escrowMissing ? null : escrow, error: null };
        if (table === "payments") {
          if (op === "insert") return database.insertError
            ? { data: null, error: failure } : { data: { id: "88888888-8888-4888-8888-888888888888" }, error: null };
          return database.attemptReadError ? { data: null, error: failure, count: null }
            : { data: database.attempts, error: null,
              count: database.attempts.length + database.attemptCountOffset };
        }
        throw new Error(`Unexpected DB table: ${table}`);
      }
      return query;
    },
  };
  return db;
}

type FakeDb = ReturnType<typeof fakeDb>;
const manualRequest = (phoneNumber = "0712345678") => new NextRequest("https://www.efootballmarket.co.ke/api/payments/direct-checkout", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ listingId, phoneNumber, paymentMode: "manual" }),
});
const stkRequest = () => new NextRequest("https://www.efootballmarket.co.ke/api/payments/mpesa/stkpush", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ orderId, phoneNumber: "0712345678" }),
});

async function withCheckout(run: (db: FakeDb, receipts: any[]) => Promise<void>) {
  const db = fakeDb();
  const receipts: any[] = [];
  adminModule.createAdminClient = () => db;
  adminModule.hasServiceRoleKey = () => true;
  serverModule.createServerSupabaseClient = async () => ({ auth: { getUser: async () => ({ data: { user: { id: buyerId } }, error: null }) } });
  rateModule.checkRateLimit = async () => ({ success: true });
  rateModule.claimIdempotencyKey = async () => ({ status: "acquired", ownerToken: "test-owner" });
  rateModule.completeIdempotencyKey = async (...args) => { receipts.push(args); return true; };
  rateModule.releaseIdempotencyKey = async () => true;
  settingsModule.getPlatformSettings = async () => ({ source: "database", platformFeePercent: 5,
    escrowInspectionHours: 24, minWithdrawalAmount: 200 });
  alertsModule.dispatchAdminWhatsAppAlert = async () => ({});
  paymentModule.PaymentService.prototype.initiateOrderPayment = async () => {
    throw new Error("No provider request may start in a manual checkout test");
  };
  try { await run(db, receipts); } finally {
    adminModule.createAdminClient = saved.client;
    adminModule.hasServiceRoleKey = saved.key;
    serverModule.createServerSupabaseClient = saved.server;
    rateModule.checkRateLimit = saved.check;
    rateModule.claimIdempotencyKey = saved.claim;
    rateModule.completeIdempotencyKey = saved.complete;
    rateModule.releaseIdempotencyKey = saved.release;
    settingsModule.getPlatformSettings = saved.settings;
    alertsModule.dispatchAdminWhatsAppAlert = saved.alert;
    paymentModule.PaymentService.prototype.initiateOrderPayment = saved.initiate;
  }
}

async function noInstructions(response: Response, status: number) {
  assert.equal(response.status, status);
  const data = await response.json();
  assert.equal(data.tillNumber, undefined);
  assert.equal(data.manualMode, undefined);
  return data;
}

test("direct checkout refuses international and non-mobile phones before issuing instructions or reserving stock", async () => {
  await withCheckout(async (db) => {
    for (const phone of ["+256712345678", "+254212345678", "072123456789"]) {
      await noInstructions(await checkout.POST(manualRequest(phone)), 400);
    }
    assert.equal(db.rpcs.length, 0);
    assert.equal(db.calls.some((call) => call.table === "payments"), false);
  });
});

test("manual Till details require atomic new order, a verified escrow, and a durable payment intent", async () => {
  await withCheckout(async (db, receipts) => {
    const response = await checkout.POST(manualRequest());
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.manualMode, true);
    assert.equal(data.orderId, orderId);
    assert.equal(data.tillNumber, "1572931");
    assert.deepEqual(db.rpcs.map((call) => call.name), ["create_protected_purchase_order_v2"]);
    assert.equal(db.rpcs[0].args.p_platform_fee, 100);
    assert.equal(db.rpcs[0].args.p_buyer_phone, "254712345678");
    const insert = db.calls.find((call) => call.table === "payments" && call.op === "insert");
    assert.equal(insert?.payload?.status, "pending");
    assert.equal(insert?.payload?.raw_callback?.verification_state, "manual_till_instructions_issued");
    assert.equal(receipts.length, 1, "The cached instruction must follow the ledger insert");
    assert.equal(db.calls.some((call) => call.table === "orders" && call.op === "insert"), false);
  });
});

test("missing rollout migration, contested listing, or missing escrow never show Till details or start STK", async () => {
  await withCheckout(async (db) => {
    db.missingPrepareRpc = true;
    await noInstructions(await checkout.POST(manualRequest()), 503);
    assert.equal(db.calls.some((call) => call.table === "payments"), false);
    db.rpcs.length = 0;
    await noInstructions(await checkout.POST(new NextRequest(manualRequest().url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listingId, phoneNumber: "0712345678", paymentMode: "stk" }),
    })), 503);
    assert.deepEqual(db.rpcs.map((call) => call.name), ["create_protected_purchase_order_v2"]);
    db.missingPrepareRpc = false;
    db.canPrepare = false;
    await noInstructions(await checkout.POST(manualRequest()), 409);
    db.canPrepare = true;
    db.escrowMissing = true;
    await noInstructions(await checkout.POST(manualRequest()), 503);
    assert.equal(db.calls.some((call) => call.table === "payments" && call.op === "insert"), false);
  });
});

test("failed, capped or ambiguous payment reads and inserts cannot replay manual instructions", async () => {
  for (const scenario of ["read", "capped", "insert", "other-stk", "other-manual"]) {
    await withCheckout(async (db) => {
      if (scenario === "read") db.attemptReadError = true;
      if (scenario === "capped") db.attemptCountOffset = 1;
      if (scenario === "insert") db.insertError = true;
      if (scenario === "other-stk") db.attempts = [{ id: "prior", checkout_request_id: "provider-transaction", status: "pending" }];
      if (scenario === "other-manual") db.attempts = [{ id: "prior", status: "pending",
        raw_callback: { verification_state: "manual_till_instructions_issued" } }];
      const response = await checkout.POST(manualRequest());
      await noInstructions(response, ["read", "capped", "insert"].includes(scenario) ? 503 : 409);
      assert.equal(db.calls.filter((call) => call.table === "payments" && call.op === "insert").length,
        scenario === "insert" ? 1 : 0);
    });
  }
});

test("reused legacy order and cached manual response never reissue details", async () => {
  await withCheckout(async (db) => {
    db.reused = true;
    const reused = await noInstructions(await checkout.POST(manualRequest()), 409);
    assert.equal(reused.orderId, orderId);
    assert.deepEqual(db.rpcs.map((call) => call.name), ["reserve_protected_purchase_checkout_v2"]);
    db.rpcs.length = 0;
    rateModule.claimIdempotencyKey = async () => ({ status: "cached", response: { orderId, manualMode: true, tillNumber: "1572931" } });
    const cached = await noInstructions(await checkout.POST(manualRequest()), 409);
    assert.equal(cached.orderId, orderId);
    assert.deepEqual(db.rpcs, [], "A cached response must not contact the provider or reserve another listing");
  });
});

test("a resumed atomic v2 order with zero attempts may prepare its first Manual Till attempt", async () => {
  await withCheckout(async (db) => {
    db.reused = true;
    db.protocolVersion = 2;
    db.attempts = [];
    const response = await checkout.POST(manualRequest());
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.manualMode, true);
    assert.equal(data.tillNumber, "1572931");
    assert.deepEqual(db.rpcs.map((call) => call.name), ["reserve_protected_purchase_checkout_v2"]);
    const insert = db.calls.find((call) => call.table === "payments" && call.op === "insert");
    assert.equal(insert?.payload?.raw_callback?.verification_state, "manual_till_instructions_issued");
  });
});

test("a resumed atomic v2 order with an existing attempt never reissues Manual Till details", async () => {
  await withCheckout(async (db) => {
    db.reused = true;
    db.protocolVersion = 2;
    db.attempts = [{ id: "prior", status: "pending",
      raw_callback: { verification_state: "manual_till_instructions_issued" } }];
    await noInstructions(await checkout.POST(manualRequest()), 409);
    assert.equal(db.calls.some((call) => call.table === "payments" && call.op === "insert"), false);
  });
});

test("swap top-ups, ownership errors, and lost reservations stop existing-order STK before provider", async () => {
  await withCheckout(async (db) => {
    db.reused = true;
    db.isSwap = true;
    assert.equal((await stk.POST(stkRequest())).status, 409);
    assert.equal(db.rpcs.length, 0);
    db.isSwap = false;
    db.orderReadError = true;
    assert.equal((await stk.POST(stkRequest())).status, 503);
    db.orderReadError = false;
    db.canReserve = false;
    assert.equal((await stk.POST(stkRequest())).status, 409);
    assert.deepEqual(db.rpcs.map((call) => call.name), ["reserve_protected_purchase_checkout_v2"]);
  });
});

test("a protected STK response never exposes Manual Till instructions", async () => {
  await withCheckout(async (db) => {
    paymentModule.PaymentService.prototype.initiateOrderPayment = async () => ({
      checkoutRequestId: "CHK-TEST", customerMessage: "Check your phone for the PIN prompt.",
    });
    const response = await checkout.POST(new NextRequest(manualRequest().url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listingId, phoneNumber: "0712345678", paymentMode: "stk" }),
    }));
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.checkoutRequestId, "CHK-TEST");
    assert.equal(data.tillNumber, undefined,
      "An STK response must not invite an untracked second Manual Till transfer");
    assert.deepEqual(db.rpcs.map((call) => call.name), ["create_protected_purchase_order_v2"]);
  });
});

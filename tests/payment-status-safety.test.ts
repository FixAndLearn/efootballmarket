import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

const orderId = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";
const otherUserId = "33333333-3333-4333-8333-333333333333";
const paymentId = "44444444-4444-4444-8444-444444444444";
const receipt = "UJI9EA6SM1";
const dbError = { message: "synthetic database read failed", code: "DB_DOWN" };

const server = require("@/lib/supabase/server") as { createServerSupabaseClient: () => Promise<unknown> };
const admin = require("@/lib/supabase/admin") as {
  createAdminClient: () => unknown; hasServiceRoleKey: () => boolean;
};
const limiter = require("@/lib/security/rateLimiter") as { checkRateLimit: () => Promise<unknown> };
const provider = require("@/lib/mpesa/client") as { mpesaClient: {
  supportsIncomingStatusChecks: () => boolean;
  checkIncomingPaymentStatus: (id: string, merchant?: string) => Promise<unknown>;
  getIncomingPaymentProvider: () => string;
} };
const payments = require("@/services/paymentService") as {
  PaymentService: { prototype: { markPaymentSuccessful: (...args: any[]) => Promise<void> } };
};
const alerts = require("@/lib/notifications/adminAlert") as {
  dispatchAdminOrderAlert: () => Promise<unknown>;
};
const cache = require("@/lib/cache/publicHomepageCache") as { revalidatePublicHomepageCache: () => void };
const saved = {
  client: server.createServerSupabaseClient,
  admin: admin.createAdminClient, key: admin.hasServiceRoleKey,
  limiter: limiter.checkRateLimit,
  supports: provider.mpesaClient.supportsIncomingStatusChecks,
  status: provider.mpesaClient.checkIncomingPaymentStatus,
  provider: provider.mpesaClient.getIncomingPaymentProvider,
  settle: payments.PaymentService.prototype.markPaymentSuccessful,
  alert: alerts.dispatchAdminOrderAlert,
  revalidate: cache.revalidatePublicHomepageCache,
};
const route: typeof import("@/app/api/payments/status/route") =
  require("@/app/api/payments/status/route");

type Attempt = {
  id: string; order_id: string; status: string; amount: number;
  checkout_request_id?: string | null; merchant_request_id?: string | null;
  mpesa_receipt_number?: string | null; raw_callback?: Record<string, unknown> | null;
  result_desc?: string | null;
};
const pending = (extras: Partial<Attempt> = {}): Attempt => ({
  id: paymentId, order_id: orderId, status: "pending", amount: 2000,
  checkout_request_id: "CHK-OLD", merchant_request_id: "MER-OLD",
  raw_callback: null, ...extras,
});
const safePreProviderFailure = (extras: Partial<Attempt> = {}): Attempt => pending({
  id: "55555555-5555-4555-8555-555555555555", status: "failed",
  checkout_request_id: null, merchant_request_id: null,
  result_desc: "Provider request was not started.", ...extras,
});

class FakeStatusDb {
  userId: string | null = userId;
  serviceAvailable = true;
  failOrder = false;
  failOrderPayments = false;
  failReceipt = false;
  failCheckout = false;
  failMerchant = false;
  failClaim = false;
  historyCountOffset = 0;
  lostClaimRace = false;
  order = { id: orderId, buyer_id: userId, seller_id: "seller", status: "payment_pending",
    order_type: "purchase", swap_buyer_listing_id: null as string | null,
    total_amount: 2000, currency: "KES", order_number: "EFM-TEST", listing: { title: "Squad" } };
  attempts: Attempt[] = [];
  settlementClaim: Record<string, unknown> | null = null;
  calls: Array<{ table: string; op: string; filters: Record<string, unknown>; payload?: any }> = [];
  writes: Array<{ table: string; op: string; filters: Record<string, unknown>; payload?: any }> = [];
  providerQueries: string[] = [];
  settlements: Array<{ id: string; settlement: Record<string, unknown> }> = [];
  sentAlerts = 0;

  from(table: string) {
    const db = this;
    let op = "select";
    let payload: any;
    let withCount = false;
    const filters: Record<string, unknown> = {};
    const query: any = {
      select(_columns: string, options?: { count?: string }) {
        withCount = options?.count === "exact";
        return query;
      },
      eq(key: string, value: unknown) { filters[key] = value; return query; },
      is(key: string, value: unknown) { filters[`is:${key}`] = value; return query; },
      in(key: string, values: unknown[]) { filters[`in:${key}`] = values; return query; },
      order() { return query; },
      limit() { return query; },
      update(value: any) { op = "update"; payload = value; return query; },
      insert(value: any) { op = "insert"; payload = value; return query; },
      single() { return Promise.resolve(read(true)); },
      maybeSingle() { return Promise.resolve(read(true)); },
      then(resolve: (value: any) => unknown, reject?: (error: unknown) => unknown) {
        return Promise.resolve(read(false)).then(resolve, reject);
      },
    };
    function read(single: boolean): any {
      const call = { table, op, filters: { ...filters }, payload };
      db.calls.push(call);
      if (op === "update" || op === "insert") {
        db.writes.push(call);
        if (table !== "payments") throw new Error("Receipt submission cannot mutate orders or escrow");
        if (db.lostClaimRace) return { data: null, error: null };
        if (op === "update") {
          const existing = db.attempts.find((row) => row.id === filters.id && row.order_id === filters.order_id);
          const raw = existing?.raw_callback;
          const canUpdate = existing?.status === "pending" &&
            (filters["is:raw_callback"] === null ? raw == null :
              filters["raw_callback->>verification_state"] === raw?.verification_state &&
              !raw?.buyer_submitted_receipt);
          if (!canUpdate) return { data: null, error: null };
          existing.raw_callback = payload.raw_callback;
          return { data: { id: existing.id }, error: null };
        }
        const inserted = pending({
          ...payload, id: "66666666-6666-4666-8666-666666666666",
        });
        db.attempts.unshift(inserted);
        return { data: { id: inserted.id }, error: null };
      }
      if (table === "orders") {
        return db.failOrder ? { data: null, error: dbError }
          : { data: db.order, error: null };
      }
      if (table === "payments") {
        if (filters.mpesa_receipt_number) {
          return { data: db.attempts.find((row) => row.mpesa_receipt_number === filters.mpesa_receipt_number) || null,
            error: db.failReceipt ? dbError : null };
        }
        if (filters.checkout_request_id) {
          return { data: db.attempts.filter((row) => row.checkout_request_id === filters.checkout_request_id),
            error: db.failCheckout ? dbError : null };
        }
        if (filters.merchant_request_id) {
          return { data: db.attempts.filter((row) => row.merchant_request_id === filters.merchant_request_id),
            error: db.failMerchant ? dbError : null };
        }
        if (filters.order_id) {
          return db.failOrderPayments ? { data: null, count: null, error: dbError } :
            { data: single ? db.attempts[0] || null : db.attempts,
              count: withCount ? db.attempts.length + db.historyCountOffset : null, error: null };
        }
      }
      if (table === "mpesa_settlement_receipts") {
        return { data: db.settlementClaim, error: db.failClaim ? dbError : null };
      }
      throw new Error(`Unexpected DB table ${table} or filter ${JSON.stringify(filters)}`);
    }
    return query;
  }
}

async function withStatusDb(fn: (db: FakeStatusDb) => Promise<void>) {
  const db = new FakeStatusDb();
  server.createServerSupabaseClient = async () => ({ auth: { getUser: async () => ({
    data: { user: db.userId ? { id: db.userId, phone: "254712345678" } : null }, error: null,
  }) } });
  admin.createAdminClient = () => db;
  admin.hasServiceRoleKey = () => db.serviceAvailable;
  limiter.checkRateLimit = async () => ({ success: true });
  provider.mpesaClient.supportsIncomingStatusChecks = () => false;
  provider.mpesaClient.checkIncomingPaymentStatus = async () => null;
  provider.mpesaClient.getIncomingPaymentProvider = () => "paywave";
  payments.PaymentService.prototype.markPaymentSuccessful = async (id, settlement) => {
    db.settlements.push({ id, settlement });
  };
  alerts.dispatchAdminOrderAlert = async () => { db.sentAlerts++; return {}; };
  cache.revalidatePublicHomepageCache = () => {};
  try { await fn(db); } finally {
    server.createServerSupabaseClient = saved.client;
    admin.createAdminClient = saved.admin;
    admin.hasServiceRoleKey = saved.key;
    limiter.checkRateLimit = saved.limiter;
    provider.mpesaClient.supportsIncomingStatusChecks = saved.supports;
    provider.mpesaClient.checkIncomingPaymentStatus = saved.status;
    provider.mpesaClient.getIncomingPaymentProvider = saved.provider;
    payments.PaymentService.prototype.markPaymentSuccessful = saved.settle;
    alerts.dispatchAdminOrderAlert = saved.alert;
    cache.revalidatePublicHomepageCache = saved.revalidate;
  }
}

const get = (query: string) => new NextRequest(
  `https://www.efootballmarket.co.ke/api/payments/status?${query}`
);
const post = (code = receipt, checkoutRequestId?: string) => new NextRequest(
  "https://www.efootballmarket.co.ke/api/payments/status", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ orderId, receiptNumber: code, checkoutRequestId }),
  }
);

test("status lookups fail closed on unreadable or truncated order/payment history and missing service role", async () => {
  await withStatusDb(async (db) => {
    db.failOrder = true;
    const orderDown = await route.GET(get(`orderId=${orderId}`));
    assert.equal(orderDown.status, 503);
    assert.match((await orderDown.json()).error, /Do not pay again/);
    assert.equal(db.calls.filter((s) => s.table === "payments").length, 0);

    db.failOrder = false;
    db.failOrderPayments = true;
    assert.equal((await route.GET(get(`orderId=${orderId}`))).status, 503);
    db.failOrderPayments = false;
    db.historyCountOffset = 1;
    assert.equal((await route.GET(get(`orderId=${orderId}`))).status, 503,
      "A PostgREST-capped result must not look like a complete payment history");
    db.historyCountOffset = 0;
    db.failCheckout = true;
    assert.equal((await route.GET(get("checkoutRequestId=CHK-OLD"))).status, 503);
    db.failCheckout = false;
    db.failMerchant = true;
    assert.equal((await route.GET(get("checkoutRequestId=CHK-OLD"))).status, 503);
    db.serviceAvailable = false;
    assert.equal((await route.GET(get(`orderId=${orderId}`))).status, 503);
    assert.deepEqual(db.writes, []);
  });
});

test("status needs order ownership or a stored provider ID; an unknown ID is never proof of no charge", async () => {
  await withStatusDb(async (db) => {
    db.attempts = [pending()];
    db.userId = null;
    assert.equal((await route.GET(get(`orderId=${orderId}`))).status, 401);
    assert.equal((await route.GET(get("checkoutRequestId=UNKNOWN"))).status, 404);
    assert.equal((await route.GET(get(`orderId=${orderId}&checkoutRequestId=WRONG`))).status, 400);
    assert.equal((await route.GET(get(`orderId=${orderId}&checkoutRequestId=CHK-OLD`))).status, 200);
    db.userId = otherUserId;
    assert.equal((await route.GET(get(`orderId=${orderId}&checkoutRequestId=CHK-OLD`))).status, 403);
    assert.deepEqual(db.writes, []);
  });
});

test("a legacy swap top-up is never auto-settled or assigned a purchase receipt claim", async () => {
  await withStatusDb(async (db) => {
    db.attempts = [pending()];
    db.order.order_type = "swap";
    db.order.swap_buyer_listing_id = "77777777-7777-4777-8777-777777777777";
    const getResponse = await route.GET(get(`orderId=${orderId}`));
    assert.equal(getResponse.status, 503);
    assert.match((await getResponse.json()).error, /atomic dual-listing/);
    assert.equal((await route.POST(post())).status, 503);
    assert.deepEqual(db.settlements, []);
    assert.deepEqual(db.writes, []);
  });
});

test("multiple potentially paid attempts pause polling and receipt changes, even if the older payment was confirmed", async () => {
  await withStatusDb(async (db) => {
    db.attempts = [pending({ id: "new", checkout_request_id: "CHK-NEW" }),
      pending({ status: "failed", raw_callback: { ResultDesc: "failure callback" } })];
    const getResponse = await route.GET(get(`orderId=${orderId}&checkoutRequestId=CHK-OLD`));
    assert.equal(getResponse.status, 503);
    assert.match((await getResponse.json()).error, /Multiple payment attempts/);
    assert.equal((await route.POST(post())).status, 503);
    db.attempts[1] = pending({ status: "completed", mpesa_receipt_number: receipt });
    db.order.status = "escrow_locked";
    assert.equal((await route.GET(get(`orderId=${orderId}`))).status, 503);
    assert.equal((await route.POST(post())).status, 503);
    assert.deepEqual(db.settlements, []);
    assert.deepEqual(db.writes, []);
  });
});

test("an older single real attempt is checked despite a newer proven pre-provider failure", async () => {
  await withStatusDb(async (db) => {
    db.attempts = [safePreProviderFailure(), pending({ status: "failed" })];
    provider.mpesaClient.supportsIncomingStatusChecks = () => true;
    provider.mpesaClient.checkIncomingPaymentStatus = async (id) => {
      db.providerQueries.push(id);
      return { isSuccess: true, receiptNumber: receipt, amount: 2000 };
    };
    const getResponse = await route.GET(get(`orderId=${orderId}&checkoutRequestId=CHK-OLD&forceCheck=true`));
    assert.equal(getResponse.status, 200);
    assert.equal((await getResponse.json()).status, "completed");
    assert.deepEqual(db.providerQueries, ["CHK-OLD"]);
    assert.equal(db.settlements[0].id, paymentId);
    assert.equal(db.settlements[0].settlement.receiptNumber, receipt);
    db.settlements.length = 0;
    const postResponse = await route.POST(post(receipt, "CHK-OLD"));
    assert.equal(postResponse.status, 200);
    assert.equal(db.settlements[0].id, paymentId);
    assert.deepEqual(db.writes, [], "Provider settlement uses the mocked atomic service, not an unverified direct update");
  });
});

test("completed status requires matching receipt, global provider proof, full amount and funded order", async () => {
  await withStatusDb(async (db) => {
    db.attempts = [safePreProviderFailure(), pending({ status: "completed", mpesa_receipt_number: receipt })];
    db.order.status = "escrow_locked";
    const okClaim = { source: "marketplace", entity_id: paymentId, provider: "paywave",
      verification_method: "provider_status_query", transaction_id: "CHK-OLD", amount: 2000 };
    assert.equal((await route.GET(get(`orderId=${orderId}`))).status, 503, "No receipt claim is not a settlement");
    db.settlementClaim = { ...okClaim, entity_id: "wrong" };
    assert.equal((await route.GET(get(`orderId=${orderId}`))).status, 503);
    db.settlementClaim = okClaim;
    const confirmed = await route.GET(get(`orderId=${orderId}`));
    assert.equal(confirmed.status, 200);
    assert.equal((await confirmed.json()).receiptNumber, receipt);
    db.userId = null;
    const anonymous = await route.GET(get("checkoutRequestId=CHK-OLD"));
    assert.equal(anonymous.status, 200);
    assert.equal((await anonymous.json()).receiptNumber, "UJI****M1");
    db.userId = userId;
    db.order.status = "cancelled";
    assert.equal((await route.GET(get(`orderId=${orderId}`))).status, 503);
    db.order.status = "escrow_locked";
    db.settlementClaim = { ...okClaim, amount: 200 };
    assert.equal((await route.GET(get(`orderId=${orderId}`))).status, 503);
    assert.deepEqual(db.settlements, []);
  });
});

test("provider success without receipt or matching amount never completes an order", async () => {
  await withStatusDb(async (db) => {
    db.attempts = [pending()];
    provider.mpesaClient.supportsIncomingStatusChecks = () => true;
    provider.mpesaClient.checkIncomingPaymentStatus = async () => ({ isSuccess: true, amount: 2000 });
    assert.equal((await route.GET(get(`orderId=${orderId}`))).status, 503);
    assert.equal((await route.POST(post())).status, 503);
    provider.mpesaClient.checkIncomingPaymentStatus = async () => ({
      isSuccess: true, receiptNumber: "UDD8JE2FZ1", amount: 200,
    });
    assert.equal((await route.POST(post())).status, 503);
    assert.deepEqual(db.settlements, []);
    assert.deepEqual(db.writes, []);
  });
});

test("receipt submission refuses failed uniqueness/history reads and changed order state without writing", async () => {
  await withStatusDb(async (db) => {
    db.failReceipt = true;
    const receiptDown = await route.POST(post());
    assert.equal(receiptDown.status, 503);
    assert.match((await receiptDown.json()).error, /already used/);
    db.failReceipt = false;
    db.failOrderPayments = true;
    const historyDown = await route.POST(post());
    assert.equal(historyDown.status, 503);
    assert.match((await historyDown.json()).error, /No receipt claim was created/);
    db.failOrderPayments = false;
    db.historyCountOffset = 1;
    assert.equal((await route.POST(post())).status, 503);
    db.historyCountOffset = 0;
    db.order.status = "cancelled";
    assert.equal((await route.POST(post())).status, 409);
    db.order.status = "payment_pending";
    db.serviceAvailable = false;
    assert.equal((await route.POST(post())).status, 503);
    assert.deepEqual(db.writes, []);
  });
});

test("unverified receipt claim is write-once and never overwrites provider evidence or another claim", async () => {
  await withStatusDb(async (db) => {
    db.attempts = [pending({ checkout_request_id: null, merchant_request_id: null,
      raw_callback: { verification_state: "manual_till_instructions_issued", instructions_issued_at: "2026-11-29" } })];
    const first = await route.POST(post());
    assert.equal(first.status, 202);
    assert.equal((await first.json()).status, "pending_verification");
    assert.equal(db.attempts[0].raw_callback?.buyer_submitted_receipt, receipt);
    assert.equal(db.writes.length, 1);
    assert.equal(db.writes[0].filters["raw_callback->>verification_state"], "manual_till_instructions_issued");
    assert.equal(db.sentAlerts, 1);
    assert.equal((await route.POST(post())).status, 202);
    assert.equal(db.writes.length, 1, "Same receipt is idempotent, without duplicate alert");
    assert.equal((await route.POST(post("UJD9J9UHFD"))).status, 409);
    assert.equal(db.writes.length, 1, "Different receipt cannot silently replace the first");
    db.attempts[0].status = "failed";
    assert.equal((await route.POST(post())).status, 503, "Claim plus failed callback requires operator reconciliation");
    db.attempts[0] = pending({ raw_callback: { ResultDesc: "provider evidence" } });
    assert.equal((await route.POST(post())).status, 503);
    assert.equal(db.writes.length, 1);
  });
});

test("receipt update and original-order insert require a confirmed database write; a lost race is not 'recorded'", async () => {
  await withStatusDb(async (db) => {
    db.attempts = [pending()];
    db.lostClaimRace = true;
    assert.equal((await route.POST(post())).status, 503);
    db.lostClaimRace = false;
    assert.equal((await route.POST(post())).status, 202);
    assert.equal(db.writes.at(-1)?.filters["is:raw_callback"], null);
    assert.equal(db.attempts[0].raw_callback?.buyer_submitted_receipt, receipt);

    db.attempts = [];
    db.writes = [];
    assert.equal((await route.POST(post())).status, 202);
    assert.equal(db.attempts.length, 1);
    assert.equal(db.attempts[0].order_id, orderId, "No new checkout or order was created to attach an old receipt");
    assert.equal(db.writes.length, 1);
    assert.equal(db.writes[0].table, "payments");
  });
});

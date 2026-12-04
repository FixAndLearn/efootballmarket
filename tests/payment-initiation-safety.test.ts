import assert from "node:assert/strict";
import test from "node:test";
import { PaymentService } from "@/services/paymentService";

const orderId = "44444444-4444-4444-8444-444444444444";
const intentId = "55555555-5555-4555-8555-555555555555";
const rate = require("@/lib/security/rateLimiter") as {
  claimIdempotencyKey: () => Promise<unknown>;
  completeIdempotencyKey: () => Promise<unknown>;
  releaseIdempotencyKey: () => Promise<unknown>;
};
const mpesa = require("@/lib/mpesa/client") as { mpesaClient: {
  normalizePhoneNumber: (raw: string) => string;
  initiateStkPush: (...args: any[]) => Promise<unknown>;
} };
const saved = { claim: rate.claimIdempotencyKey, complete: rate.completeIdempotencyKey,
  release: rate.releaseIdempotencyKey, normalize: mpesa.mpesaClient.normalizePhoneNumber,
  push: mpesa.mpesaClient.initiateStkPush };

function fakeDb() {
  const db = {
    history: [] as any[],
    countOffset: 0,
    historyError: false,
    isSwap: false,
    protocolVersion: 1,
    calls: [] as Array<{ table: string; op: string; payload?: any }>,
    from(table: string) {
      const database = this;
      let op = "select";
      let payload: any;
      let selection = "";
      const query: any = {
        select(columns: string) { selection = columns; return query; },
        eq() { return query; },
        insert(value: any) { op = "insert"; payload = value; return query; },
        update(value: any) { op = "update"; payload = value; return query; },
        single() { return run(); }, maybeSingle() { return run(); },
        then(onFulfilled: (result: any) => unknown, onRejected?: (error: unknown) => unknown) {
          return Promise.resolve(run()).then(onFulfilled, onRejected);
        },
      };
      function run(): any {
        database.calls.push({ table, op, payload });
        if (table === "orders") return { data: selection === "status" ? { status: "payment_pending" } : {
          id: orderId, status: "payment_pending", total_amount: 2000, currency: "KES",
          order_number: "EFM-TEST", order_type: database.isSwap ? "swap" : "purchase",
          swap_buyer_listing_id: database.isSwap ? "66666666-6666-4666-8666-666666666666" : null,
          checkout_protocol_version: database.protocolVersion,
          listing: { title: "Protected squad" },
        }, error: null };
        if (table === "payments" && op === "select") {
          if (database.historyError) return { data: null, count: null, error: { message: "history unavailable" } };
          return { data: database.history, count: database.history.length + database.countOffset,
            error: null };
        }
        if (table === "payments" && (op === "insert" || op === "update")) {
          return { data: { id: intentId }, error: null };
        }
        throw new Error(`Unexpected table or operation: ${table} ${op}`);
      }
      return query;
    },
  };
  return db;
}

type FakeDb = ReturnType<typeof fakeDb>;
async function withPayment(run: (db: FakeDb, providerCalls: string[]) => Promise<void>) {
  const db = fakeDb();
  const providerCalls: string[] = [];
  rate.claimIdempotencyKey = async () => ({ status: "acquired", ownerToken: "test-owner" });
  rate.completeIdempotencyKey = async () => true;
  rate.releaseIdempotencyKey = async () => true;
  mpesa.mpesaClient.normalizePhoneNumber = () => "254712345678";
  mpesa.mpesaClient.initiateStkPush = async (_args: any, onStart: () => void) => {
    providerCalls.push("provider");
    onStart();
    return { ResponseCode: "0", CheckoutRequestID: "CHK-TEST", MerchantRequestID: "MER-TEST",
      CustomerMessage: "Prompt sent" };
  };
  try { await run(db, providerCalls); } finally {
    rate.claimIdempotencyKey = saved.claim;
    rate.completeIdempotencyKey = saved.complete;
    rate.releaseIdempotencyKey = saved.release;
    mpesa.mpesaClient.normalizePhoneNumber = saved.normalize;
    mpesa.mpesaClient.initiateStkPush = saved.push;
  }
}

const pay = (db: FakeDb, freshlyCreated = true) =>
  new PaymentService(db as any).initiateOrderPayment(orderId, "0712345678", undefined, freshlyCreated);

test("STK never starts without a complete payment history; swaps are blocked before any write", async () => {
  await withPayment(async (db, providerCalls) => {
    db.historyError = true;
    await assert.rejects(pay(db), /complete payment history/);
    db.historyError = false;
    db.countOffset = 1;
    await assert.rejects(pay(db), /complete payment history/);
    db.countOffset = 0;
    db.isSwap = true;
    await assert.rejects(pay(db), /Swap top-ups are paused/);
    assert.deepEqual(providerCalls, []);
    assert.equal(db.calls.some((call) => call.table === "payments" && call.op === "insert"), false);
  });
});

test("Manual Till or old failed provider requests must be reconciled before another STK prompt", async () => {
  for (const past of [
    { status: "pending", checkout_request_id: null },
    { status: "failed", checkout_request_id: "CHK-OLD", result_desc: "Provider confirmed payment failure" },
    { status: "failed", checkout_request_id: null, result_desc: "Provider request was not started.",
      raw_callback: { buyer_submitted_receipt: "UJI9EA6SM1" } },
    { status: "failed", checkout_request_id: null, result_desc: "Provider request was not started.",
      raw_callback: { provider_response: "Callback received after the request timed out" } },
    { status: "cancelled", checkout_request_id: null, result_desc: "Provider request was not started." },
  ]) {
    await withPayment(async (db, providerCalls) => {
      db.history = [{ id: intentId, ...past }];
      await assert.rejects(pay(db), /reconcil/i);
      assert.deepEqual(providerCalls, []);
      assert.equal(db.calls.some((call) => call.table === "payments" && call.op === "insert"), false);
    });
  }
});

test("a legacy payment-pending order cannot start STK from an empty or pre-provider-only history", async () => {
  await withPayment(async (db, providerCalls) => {
    db.protocolVersion = 1;
    await assert.rejects(pay(db, false), /legacy order may have shown Manual Till details/);
    db.history = [{ status: "failed", checkout_request_id: null, merchant_request_id: null,
      raw_callback: null, result_desc: "Provider request was not started." }];
    await assert.rejects(pay(db, false), /legacy order may have shown Manual Till details/);
    assert.deepEqual(providerCalls, []);
    assert.equal(db.calls.some((call) => call.table === "payments" && call.op === "insert"), false);
  });
});

test("a resumed atomic v2 order with a clean history may start its first STK prompt", async () => {
  await withPayment(async (db, providerCalls) => {
    db.protocolVersion = 2;
    // Zero attempts: a v2 order never showed Till details without a durable row.
    const fresh = await pay(db, false);
    assert.equal(fresh.checkoutRequestId, "CHK-TEST");
    assert.deepEqual(providerCalls, ["provider"]);
    assert.equal(db.calls.filter((call) => call.table === "payments" && call.op === "insert").length, 1);
  });
  await withPayment(async (db, providerCalls) => {
    db.protocolVersion = 2;
    // Only a proven pre-provider failure: safe to retry even when resumed.
    db.history = [{ status: "failed", checkout_request_id: null, merchant_request_id: null,
      raw_callback: null, result_desc: "Provider request was not started." }];
    const retried = await pay(db, false);
    assert.equal(retried.checkoutRequestId, "CHK-TEST");
    assert.deepEqual(providerCalls, ["provider"]);
  });
});

test("a resumed atomic v2 order with an unresolved attempt is still blocked", async () => {
  await withPayment(async (db, providerCalls) => {
    db.protocolVersion = 2;
    db.history = [{ status: "pending", checkout_request_id: null,
      raw_callback: { verification_state: "manual_till_instructions_issued" } }];
    await assert.rejects(pay(db, false), /reconcil/i);
    assert.deepEqual(providerCalls, []);
    assert.equal(db.calls.some((call) => call.table === "payments" && call.op === "insert"), false);
  });
});

test("an active prompt is never re-presented when an older provider or Manual Till attempt may settle", async () => {
  for (const past of [
    { status: "failed", checkout_request_id: "CHK-OLDER", result_desc: "Customer cancelled" },
    { status: "failed", checkout_request_id: null,
      raw_callback: { verification_state: "manual_till_instructions_issued" } },
  ]) {
    await withPayment(async (db, providerCalls) => {
      db.history = [{ status: "pending", checkout_request_id: "CHK-ACTIVE" }, past];
      await assert.rejects(pay(db), /Another payment attempt may still settle/);
      assert.deepEqual(providerCalls, []);
      assert.equal(db.calls.some((call) => call.table === "payments" && call.op === "insert"), false);
    });
  }
});

test("a pending STK returns the same checkout ID; a demonstrably pre-provider failure can be retried", async () => {
  await withPayment(async (db, providerCalls) => {
    db.history = [{ status: "pending", checkout_request_id: "CHK-OLD" }];
    assert.equal((await pay(db)).checkoutRequestId, "CHK-OLD");
    assert.deepEqual(providerCalls, []);
    db.history = [{ status: "failed", checkout_request_id: null, merchant_request_id: null,
      result_desc: "Provider request was not started.", raw_callback: null }];
    const result = await pay(db);
    assert.equal(result.checkoutRequestId, "CHK-TEST");
    assert.deepEqual(providerCalls, ["provider"]);
    assert.equal(db.calls.filter((call) => call.table === "payments" && call.op === "insert").length, 1);
    assert.equal(db.calls.find((call) => call.table === "payments" && call.op === "insert")?.payload?.status, "pending");
  });
});

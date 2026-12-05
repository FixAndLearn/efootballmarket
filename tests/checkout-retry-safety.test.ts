import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import {
  PaymentRetryableError,
  PaymentReconciliationError,
  tagRetrySafeProviderError,
  isRetrySafePaymentError,
  isReconciliationPaymentError,
} from "@/lib/mpesa/checkoutErrors";

const listingId = "33333333-3333-4333-8333-333333333333";
const orderId = "44444444-4444-4444-8444-444444444444";
const buyerId = "55555555-5555-4555-8555-555555555555";
const sellerId = "66666666-6666-4666-8666-666666666666";
const listing = { id: listingId, seller_id: sellerId, status: "published", price: 2000,
  title: "Protected squad", currency: "KES", deleted_at: null,
  seller: { username: "seller", is_suspended: false } };
const order = { id: orderId, listing_id: listingId, buyer_id: buyerId, seller_id: sellerId,
  order_number: "EFM-TEST", total_amount: 2000, platform_fee: 100,
  seller_net_amount: 1900, currency: "KES", status: "payment_pending", order_type: "purchase",
  checkout_protocol_version: 2 };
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
  completeIdempotencyKey: () => Promise<unknown>;
  releaseIdempotencyKey: () => Promise<unknown>;
};
const settingsModule = require("@/lib/settings/platformSettings") as { getPlatformSettings: () => Promise<unknown> };
const alertsModule = require("@/lib/notifications/adminAlert") as { dispatchAdminWhatsAppAlert: () => Promise<unknown> };
const paymentModule = require("@/services/paymentService") as {
  PaymentService: { prototype: { initiateOrderPayment: (...args: any[]) => Promise<unknown> } };
};
const checkout: typeof import("@/app/api/payments/direct-checkout/route") = require("@/app/api/payments/direct-checkout/route");
const saved = { client: adminModule.createAdminClient, key: adminModule.hasServiceRoleKey,
  server: serverModule.createServerSupabaseClient, check: rateModule.checkRateLimit,
  claim: rateModule.claimIdempotencyKey, complete: rateModule.completeIdempotencyKey,
  release: rateModule.releaseIdempotencyKey, settings: settingsModule.getPlatformSettings,
  alert: alertsModule.dispatchAdminWhatsAppAlert,
  initiate: paymentModule.PaymentService.prototype.initiateOrderPayment };

function fakeDb() {
  const db = {
    rpcs: [] as string[],
    rpc(name: string) {
      this.rpcs.push(name);
      if (name === "create_protected_purchase_order_v2") return Promise.resolve({ data: orderId, error: null });
      if (name === "reserve_protected_purchase_checkout_v2") return Promise.resolve({ data: true, error: null });
      throw new Error(`Unexpected RPC ${name}`);
    },
    from(table: string) {
      let op = "select";
      const filters: Record<string, any> = {};
      const query: any = {
        select() { return query; },
        insert() { op = "insert"; return query; },
        eq(key: string, value: any) { filters[key] = value; return query; },
        is() { return query; },
        order() { return query; }, limit() { return query; },
        single() { return run(); }, maybeSingle() { return run(); },
        then(onFulfilled: (reply: any) => unknown, onRejected?: (error: unknown) => unknown) {
          return Promise.resolve(run()).then(onFulfilled, onRejected);
        },
      };
      function run() {
        if (table === "listings") return { data: listing, error: null };
        if (table === "profiles") return { data: { id: buyerId }, error: null };
        if (table === "orders") {
          // New-order readback is filtered by id; the reuse query by price.
          const exists = filters.total_amount === undefined;
          return { data: exists ? order : null, error: null };
        }
        if (table === "escrow_accounts") return { data: escrow, error: null };
        if (table === "payments") return { data: [], count: 0, error: null };
        throw new Error(`Unexpected DB table: ${table}`);
      }
      return query;
    },
  };
  return db;
}

const stkRequest = () => new NextRequest("https://www.efootballmarket.co.ke/api/payments/direct-checkout", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ listingId, phoneNumber: "0712345678", paymentMode: "stk" }),
});

async function withCheckout(run: (db: ReturnType<typeof fakeDb>) => Promise<void>) {
  const db = fakeDb();
  adminModule.createAdminClient = () => db;
  adminModule.hasServiceRoleKey = () => true;
  serverModule.createServerSupabaseClient = async () => ({ auth: { getUser: async () => ({ data: { user: { id: buyerId } }, error: null }) } });
  rateModule.checkRateLimit = async () => ({ success: true });
  rateModule.claimIdempotencyKey = async () => ({ status: "acquired", ownerToken: "test-owner" });
  rateModule.completeIdempotencyKey = async () => true;
  rateModule.releaseIdempotencyKey = async () => true;
  settingsModule.getPlatformSettings = async () => ({ source: "database", platformFeePercent: 5,
    escrowInspectionHours: 24, minWithdrawalAmount: 200 });
  alertsModule.dispatchAdminWhatsAppAlert = async () => ({});
  try { await run(db); } finally {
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

test("error taxonomy distinguishes retry-safe from reconciliation failures", () => {
  const retryable = new PaymentRetryableError("try again", "X");
  assert.equal(retryable.retrySafe, true);
  assert.equal(isRetrySafePaymentError(retryable), true);
  assert.equal(isReconciliationPaymentError(retryable), false);

  const reconciliation = new PaymentReconciliationError("reconcile", "Y");
  assert.equal(reconciliation.retrySafe, false);
  assert.equal(isRetrySafePaymentError(reconciliation), false);
  assert.equal(isReconciliationPaymentError(reconciliation), true);

  const providerError = new Error("M-Pesa credentials are not configured");
  assert.equal(isRetrySafePaymentError(providerError), false);
  tagRetrySafeProviderError(providerError);
  assert.equal(isRetrySafePaymentError(providerError), true);
  assert.equal(isReconciliationPaymentError(providerError), false);

  assert.equal(isRetrySafePaymentError(null), false);
  assert.equal(isRetrySafePaymentError(new Error("unknown")), false);
});

test("a definitive no-payment failure is returned as retry-safe so the form can re-enable", async () => {
  await withCheckout(async () => {
    paymentModule.PaymentService.prototype.initiateOrderPayment = async () => {
      throw new PaymentRetryableError("Could not create a secure payment record. No payment was started; please try again.", "INTENT_NOT_SAVED");
    };
    const response = await checkout.POST(stkRequest());
    assert.equal(response.status, 503);
    const data = await response.json();
    assert.equal(data.retrySafe, true);
    assert.equal(data.code, "INTENT_NOT_SAVED");
    assert.equal(data.orderId, orderId);
  });
});

test("a reconciliation failure keeps the lock and points at the Order Room", async () => {
  await withCheckout(async () => {
    paymentModule.PaymentService.prototype.initiateOrderPayment = async () => {
      throw new PaymentReconciliationError("An earlier payment might still settle. Reconcile it with the Escrow Desk before starting another prompt.", "PRIOR_MAY_SETTLE");
    };
    const response = await checkout.POST(stkRequest());
    assert.equal(response.status, 409);
    const data = await response.json();
    assert.equal(data.retrySafe, false);
    assert.equal(data.code, "PRIOR_MAY_SETTLE");
    assert.equal(data.orderId, orderId);
  });
});

test("a tagged pre-provider fault is retry-safe without exposing provider detail", async () => {
  await withCheckout(async () => {
    paymentModule.PaymentService.prototype.initiateOrderPayment = async () => {
      const providerError = new Error("https://provider.example/auth?secret=BEARER_TOKEN not configured");
      tagRetrySafeProviderError(providerError);
      throw providerError;
    };
    const response = await checkout.POST(stkRequest());
    assert.equal(response.status, 503);
    const data = await response.json();
    assert.equal(data.retrySafe, true);
    assert.equal(data.code, "PROVIDER_NOT_STARTED");
    assert.equal(String(data.error).includes("BEARER_TOKEN"), false,
      "A retry-safe response must not leak credential-bearing provider detail");
  });
});

test("an unknown throw stays ambiguous and keeps the lock", async () => {
  await withCheckout(async () => {
    paymentModule.PaymentService.prototype.initiateOrderPayment = async () => {
      throw new Error("unexpected socket hang up");
    };
    const response = await checkout.POST(stkRequest());
    assert.equal(response.status, 503);
    const data = await response.json();
    assert.equal(data.retrySafe, false);
    assert.equal(data.code, "CHECKOUT_AMBIGUOUS");
    assert.equal(data.orderId, orderId);
  });
});

// The Order Room retry path (stkpush route) must classify failures with the same
// taxonomy so a retry-safe fault re-enables the prompt instead of the old blanket
// "do not pay twice" 502 that hid every cause.
const stkpush: typeof import("@/app/api/payments/mpesa/stkpush/route") = require("@/app/api/payments/mpesa/stkpush/route");
const stkPushRequest = () => new NextRequest("https://www.efootballmarket.co.ke/api/payments/mpesa/stkpush", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ orderId, phoneNumber: "0712345678" }),
});

test("stkpush returns a retry-safe flag for a definitive no-payment failure", async () => {
  await withCheckout(async () => {
    paymentModule.PaymentService.prototype.initiateOrderPayment = async () => {
      throw new PaymentRetryableError("Could not create a secure payment record. No payment was started; please try again.", "INTENT_NOT_SAVED");
    };
    const response = await stkpush.POST(stkPushRequest());
    assert.equal(response.status, 503);
    const data = await response.json();
    assert.equal(data.retrySafe, true);
    assert.equal(data.code, "INTENT_NOT_SAVED");
  });
});

test("stkpush keeps reconciliation failures locked with a 409", async () => {
  await withCheckout(async () => {
    paymentModule.PaymentService.prototype.initiateOrderPayment = async () => {
      throw new PaymentReconciliationError("An earlier payment might still settle. Reconcile it with the Escrow Desk before starting another prompt.", "PRIOR_MAY_SETTLE");
    };
    const response = await stkpush.POST(stkPushRequest());
    assert.equal(response.status, 409);
    const data = await response.json();
    assert.equal(data.retrySafe, false);
    assert.equal(data.code, "PRIOR_MAY_SETTLE");
  });
});

test("stkpush tags a pre-provider fault retry-safe without leaking provider detail", async () => {
  await withCheckout(async () => {
    paymentModule.PaymentService.prototype.initiateOrderPayment = async () => {
      const providerError = new Error("https://provider.example/auth?secret=BEARER_TOKEN not configured");
      tagRetrySafeProviderError(providerError);
      throw providerError;
    };
    const response = await stkpush.POST(stkPushRequest());
    assert.equal(response.status, 503);
    const data = await response.json();
    assert.equal(data.retrySafe, true);
    assert.equal(data.code, "PROVIDER_NOT_STARTED");
    assert.equal(String(data.error).includes("BEARER_TOKEN"), false);
  });
});

test("stkpush keeps an unknown throw ambiguous and never marks it retry-safe", async () => {
  await withCheckout(async () => {
    paymentModule.PaymentService.prototype.initiateOrderPayment = async () => {
      throw new Error("unexpected socket hang up");
    };
    const response = await stkpush.POST(stkPushRequest());
    assert.equal(response.status, 502);
    const data = await response.json();
    assert.equal(data.retrySafe, false);
    assert.equal(data.code, "STK_INITIATION_FAILED");
  });
});

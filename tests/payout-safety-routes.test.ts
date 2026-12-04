import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

const withdrawalId = "00000000-0000-4000-8000-000000003001";
const sellerId = "00000000-0000-4000-8000-000000000901";
const adminId = "00000000-0000-4000-8000-000000000902";
const secret = "test-b2c-reconciliation-secret";

const adminApi = require("@/lib/security/adminApi") as {
  requireAdminContext: () => Promise<unknown>;
  isMpesaB2CConfigured: () => boolean;
};
const server = require("@/lib/supabase/server") as {
  createServerSupabaseClient: () => Promise<unknown>;
};
const adminModule = require("@/lib/supabase/admin") as {
  createAdminClient: () => unknown; hasServiceRoleKey: () => boolean;
};
const limiter = require("@/lib/security/rateLimiter") as {
  checkRateLimit: () => Promise<unknown>;
  claimIdempotencyKey: () => Promise<unknown>;
  completeIdempotencyKey: () => Promise<unknown>;
  releaseIdempotencyKey: () => Promise<unknown>;
  hashSharedIdempotencyKey: (key: string) => string;
};
const settings = require("@/lib/settings/platformSettings") as {
  getPlatformSettings: () => Promise<unknown>;
};
const adminAlert = require("@/lib/notifications/adminAlert") as {
  dispatchAdminWhatsAppAlert: () => Promise<unknown>;
};
const mpesa = require("@/lib/mpesa/client") as {
  mpesaClient: { normalizePhoneNumber: (p: string) => string };
};
const originals = {
  context: adminApi.requireAdminContext,
  b2c: adminApi.isMpesaB2CConfigured,
  server: server.createServerSupabaseClient,
  admin: adminModule.createAdminClient,
  key: adminModule.hasServiceRoleKey,
  rate: limiter.checkRateLimit,
  claim: limiter.claimIdempotencyKey,
  complete: limiter.completeIdempotencyKey,
  release: limiter.releaseIdempotencyKey,
  hash: limiter.hashSharedIdempotencyKey,
  settings: settings.getPlatformSettings,
  alert: adminAlert.dispatchAdminWhatsAppAlert,
  normalize: mpesa.mpesaClient.normalizePhoneNumber,
  secret: process.env.MPESA_WEBHOOK_SECRET,
};
const staffRoute: typeof import("@/app/api/admin/withdrawals/route") =
  require("@/app/api/admin/withdrawals/route");
const sellerRoute: typeof import("@/app/api/withdrawals/route") =
  require("@/app/api/withdrawals/route");
const callback: typeof import("@/app/api/withdrawals/callback/route") =
  require("@/app/api/withdrawals/callback/route");
const queueTimeout: typeof import("@/app/api/withdrawals/queue-timeout/route") =
  require("@/app/api/withdrawals/queue-timeout/route");

const staffRequest = (body: Record<string, unknown>) => new NextRequest(
  "https://www.efootballmarket.co.ke/api/admin/withdrawals", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ withdrawalId, ...body }),
  }
);
const sellerRequest = () => new NextRequest(
  "https://www.efootballmarket.co.ke/api/withdrawals", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amount: 1000, phoneNumber: "0712345678" }),
  }
);
const callbackRequest = (result: Record<string, unknown>, pathname = "/api/withdrawals/callback") =>
  new NextRequest(`https://www.efootballmarket.co.ke${pathname}?withdrawalId=${withdrawalId}&secret=${secret}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ Result: result }),
  });
const result = (code: number | null, receipt: string | null = null, conversationId = "CONV-1") => ({
  ResultCode: code,
  ResultDesc: code === 0 ? "Accepted" : "Queue error or rejection",
  ConversationID: conversationId,
  OriginatorConversationID: "ORIGIN-1",
  ResultParameters: { ResultParameter: receipt ? [{ Key: "TransactionReceipt", Value: receipt }] : [] },
});

/** Mock DB for the reopened staff review + seller request flows. */
class FakeWithdrawalDb {
  withdrawal = {
    id: withdrawalId, seller_id: sellerId, status: "pending", amount: 1000,
    phone_number: "254712345678", b2c_transaction_id: null as string | null,
  };
  rpcCalls: Array<{ name: string; args: any }> = [];
  notifications: Record<string, any>[] = [];
  audits: Record<string, any>[] = [];
  from(table: string) {
    const db = this;
    const q = {
      select() { return q; }, eq() { return q; },
      async maybeSingle() {
        assert.equal(table, "seller_withdrawals");
        return { data: { ...db.withdrawal }, error: null };
      },
      async insert(payload: Record<string, unknown>) {
        if (table === "notifications") { db.notifications.push(payload); return { error: null }; }
        if (table === "audit_logs") { db.audits.push(payload); return { error: null }; }
        throw new Error(`Unexpected write to ${table}`);
      },
    };
    return q;
  }
  async rpc(name: string, args: any) {
    this.rpcCalls.push({ name, args });
    if (name === "request_seller_withdrawal") {
      return { data: { id: withdrawalId, seller_id: sellerId, amount: args.p_amount,
        phone_number: args.p_phone_number, status: "pending", idempotent: false }, error: null };
    }
    if (name === "complete_seller_withdrawal_manual") {
      if (this.withdrawal.status !== "pending") {
        return { data: null, error: { message: "Only a pending request may be marked paid manually." } };
      }
      this.withdrawal.status = "completed";
      this.withdrawal.b2c_transaction_id = args.p_reference;
      return { data: { id: withdrawalId, seller_id: sellerId, amount: 1000,
        phone_number: "254712345678", status: "completed", changed: true, reference: args.p_reference }, error: null };
    }
    if (name === "review_seller_withdrawal") {
      if (args.p_status === "rejected") {
        if (this.withdrawal.status !== "pending") {
          return { data: null, error: { message: "Invalid withdrawal status transition." } };
        }
        this.withdrawal.status = "rejected";
        return { data: { id: withdrawalId, seller_id: sellerId, amount: 1000,
          phone_number: "254712345678", status: "rejected", changed: true, balance_restored: true }, error: null };
      }
      if (args.p_status === "processing") {
        this.withdrawal.status = "processing";
        return { data: { id: withdrawalId, seller_id: sellerId, amount: 1000,
          phone_number: "254712345678", status: "processing", changed: true }, error: null };
      }
    }
    throw new Error(`Unexpected RPC ${name}`);
  }
}

function mockStaff(db: FakeWithdrawalDb, b2cConfigured = false) {
  adminApi.requireAdminContext = async () => ({ user: { id: adminId, email: "staff@example.invalid" }, admin: db });
  adminApi.isMpesaB2CConfigured = () => b2cConfigured;
}
function mockSeller(db: FakeWithdrawalDb) {
  server.createServerSupabaseClient = async () => ({ auth: { getUser: async () => ({
    data: { user: { id: sellerId, email: "seller@example.invalid", user_metadata: {} } }, error: null,
  }) } });
  adminModule.createAdminClient = () => db;
  adminModule.hasServiceRoleKey = () => true;
  limiter.checkRateLimit = async () => ({ success: true });
  limiter.claimIdempotencyKey = async () => ({ status: "claimed", ownerToken: "token-1" });
  limiter.completeIdempotencyKey = async () => undefined;
  limiter.releaseIdempotencyKey = async () => undefined;
  limiter.hashSharedIdempotencyKey = (key: string) => `hash:${key}`;
  settings.getPlatformSettings = async () => ({ minWithdrawalAmount: 200, source: "database" });
  adminAlert.dispatchAdminWhatsAppAlert = async () => undefined;
  mpesa.mpesaClient.normalizePhoneNumber = () => "254712345678";
}
function mockPayoutDb(db: FakePayoutDb) {
  process.env.MPESA_WEBHOOK_SECRET = secret;
  adminModule.createAdminClient = () => db;
  adminModule.hasServiceRoleKey = () => true;
  limiter.checkRateLimit = async () => ({ success: true });
}
function restore() {
  adminApi.requireAdminContext = originals.context;
  adminApi.isMpesaB2CConfigured = originals.b2c;
  server.createServerSupabaseClient = originals.server;
  adminModule.createAdminClient = originals.admin;
  adminModule.hasServiceRoleKey = originals.key;
  limiter.checkRateLimit = originals.rate;
  limiter.claimIdempotencyKey = originals.claim;
  limiter.completeIdempotencyKey = originals.complete;
  limiter.releaseIdempotencyKey = originals.release;
  limiter.hashSharedIdempotencyKey = originals.hash;
  settings.getPlatformSettings = originals.settings;
  adminAlert.dispatchAdminWhatsAppAlert = originals.alert;
  mpesa.mpesaClient.normalizePhoneNumber = originals.normalize;
  if (originals.secret === undefined) delete process.env.MPESA_WEBHOOK_SECRET;
  else process.env.MPESA_WEBHOOK_SECRET = originals.secret;
}

test("seller withdrawal request reserves balance only through the atomic RPC", async () => {
  const db = new FakeWithdrawalDb();
  mockSeller(db);
  try {
    const response = await sellerRoute.POST(sellerRequest());
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.success, true);
    assert.deepEqual(db.rpcCalls.map((c) => c.name), ["request_seller_withdrawal"],
      "No direct balance write or fallback insert is permitted");
    assert.equal(db.rpcCalls[0].args.p_seller_id, sellerId);
    assert.equal(db.rpcCalls[0].args.p_amount, 1000);
    assert.equal(db.rpcCalls[0].args.p_phone_number, "254712345678");
    assert.equal(db.notifications.length, 1, "Seller is told the request is queued, not yet transferred");
    assert.match(db.notifications[0].message, /has not sent an M-Pesa transfer/);
  } finally { restore(); }
});

test("staff reject a pending request and record a manual payout with a real reference", async () => {
  const db = new FakeWithdrawalDb();
  mockStaff(db);
  try {
    const rejected = await staffRoute.PATCH(staffRequest({ status: "rejected", failureReason: "buyer changed mind" }));
    assert.equal(rejected.status, 200);
    assert.deepEqual(db.rpcCalls.map((c) => c.name), ["review_seller_withdrawal"]);
    assert.equal(db.rpcCalls[0].args.p_status, "rejected");
    assert.match((await rejected.json()).message, /restored atomically/);

    db.withdrawal.status = "pending";
    db.rpcCalls.length = 0;
    const noRef = await staffRoute.PATCH(staffRequest({ status: "completed" }));
    assert.equal(noRef.status, 400, "Manual completion requires a reference");
    assert.equal(db.rpcCalls.length, 0, "No RPC runs without a valid reference");

    const paid = await staffRoute.PATCH(staffRequest({ status: "completed", manualReference: "tke7st0001" }));
    assert.equal(paid.status, 200);
    assert.deepEqual(db.rpcCalls.map((c) => c.name), ["complete_seller_withdrawal_manual"]);
    assert.equal(db.rpcCalls[0].args.p_reference, "TKE7ST0001");
    assert.equal(db.withdrawal.b2c_transaction_id, "TKE7ST0001");
  } finally { restore(); }
});

test("B2C dispatch is gated on configuration and in-flight reserves stay protected", async () => {
  const db = new FakeWithdrawalDb();
  mockStaff(db, false);
  try {
    const dispatch = await staffRoute.PATCH(staffRequest({ status: "processing" }));
    assert.equal(dispatch.status, 409);
    assert.match((await dispatch.json()).error, /not configured/);
    assert.equal(db.rpcCalls.length, 0, "No dispatch RPC or provider call without B2C config");

    const backToPending = await staffRoute.PATCH(staffRequest({ status: "pending" }));
    assert.equal(backToPending.status, 400, "A withdrawal cannot be returned to pending");

    db.withdrawal.status = "processing";
    const rejectInFlight = await staffRoute.PATCH(staffRequest({ status: "rejected" }));
    assert.equal(rejectInFlight.status, 409);
    assert.match((await rejectInFlight.json()).error, /never-dispatched pending/);
    const manualInFlight = await staffRoute.PATCH(staffRequest({ status: "completed", manualReference: "TKE7ST0001" }));
    assert.equal(manualInFlight.status, 409, "An in-flight B2C payout settles via callback, not manual completion");
    assert.equal(db.rpcCalls.length, 0, "No money RPC touches an in-flight reserve from these shortcuts");
  } finally { restore(); }
});

class FakePayoutDb {
  payout = {
    id: withdrawalId, seller_id: sellerId, status: "processing",
    b2c_conversation_id: "CONV-1", b2c_originator_conversation_id: "ORIGIN-1",
    b2c_transaction_id: null as string | null,
  };
  audit: Record<string, any>[] = [];
  notifications: Record<string, any>[] = [];
  rpcCalls: string[] = [];
  failAudit = false;
  from(table: string) {
    const db = this;
    const q = {
      select(_columns: string) { return q; },
      eq(_column: string, _value: string) { return q; },
      async maybeSingle() {
        assert.equal(table, "seller_withdrawals");
        return { data: db.payout, error: null };
      },
      async insert(payload: Record<string, unknown>) {
        if (table === "audit_logs") {
          if (db.failAudit) return { error: { code: "UNAVAILABLE" } };
          db.audit.push(payload);
          return { error: null };
        }
        if (table === "notifications") {
          db.notifications.push(payload);
          return { error: null };
        }
        throw new Error(`Unexpected payout write to ${table}`);
      },
    };
    return q;
  }
  async rpc(name: string, args?: Record<string, unknown>) {
    this.rpcCalls.push(name);
    if (name === "find_withdrawal_by_b2c_ids") {
      return { data: [{ id: withdrawalId, status: this.payout.status }], error: null };
    }
    if (name === "finalize_b2c_payout") {
      assert.equal(args?.p_outcome, "success", "No failure outcome can restore reserved funds");
      assert.equal(args.p_b2c_transaction_id, "TKE7ST0001");
      this.payout.status = "completed";
      this.payout.b2c_transaction_id = String(args.p_b2c_transaction_id);
      return { data: { id: withdrawalId, seller_id: sellerId, amount: 1000,
        status: "completed", changed: true }, error: null };
    }
    throw new Error(`Unexpected payout RPC ${name}`);
  }
}

test("B2C callbacks log ambiguous outcomes and queue timeouts without restoring or retrying funds", async () => {
  const db = new FakePayoutDb();
  mockPayoutDb(db);
  try {
    const failed = await callback.POST(callbackRequest(result(1)));
    assert.equal(failed.status, 200);
    assert.equal(db.audit[0].changes.reason, "unverified_provider_failure");
    assert.equal(db.audit[0].changes.wallet_restored, false);
    assert.deepEqual(db.rpcCalls, []);
    assert.deepEqual(db.notifications, [], "No false seller notice of a restored balance");

    const missingReceipt = await callback.POST(callbackRequest(result(0)));
    assert.equal(missingReceipt.status, 200);
    assert.equal(db.audit[1].changes.reason, "success_without_valid_transaction_id");
    assert.deepEqual(db.rpcCalls, []);

    const nullResult = await callback.POST(callbackRequest(result(null)));
    assert.equal(nullResult.status, 200);
    assert.equal(db.audit[2].changes.result_code, null,
      "A missing ResultCode must not coerce to success via Number(null) === 0");
    assert.deepEqual(db.rpcCalls, []);

    const timedOut = await queueTimeout.POST(callbackRequest(result(1), "/api/withdrawals/queue-timeout"));
    assert.equal(timedOut.status, 200);
    assert.equal(db.audit[3].changes.reason, "queue_timeout_not_proof_of_failure");
    assert.deepEqual(db.rpcCalls, [], "A queue timeout must never finalize_b2c_payout('failed')");

    db.failAudit = true;
    assert.equal((await callback.POST(callbackRequest(result(1)))).status, 503);
    assert.equal((await queueTimeout.POST(callbackRequest(result(1), "/api/withdrawals/queue-timeout"))).status, 503);
    assert.deepEqual(db.rpcCalls, []);
    db.failAudit = false;

    const mismatch = await callback.POST(callbackRequest(result(0, "TKE7ST0001", "OTHER-CONV")));
    assert.equal(mismatch.status, 503);
    assert.equal(db.audit.at(-1)?.changes.reason, "missing_or_conflicting_provider_ids");
    assert.deepEqual(db.rpcCalls, []);

    db.payout.status = "pending";
    const legacy = await callback.POST(callbackRequest(result(0, "TKE7ST0001")));
    assert.equal(legacy.status, 503, "A late success on a legacy pending row needs human review");
    assert.equal(db.audit.at(-1)?.changes.reason, "success_on_nonprocessing_or_conflicting_payout");
    assert.deepEqual(db.rpcCalls, []);
  } finally { restore(); }
});

test("only a correlated provider success with a transaction ID completes an in-flight payout once", async () => {
  const db = new FakePayoutDb();
  mockPayoutDb(db);
  try {
    const success = await callback.POST(callbackRequest(result(0, "TKE7ST0001")));
    assert.equal(success.status, 200);
    assert.deepEqual(db.rpcCalls, ["finalize_b2c_payout"]);
    assert.equal(db.notifications.length, 1);
    assert.match(db.notifications[0].message, /Check your M-Pesa SMS or statement/);
    const replay = await callback.POST(callbackRequest(result(0, "TKE7ST0001")));
    assert.equal(replay.status, 200);
    assert.deepEqual(db.rpcCalls, ["finalize_b2c_payout"], "Idempotent replays cannot settle twice");
    assert.equal(db.notifications.length, 1);
  } finally { restore(); }
});

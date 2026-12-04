import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

const withdrawalId = "00000000-0000-4000-8000-000000003001";
const sellerId = "00000000-0000-4000-8000-000000000901";
const adminId = "00000000-0000-4000-8000-000000000902";
const secret = "test-b2c-reconciliation-secret";

const adminApi = require("@/lib/security/adminApi") as {
  requireAdminContext: () => Promise<unknown>;
};
const server = require("@/lib/supabase/server") as {
  createServerSupabaseClient: () => Promise<unknown>;
};
const adminModule = require("@/lib/supabase/admin") as {
  createAdminClient: () => unknown; hasServiceRoleKey: () => boolean;
};
const limiter = require("@/lib/security/rateLimiter") as {
  checkRateLimit: () => Promise<unknown>;
};
const originals = {
  context: adminApi.requireAdminContext,
  server: server.createServerSupabaseClient,
  admin: adminModule.createAdminClient,
  key: adminModule.hasServiceRoleKey,
  rate: limiter.checkRateLimit,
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

const staffRequest = (status: "processing" | "completed" | "rejected") => new NextRequest(
  "https://www.efootballmarket.co.ke/api/admin/withdrawals", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ withdrawalId, status, manualReference: "TKE7ST0001" }),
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

function mockPayoutDb(db: FakePayoutDb) {
  process.env.MPESA_WEBHOOK_SECRET = secret;
  adminModule.createAdminClient = () => db;
  adminModule.hasServiceRoleKey = () => true;
  limiter.checkRateLimit = async () => ({ success: true });
}
function restore() {
  adminApi.requireAdminContext = originals.context;
  server.createServerSupabaseClient = originals.server;
  adminModule.createAdminClient = originals.admin;
  adminModule.hasServiceRoleKey = originals.key;
  limiter.checkRateLimit = originals.rate;
  if (originals.secret === undefined) delete process.env.MPESA_WEBHOOK_SECRET;
  else process.env.MPESA_WEBHOOK_SECRET = originals.secret;
}

test("staff cannot dispatch B2C, restore a reserve, or mark a manual payout completed", async () => {
  const calls: string[] = [];
  adminApi.requireAdminContext = async () => ({ user: { id: adminId }, admin: {
    from() { calls.push("read"); throw new Error("No withdrawal read should run"); },
    rpc() { calls.push("write"); throw new Error("No money RPC should run"); },
  } });
  server.createServerSupabaseClient = async () => ({ auth: { getUser: async () => ({
    data: { user: { id: sellerId } }, error: null,
  }) } });
  try {
    for (const action of ["processing", "completed", "rejected"] as const) {
      const response = await staffRoute.PATCH(staffRequest(action));
      assert.equal(response.status, 409);
      assert.match((await response.json()).error, /Do not resend B2C, pay manually, or restore/);
    }
    const newRequest = await sellerRoute.POST();
    assert.equal(newRequest.status, 409);
    assert.match((await newRequest.json()).error, /Your available balance was not reserved or transferred/);
    assert.deepEqual(calls, [], "No provider call, wallet reservation, or refund RPC was issued");
  } finally { restore(); }
});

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

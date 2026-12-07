import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

const buyer = "11111111-1111-4111-8111-111111111111";
const adminId = "22222222-2222-4222-8222-222222222222";
const orderId = "33333333-3333-4333-8333-333333333333";
const claimId = "44444444-4444-4444-8444-444444444444";
const description = "Account access was lost after the seller recovered the account.";
const notes = "Evidence reviewed independently with the buyer and seller.";

const server = require("@/lib/supabase/server") as { createServerSupabaseClient: () => Promise<unknown> };
const adminModule = require("@/lib/supabase/admin") as { createAdminClient: () => unknown; hasServiceRoleKey: () => boolean };
const rateModule = require("@/lib/security/rateLimiter") as { checkRateLimit: () => Promise<unknown> };
const emailModule = require("@/lib/notifications/emailAlert") as { sendAdminAlertEmail: () => Promise<unknown> };
const adminApi = require("@/lib/security/adminApi") as { requireAdminContext: () => Promise<unknown> };
const originals = {
  server: server.createServerSupabaseClient, admin: adminModule.createAdminClient,
  hasKey: adminModule.hasServiceRoleKey, rate: rateModule.checkRateLimit,
  email: emailModule.sendAdminAlertEmail, context: adminApi.requireAdminContext,
};
const buyerRoute: typeof import("@/app/api/orders/[id]/recall-claim/route") =
  require("@/app/api/orders/[id]/recall-claim/route");
const staffRoute: typeof import("@/app/api/admin/recall-claims/route") =
  require("@/app/api/admin/recall-claims/route");

function post() {
  return new NextRequest(`https://www.efootballmarket.co.ke/api/orders/${orderId}/recall-claim`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ description, evidenceUrls: [] }),
  });
}
function patch(outcome: "upheld" | "rejected" = "upheld") {
  return new NextRequest("https://www.efootballmarket.co.ke/api/admin/recall-claims", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ claimId, outcome, notes }),
  });
}

test("buyer filing uses only the row-locked reserve-only RPC; completed/zero-held orders fail closed", async () => {
  const called: string[] = [];
  let orderStatus = "completed";
  let rpcError: { message: string; code: string } | null = null;
  server.createServerSupabaseClient = async () => ({ auth: { getUser: async () => ({
    data: { user: { id: buyer } }, error: null,
  }) } });
  adminModule.hasServiceRoleKey = () => true;
  rateModule.checkRateLimit = async () => ({ success: true });
  emailModule.sendAdminAlertEmail = async () => ({ success: true });
  adminModule.createAdminClient = () => ({
    from(table: string) {
      assert.equal(table, "orders");
      const query = {
        select() { return query; }, eq() { return query; },
        async maybeSingle() { return { data: { id: orderId, order_number: "TEST-CLAIM", buyer_id: buyer, status: orderStatus }, error: null }; },
      };
      return query;
    },
    async rpc(name: string, args: Record<string, unknown>) {
      called.push(name);
      assert.deepEqual(args, {
        p_order_id: orderId, p_claimant_id: buyer, p_description: description,
        p_evidence_urls: [], p_konami_notice_reference: null,
      });
      return { data: rpcError ? null : claimId, error: rpcError };
    },
  });
  try {
    const opts = { params: Promise.resolve({ id: orderId }) };
    const completed = await buyerRoute.POST(post(), opts);
    assert.equal(completed.status, 409);
    assert.deepEqual(called, [], "A completed order never reaches the money RPC");

    orderStatus = "recall_window";
    rpcError = { message: "No active recovery window with a positive held reserve. Contact support.", code: "P0001" };
    const noReserve = await buyerRoute.POST(post(), opts);
    assert.equal(noReserve.status, 409);
    assert.match((await noReserve.json()).error, /Contact support for a manual review/);
    assert.deepEqual(called, ["open_reserved_account_recall_claim"]);

    rpcError = null;
    const accepted = await buyerRoute.POST(post(), opts);
    assert.equal(accepted.status, 200);
    assert.equal((await accepted.json()).claimId, claimId);
    assert.deepEqual(called, ["open_reserved_account_recall_claim", "open_reserved_account_recall_claim"]);
  } finally {
    server.createServerSupabaseClient = originals.server;
    adminModule.createAdminClient = originals.admin;
    adminModule.hasServiceRoleKey = originals.hasKey;
    rateModule.checkRateLimit = originals.rate;
    emailModule.sendAdminAlertEmail = originals.email;
  }
});

test("admin decision calls only the reserve-only resolution RPC and never reports an uncertain success", async () => {
  const called: string[] = [];
  let rpcError: { message: string; code: string } | null = { message: "No matching held reserve for this claim", code: "P0001" };
  adminApi.requireAdminContext = async () => ({ user: { id: adminId }, isSuperAdmin: false, admin: {
    async rpc(name: string, args: Record<string, unknown>) {
      called.push(name);
      assert.deepEqual(args, { p_claim_id: claimId, p_admin_id: adminId, p_outcome: "upheld", p_notes: notes });
      return { error: rpcError };
    },
  } });
  try {
    const rejected = await staffRoute.PATCH(patch("rejected"));
    assert.equal(rejected.status, 403);
    assert.match((await rejected.json()).error, /super admin/);
    assert.deepEqual(called, [], "Claim rejection must not invoke the seller-crediting RPC without super-admin sign-off");

    const noReserve = await staffRoute.PATCH(patch());
    assert.equal(noReserve.status, 503);
    assert.match((await noReserve.json()).error, /Funds remain unchanged/);
    rpcError = null;
    const accepted = await staffRoute.PATCH(patch());
    assert.equal(accepted.status, 200);
    assert.match((await accepted.json()).message, /manual buyer refund separately/);
    assert.deepEqual(called, ["resolve_reserved_account_recall_claim", "resolve_reserved_account_recall_claim"]);
  } finally {
    adminApi.requireAdminContext = originals.context;
  }
});

test("super admin claim rejection reaches the atomic resolution RPC", async () => {
  const called: string[] = [];
  let rpcError: { message: string; code: string } | null = { message: "No matching held reserve for this claim", code: "P0001" };
  adminApi.requireAdminContext = async () => ({ user: { id: adminId }, isSuperAdmin: true, admin: {
    async rpc(name: string, args: Record<string, unknown>) {
      called.push(name);
      assert.deepEqual(args, { p_claim_id: claimId, p_admin_id: adminId, p_outcome: "rejected", p_notes: notes });
      return { error: rpcError };
    },
  } });
  try {
    const refused = await staffRoute.PATCH(patch("rejected"));
    assert.equal(refused.status, 503);
    rpcError = null;
    const accepted = await staffRoute.PATCH(patch("rejected"));
    assert.equal(accepted.status, 200);
    assert.match((await accepted.json()).message, /held reserve was released/);
    assert.deepEqual(called, ["resolve_reserved_account_recall_claim", "resolve_reserved_account_recall_claim"]);
  } finally {
    adminApi.requireAdminContext = originals.context;
  }
});

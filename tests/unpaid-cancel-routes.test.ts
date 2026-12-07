import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

const buyer = "11111111-1111-4111-8111-111111111111";
const staff = "22222222-2222-4222-8222-222222222222";
const orderId = "33333333-3333-4333-8333-333333333333";
const dbErr = { message: "synthetic database failure", code: "DB_DOWN" };
const adminModule = require("@/lib/supabase/admin") as {
  createAdminClient: () => unknown; hasServiceRoleKey: () => boolean;
};
const serverModule = require("@/lib/supabase/server") as { createServerSupabaseClient: () => Promise<unknown> };
const adminApi = require("@/lib/security/adminApi") as {
  requireAdminContext: () => Promise<unknown>;
};
const buyerRoute: typeof import("@/app/api/orders/[id]/route") = require("@/app/api/orders/[id]/route");
const staffRoute: typeof import("@/app/api/admin/orders/route") = require("@/app/api/admin/orders/route");
const saved = {
  client: adminModule.createAdminClient, key: adminModule.hasServiceRoleKey,
  server: serverModule.createServerSupabaseClient, context: adminApi.requireAdminContext,
};
const post = (action: string) => new NextRequest("https://www.efootballmarket.co.ke/api/admin/orders", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ action, orderId }),
});
const patch = () => new NextRequest(`https://www.efootballmarket.co.ke/api/orders/${orderId}`, {
  method: "PATCH", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ action: "cancel_unpaid" }),
});

function mockDb() {
  const calls: Array<{ table: string; op: string }> = [];
  let readError = false;
  let owner = buyer;
  return {
    calls,
    setReadError: (value: boolean) => { readError = value; },
    setOwner: (value: string) => { owner = value; },
    from(table: string) {
      assert.equal(table, "orders", "No payment, escrow, notification or listing write is permitted");
      const query = {
        select() { return query; }, eq() { return query; },
        maybeSingle() {
          calls.push({ table, op: "select" });
          return Promise.resolve(readError ? { data: null, error: dbErr } : {
            data: { id: orderId, buyer_id: owner, status: "payment_pending" }, error: null,
          });
        },
      };
      return query;
    },
    rpc(name: string) { throw new Error(`No financial RPC may be called: ${name}`); },
  };
}

test("buyer cancellation is paused even without payment rows; unreadable or other buyers' orders fail closed", async () => {
  const db = mockDb();
  serverModule.createServerSupabaseClient = async () => ({ auth: { getUser: async () => ({
    data: { user: { id: buyer } }, error: null,
  }) } });
  adminModule.createAdminClient = () => db;
  adminModule.hasServiceRoleKey = () => true;
  try {
    const opts = { params: Promise.resolve({ id: orderId }) };
    db.setReadError(true);
    assert.equal((await buyerRoute.PATCH(patch(), opts)).status, 503);
    db.setReadError(false);
    db.setOwner(staff);
    assert.equal((await buyerRoute.PATCH(patch(), opts)).status, 403);
    db.setOwner(buyer);
    const response = await buyerRoute.PATCH(patch(), opts);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /Manual Till transfer may have arrived/);
    assert.ok(db.calls.every((call) => call.op === "select"));
  } finally {
    serverModule.createServerSupabaseClient = saved.server;
    adminModule.createAdminClient = saved.client;
    adminModule.hasServiceRoleKey = saved.key;
  }
});

test("staff cancellation requires statement evidence and super admin; remainder release only admits recall_window orders", async () => {
  const db = mockDb();
  const staffCtx = (superAdmin: boolean) => async () => ({
    user: { id: staff, email: "staff@example.invalid" }, admin: db, isSuperAdmin: superAdmin,
  });
  const evidence = {
    action: "cancel_abandoned_order", orderId,
    statementReference: "STMT-2026-12-07-001", statementOutcome: "no_transfer",
    evidenceNote: "Till 1572931 checked for the period; no buyer transfer present",
  };
  try {
    // Missing statement evidence: rejected at validation, no reads, no writes.
    adminApi.requireAdminContext = staffCtx(true);
    const noEvidence = await staffRoute.POST(post("cancel_abandoned_order"));
    assert.equal(noEvidence.status, 400);
    assert.equal(db.calls.length, 0, "No evidence, no database access at all");

    // Evidence present but caller is not a super admin: refused before any read.
    adminApi.requireAdminContext = staffCtx(false);
    const notSuper = await staffRoute.POST(new NextRequest("https://www.efootballmarket.co.ke/api/admin/orders", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(evidence),
    }));
    assert.equal(notSuper.status, 403);
    assert.match((await notSuper.json()).error, /Till statement/);
    assert.equal(db.calls.length, 0, "Non-super-admin is refused before any read");

    // The remainder shortcut now reads the order and refuses anything that is
    // not a recall_window order; it never pays 100% early or bypasses the hold.
    const release = await staffRoute.POST(post("release_expired_escrow"));
    assert.equal(release.status, 409);
    assert.match((await release.json()).error, /recall_window/);
    assert.ok(db.calls.length >= 1, "Release reads the order to check eligibility");
    assert.ok(db.calls.every((call) => call.op === "select"),
      "No balances, order status, listing reservation, receipts, or RPC may change for a non-recall order");
  } finally {
    adminApi.requireAdminContext = saved.context;
  }
});

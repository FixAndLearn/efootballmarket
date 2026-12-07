import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const orderId = id(1);
const disputeId = id(2);
const adminId = id(3);
const adminApi = require("@/lib/security/adminApi") as {
  requireAdminContext: () => Promise<unknown>;
  writeAdminAuditLog: () => Promise<unknown>;
};
const original = {
  requireAdminContext: adminApi.requireAdminContext,
  writeAdminAuditLog: adminApi.writeAdminAuditLog,
};
const route: typeof import("@/app/api/admin/disputes/route") =
  require("@/app/api/admin/disputes/route");

function request(action: "release_to_seller" | "dismiss" | "refund_buyer") {
  return new NextRequest("https://www.efootballmarket.co.ke/api/admin/disputes", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ disputeId, orderId, action, notes: "Verified evidence reviewed" }),
  });
}

test("seller-side dispute rulings require a super admin; nothing reaches the RPC otherwise", async () => {
  const calls: string[] = [];
  adminApi.requireAdminContext = async () => ({ user: { id: adminId }, isSuperAdmin: false, admin: {
    from(table: string) { calls.push(`read:${table}`); throw new Error("Unexpected read"); },
    rpc(name: string) { calls.push(`rpc:${name}`); throw new Error("Unexpected RPC"); },
  } });
  try {
    for (const action of ["release_to_seller", "dismiss"] as const) {
      const result = await route.PATCH(request(action));
      assert.equal(result.status, 403);
      assert.match((await result.json()).error, /super admin/);
    }
    assert.deepEqual(calls, [], "Neither action may reach a balance-affecting RPC without super-admin sign-off");
  } finally {
    adminApi.requireAdminContext = original.requireAdminContext;
  }
});

test("super admin seller-side ruling passes reserve verification and reaches the atomic RPC", async () => {
  const calls: string[] = [];
  const proof: Record<string, { data: Record<string, unknown> | null; error: unknown }> = {
    orders: { data: { order_type: "purchase", status: "disputed" }, error: null },
    escrow_accounts: { data: {
      escrow_state: "disputed", net_amount: 1900, held_amount: 380,
      initial_release_amount: 1520, released_at: null, completed_at: null,
    }, error: null },
  };
  adminApi.requireAdminContext = async () => ({ user: { id: adminId }, isSuperAdmin: true, admin: {
    from(table: string) {
      calls.push(`read:${table}`);
      const query = {
        select(_columns: string) { return query; },
        eq(column: string, value: unknown) {
          assert.equal(value, orderId);
          return query;
        },
        async maybeSingle() { return proof[table]; },
      };
      return query;
    },
    async rpc(name: string, args: Record<string, unknown>) {
      calls.push(`rpc:${name}`);
      assert.equal(name, "resolve_escrow_dispute");
      assert.deepEqual(args, {
        p_dispute_id: disputeId, p_order_id: orderId, p_action: "release_to_seller",
        p_reviewed_by: adminId, p_notes: "Verified evidence reviewed",
      });
      return { data: { dispute_id: disputeId, order_id: orderId,
        action: "release_to_seller", status: "resolved_seller_release", post_release: false,
        changed: true }, error: null };
    },
  } });
  let auditWrites = 0;
  adminApi.writeAdminAuditLog = async () => { auditWrites++; return null; };
  try {
    const result = await route.PATCH(request("release_to_seller"));
    assert.equal(result.status, 200);
    assert.equal(calls.filter((entry) => entry.startsWith("rpc:")).length, 1);
    assert.equal(auditWrites, 1);
  } finally {
    adminApi.requireAdminContext = original.requireAdminContext;
    adminApi.writeAdminAuditLog = original.writeAdminAuditLog;
  }
});

test("staff refund ruling requires a held purchase reserve and a complete read", async () => {
  const calls: string[] = [];
  const proof: Record<string, { data: Record<string, unknown> | null; error: unknown }> = {
    orders: { data: { order_type: "purchase", status: "disputed" }, error: null },
    escrow_accounts: { data: {
      escrow_state: "disputed", net_amount: 1900, held_amount: 0,
      initial_release_amount: 1900, released_at: "2026-11-20T00:00:00Z",
      completed_at: "2026-11-20T00:00:00Z",
    }, error: null },
  };
  adminApi.requireAdminContext = async () => ({ user: { id: adminId }, admin: {
    from(table: string) {
      calls.push(`read:${table}`);
      assert.ok(table in proof);
      const query = {
        select(_columns: string) { return query; },
        eq(column: string, value: unknown) {
          assert.equal(column, table === "orders" ? "id" : "order_id");
          assert.equal(value, orderId);
          return query;
        },
        async maybeSingle() { return proof[table]; },
      };
      return query;
    },
    async rpc(name: string, args: Record<string, unknown>) {
      calls.push(`rpc:${name}`);
      assert.equal(name, "resolve_escrow_dispute");
      assert.deepEqual(args, {
        p_dispute_id: disputeId, p_order_id: orderId, p_action: "refund_buyer",
        p_reviewed_by: adminId, p_notes: "Verified evidence reviewed",
      });
      return { data: { dispute_id: disputeId, order_id: orderId,
        action: "refund_buyer", status: "resolved_buyer_refund", post_release: false,
        changed: true }, error: null };
    },
  } });
  let auditWrites = 0;
  adminApi.writeAdminAuditLog = async () => { auditWrites++; return null; };
  try {
    const postRelease = await route.PATCH(request("refund_buyer"));
    assert.equal(postRelease.status, 409, "An old paid-out order cannot be marked refund_pending");
    assert.doesNotMatch(calls.join(","), /rpc:/);

    proof.escrow_accounts.error = { message: "read failed" };
    assert.equal((await route.PATCH(request("refund_buyer"))).status, 503);
    assert.doesNotMatch(calls.join(","), /rpc:/);

    proof.escrow_accounts.error = null;
    proof.orders.data = { order_type: "swap", status: "disputed" };
    proof.escrow_accounts.data = { escrow_state: "disputed", net_amount: 1900,
      held_amount: 380, initial_release_amount: 1520, released_at: null, completed_at: null };
    assert.equal((await route.PATCH(request("refund_buyer"))).status, 409,
      "Swap top-ups cannot be labelled protected purchase refunds");
    assert.doesNotMatch(calls.join(","), /rpc:/);

    proof.orders.data = { order_type: "purchase", status: "disputed" };
    const held = await route.PATCH(request("refund_buyer"));
    assert.equal(held.status, 200);
    assert.match((await held.json()).message, /manual M-Pesa refund/);
    assert.equal(calls.filter((entry) => entry.startsWith("rpc:")).length, 1);
    assert.equal(auditWrites, 1);
  } finally {
    adminApi.requireAdminContext = original.requireAdminContext;
    adminApi.writeAdminAuditLog = original.writeAdminAuditLog;
  }
});

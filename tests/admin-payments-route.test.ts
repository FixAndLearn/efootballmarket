import assert from "node:assert/strict";
import test from "node:test";

type Row = Record<string, any>;
class FakeDb {
  orders: Row[] = [];
  payments: Row[] = [];
  receipts: Row[] = [];
  failTable = "";
  omitOrders = false;
  from(table: string) {
    const db = this;
    let filters: Array<(row: Row) => boolean> = [];
    let cap = Infinity;
    const query = {
      select(_fields: string, options: { count: string }) { assert.equal(options.count, "exact"); return query; },
      eq(key: string, value: unknown) { filters.push((row) => row[key] === value); return query; },
      in(key: string, values: unknown[]) { filters.push((row) => values.includes(row[key])); return query; },
      order(_key: string, _options: unknown) { return query; },
      limit(value: number) { cap = value; return query; },
      then(resolve: (result: unknown) => unknown, reject?: (reason: unknown) => unknown) {
        const source = table === "orders" ? db.orders : table === "payments" ? db.payments : db.receipts;
        const rows = (db.omitOrders && table === "orders" && cap === Infinity ? [] : source).filter((row) => filters.every((f) => f(row)));
        return Promise.resolve(db.failTable === table
          ? { data: null, count: null, error: { message: "private details" } }
          : { data: rows.slice(0, cap), count: rows.length, error: null }).then(resolve, reject);
      },
    };
    return query;
  }
}
const adminModule = require("@/lib/security/adminApi") as { requireAdminContext: () => Promise<unknown> };
const originalContext = adminModule.requireAdminContext;
const route: typeof import("@/app/api/admin/payments/route") = require("@/app/api/admin/payments/route");
async function withDb(fn: (db: FakeDb) => Promise<void>) {
  const db = new FakeDb();
  adminModule.requireAdminContext = async () => ({ admin: db });
  try { await fn(db); } finally { adminModule.requireAdminContext = originalContext; }
}

test("payment review includes cancelled orders, every loaded attempt and unlinked attempts", async () => {
  await withDb(async db => {
    db.orders = [ { id: "cancelled", status: "cancelled", created_at: "2026-11-01" }, { id: "unpaid", status: "payment_pending", created_at: "2026-11-02" } ];
    db.payments = [
      { id: "a", order_id: "cancelled", status: "pending", raw_callback: {}, amount: 100 },
      { id: "b", order_id: "cancelled", status: "processing", raw_callback: { receipt_code: "CLAIM" }, amount: 100 },
      { id: "c", order_id: null, status: "pending", amount: 10 },
    ];
    const response = await route.GET();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json();
    const cancelled = body.pendingOrders.find((o: Row) => o.id === "cancelled");
    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelled.pendingAttemptCount, 2);
    assert.deepEqual(cancelled.pendingAttempts.map((p: Row) => p.id), ["a", "b"]);
    assert.equal(cancelled.submittedReceipt, "CLAIM");
    assert.equal(body.pendingOrders.find((o: Row) => o.id === "unpaid").pendingAttemptCount, 0);
    assert.equal(body.unlinkedPayments[0].id, "c");
    assert.equal(body.summary.pendingAttemptsCount, 3);
  });
});

test("payment review fails closed on every query error or missing linked order", async () => {
  for (const table of ["orders", "payments", "mpesa_settlement_receipts"]) {
    await withDb(async db => {
      db.failTable = table;
      const response = await route.GET();
      assert.equal(response.status, 500);
      assert.match((await response.json()).error, /Do not treat the queue as clear/);
    });
  }
  await withDb(async db => {
    db.payments = [{ id: "a", order_id: "missing", status: "pending" }];
    const response = await route.GET();
    assert.equal(response.status, 500);
  });
});

test("payment review reports exact counts when its bounded views are truncated", async () => {
  await withDb(async db => {
    db.orders = Array.from({ length: 51 }, (_, i) => ({ id: String(i), status: "payment_pending", created_at: "2026-11-01" }));
    db.payments = Array.from({ length: 101 }, (_, i) => ({ id: String(i), order_id: null, status: "pending", amount: 1 }));
    db.receipts = Array.from({ length: 101 }, (_, i) => ({ receipt_number: String(i), amount: 1 }));
    const response = await route.GET();
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.summary.truncated, { orders: true, pendingAttempts: true, recentPayments: true, receipts: true });
    assert.equal(body.summary.pendingAttemptsCount, 101);
    assert.equal(body.unlinkedPayments.length, 60);
    assert.equal(body.summary.totalSettledKes, 100);
  });
});

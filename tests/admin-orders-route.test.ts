import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { refundQueueFallbackPage } from "@/lib/admin/refundQueuePagination";
import { heldSellerReserve } from "@/lib/admin/heldSellerReserve";

const admin = "11111111-1111-4111-8111-111111111111";
const buyer = "22222222-2222-4222-8222-222222222222";
const seller = "33333333-3333-4333-8333-333333333333";
const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;

type Row = Record<string, any>;
class FakeOrdersDb {
  orders: Row[] = [];
  escrows: Row[] = [];
  failDisputes = false;
  calls: { name: string; args: Record<string, unknown> }[] = [];
  rpcReply: { data: number | null; error: { code: string; message: string } | null } = { data: 60, error: null };

  from(table: string) {
    assert.ok(["orders", "escrow_accounts", "disputes", "payments"].includes(table), "No best-effort wallet/notice/audit updates");
    const db = this;
    let filters: Array<(row: Row) => boolean> = [];
    const ordering: Array<{ key: string; ascending: boolean }> = [];
    let head = false;
    let countExact = false;
    let offset = 0;
    let limit = Infinity;
    const query = {
      select(_columns: string, options?: { count?: string; head?: boolean }) {
        head = options?.head === true;
        countExact = options?.count === "exact";
        return query;
      },
      eq(key: string, value: unknown) {
        filters.push((row) => row[key] === value);
        return query;
      },
      in(key: string, values: unknown[]) {
        filters.push((row) => values.includes(row[key]));
        return query;
      },
      order(key: string, options: { ascending: boolean }) {
        ordering.push({ key, ascending: options.ascending });
        return query;
      },
      limit(size: number) { limit = size; return query; },
      range(from: number, to: number) { offset = from; limit = to - from + 1; return query; },
      then(resolve: (value: { data: Row[] | null; count: number | null; error: { code: string } | null }) => unknown,
        reject?: (reason: unknown) => unknown) {
        const source = table === "orders" ? db.orders : table === "escrow_accounts" ? db.escrows : [];
        const rows = source.filter((row) => filters.every((predicate) => predicate(row)));
        rows.sort((a, b) => {
          for (const { key, ascending } of ordering) {
            const result = String(a[key] || "").localeCompare(String(b[key] || ""));
            if (result) return ascending ? result : -result;
          }
          return 0;
        });
        return Promise.resolve(table === "disputes" && db.failDisputes
          ? { data: null, count: null, error: { code: "DB_DOWN" } }
          : { data: head ? null : rows.slice(offset, offset + limit), count: countExact ? rows.length : null, error: null })
          .then(resolve, reject);
      },
    };
    return query;
  }

  async rpc(name: string, args: Record<string, unknown>) {
    this.calls.push({ name, args });
    return this.rpcReply;
  }
}

const moduleAdmin = require("@/lib/security/adminApi") as { requireAdminContext: () => Promise<unknown> };
const originalContext = moduleAdmin.requireAdminContext;
type Route = typeof import("@/app/api/admin/orders/route");
const route: Route = require("@/app/api/admin/orders/route");
async function withMock(run: (db: FakeOrdersDb) => Promise<void>) {
  const db = new FakeOrdersDb();
  moduleAdmin.requireAdminContext = async () => ({ user: { id: admin }, admin: db });
  try { await run(db); } finally { moduleAdmin.requireAdminContext = originalContext; }
}
function makeRefund(db: FakeOrdersDb, i: number) {
  const order = { id: id(i), order_number: `EFM-${i}`, buyer_id: buyer, seller_id: seller,
    status: "refunded", total_amount: 100, seller_net_amount: 80, created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() };
  db.orders.push(order);
  db.escrows.push({ id: id(10_000 + i), order_id: order.id, escrow_state: "refund_pending",
    net_amount: 80, held_amount: 60, initial_release_amount: 20,
    updated_at: new Date(Date.UTC(2026, 0, 2, 0, 0, i)).toISOString() });
}
function get(filter: string, page = 0) {
  return new NextRequest(`https://www.efootballmarket.co.ke/api/admin/orders?filter=${filter}&page=${page}`);
}

test("refund queue pages escrow records, not only the 200 newest orders, with exact totals", async () => {
  await withMock(async (db) => {
    for (let i = 1; i <= 201; i++) {
      db.orders.push({ id: id(i), order_number: `EFM-${i}`, created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), status: "completed" });
    }
    const oldest = db.orders[0];
    oldest.status = "refunded";
    db.escrows.push({ id: id(10_001), order_id: oldest.id, escrow_state: "refund_pending", held_amount: 60,
      net_amount: 80, updated_at: "2026-01-02T00:00:00Z" });
    const response = await route.GET(get("refund_pending"));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.summary.totalOrders, 201);
    assert.equal(body.summary.refundPending, 1);
    assert.equal(body.summary.countScope, "refund_page");
    assert.equal(body.orders.length, 1);
    assert.equal(body.orders[0].id, oldest.id);

    db.orders = []; db.escrows = [];
    for (let i = 1; i <= 102; i++) makeRefund(db, i);
    const first = await route.GET(get("refund_pending", 0));
    const second = await route.GET(get("refund_pending", 1));
    const firstPage = await first.json();
    const secondPage = await second.json();
    assert.equal(firstPage.orders.length, 100);
    assert.equal(secondPage.orders.length, 2);
    assert.equal(secondPage.summary.refundPending, 102);
    assert.equal(secondPage.pageSize, 100);
    assert.equal(new Set([...firstPage.orders, ...secondPage.orders].map((row: Row) => row.id)).size, 102);
    assert.equal(refundQueueFallbackPage(1, secondPage.pageSize, secondPage.summary.refundPending, secondPage.orders.length), null);
    // A concurrent operator closes both final-page cases before this tab refreshes.
    db.escrows.splice(0, 2);
    const emptiedLastPage = await (await route.GET(get("refund_pending", 1))).json();
    assert.equal(emptiedLastPage.orders.length, 0);
    assert.equal(emptiedLastPage.summary.refundPending, 100);
    assert.equal(refundQueueFallbackPage(1, emptiedLastPage.pageSize, emptiedLastPage.summary.refundPending,
      emptiedLastPage.orders.length), 0, "The UI must return to page one, not display a false clear queue");
    const newFirstPage = await (await route.GET(get("refund_pending", 0))).json();
    assert.equal(newFirstPage.orders.length, 100);
    assert.equal(refundQueueFallbackPage(0, 100, 0, 0), null, "A truly empty queue has zero count");
    assert.throws(() => refundQueueFallbackPage(0, 100, 1, 0), /disagree/,
      "A positive count with no visible rows must fail visibly");
    assert.throws(() => refundQueueFallbackPage(1, 100, 101, 0), /disagree/);
    assert.equal((await route.GET(get("refund_pending", 10001))).status, 400);
    assert.equal((await route.GET(new NextRequest("https://www.efootballmarket.co.ke/api/admin/orders?filter=all&page=1"))).status, 400);

    db.failDisputes = true;
    const failed = await route.GET(get("refund_pending"));
    assert.equal(failed.status, 500);
    assert.match((await failed.json()).error, /Could not load/);
  });
});

test("refund queue shows only unreleased seller reserves, never a gross refund estimate", () => {
  assert.equal(heldSellerReserve({ net_amount: "80", held_amount: "60", initial_release_amount: "20" }), 60);
  assert.equal(heldSellerReserve({ net_amount: 80, held_amount: null, initial_release_amount: null }), 80);
  assert.equal(heldSellerReserve({ net_amount: 80, held_amount: 0, initial_release_amount: 80 }), 0);
  assert.throws(() => heldSellerReserve({ net_amount: "bad", held_amount: 0 }), /Reconcile the ledger/);
});

function post(body: object) {
  return new NextRequest("https://www.efootballmarket.co.ke/api/admin/orders", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}
test("manual refund route invokes only atomic service RPC and fails closed on uncertain outcomes", async () => {
  await withMock(async (db) => {
    const body = { action: "mark_refund_completed", orderId: id(7), refundReference: "tkl8a7p2m1" };
    assert.equal((await route.POST(post({ ...body, refundReference: "bad ref" }))).status, 400);
    assert.deepEqual(db.calls, []);
    const success = await route.POST(post(body));
    assert.equal(success.status, 200);
    assert.equal((await success.json()).amount, 60);
    assert.deepEqual(db.calls, [{ name: "complete_manual_buyer_refund", args: {
      p_order_id: id(7), p_admin_id: admin, p_refund_reference: "TKL8A7P2M1", p_note: null,
    } }]);
    db.rpcReply = { data: null, error: { code: "23505", message: "duplicate key" } };
    const duplicate = await route.POST(post(body));
    assert.equal(duplicate.status, 409);
    assert.match((await duplicate.json()).error, /do not send/);
    db.rpcReply = { data: null, error: null };
    assert.equal((await route.POST(post(body))).status, 503,
      "An incomplete RPC reply cannot be presented as a completed refund");
  });
});

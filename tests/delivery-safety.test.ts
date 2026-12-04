import assert from "node:assert/strict";
import test from "node:test";
import { EscrowService } from "@/services/escrowService";

const orderId = "11111111-1111-4111-8111-111111111111";
const seller = "22222222-2222-4222-8222-222222222222";
const buyer = "33333333-3333-4333-8333-333333333333";
const settingsModule = require("@/lib/settings/platformSettings") as {
  getPlatformSettings: (...args: unknown[]) => Promise<unknown>;
};
const originalSettings = settingsModule.getPlatformSettings;
const alertModule = require("@/lib/notifications/adminAlert") as {
  dispatchAdminWhatsAppAlert: (...args: unknown[]) => Promise<unknown>;
};
const originalAlert = alertModule.dispatchAdminWhatsAppAlert;

function fakeDb(status: "escrow_locked" | "seller_delivered" | "buyer_reviewing", options: {
  swap?: boolean; escrowTransition?: boolean;
} = {}) {
  const updates: Array<{ table: string; payload: any; filters: Record<string, unknown> }> = [];
  const deliveries: any[] = [];
  const notifications: any[] = [];
  return {
    updates, deliveries, notifications,
    from(table: string) {
      let operation = "select";
      let payload: any;
      const filters: Record<string, unknown> = {};
      const query: any = {
        select() { return query; },
        eq(key: string, value: unknown) { filters[key] = value; return query; },
        in(key: string, value: unknown) { filters[key] = value; return query; },
        upsert(value: any) { assert.equal(table, "account_deliveries"); deliveries.push(value); return Promise.resolve({ error: null }); },
        insert(value: any) { assert.equal(table, "notifications"); notifications.push(value); return Promise.resolve({ error: null }); },
        update(value: any) { operation = "update"; payload = value; return query; },
        async single() {
          assert.equal(table, "orders");
          return { data: { id: orderId, seller_id: seller, buyer_id: buyer,
            order_number: "EFM-TEST", status, total_amount: 2000,
            order_type: options.swap ? "swap" : "purchase" }, error: null };
        },
        async maybeSingle() {
          assert.equal(operation, "update");
          updates.push({ table, payload, filters: { ...filters } });
          return { data: table === "escrow_accounts" && options.escrowTransition === false
            ? null : { id: orderId, order_id: orderId }, error: null };
        },
      };
      return query;
    },
  };
}

test("purchase seller deliveries retain valid repeat states; a disputed state is never overwritten", async () => {
  settingsModule.getPlatformSettings = async () => ({ source: "database", escrowInspectionHours: 24 });
  alertModule.dispatchAdminWhatsAppAlert = async () => null;
  try {
    for (const [status, swap, escrowBefore, escrowAfter] of [
      ["escrow_locked", false, "waiting_for_seller", "seller_delivered"],
      ["seller_delivered", false, "seller_delivered", "seller_delivered"],
    ] as const) {
      const db = fakeDb(status, { swap });
      await new EscrowService(db as any).submitDelivery({ orderId, sellerId: seller,
        konamiEmail: "safe@example.invalid", konamiPassword: "test-credential" });
      assert.equal(db.deliveries.length, 1);
      assert.equal(db.updates[0].table, "escrow_accounts");
      assert.equal(db.updates[0].filters.escrow_state, escrowBefore);
      assert.equal(db.updates[0].payload.escrow_state, escrowAfter);
      assert.equal(db.updates[1].table, "orders");
      assert.equal(db.updates[1].filters.status, status);
      assert.equal(db.updates[1].payload.status, escrowAfter);
    }

    const changed = fakeDb("escrow_locked", { escrowTransition: false });
    await assert.rejects(new EscrowService(changed as any).submitDelivery({ orderId,
      sellerId: seller, konamiEmail: "safe@example.invalid", konamiPassword: "test-credential" }),
    /escrow state changed/);
    assert.equal(changed.deliveries.length, 1, "Partial vault write is reported, not silently ignored");
    assert.equal(changed.updates.filter((row) => row.table === "orders").length, 0,
      "A failed escrow compare-and-swap cannot advance the order");
    assert.equal(changed.notifications.length, 0);
  } finally {
    settingsModule.getPlatformSettings = originalSettings;
    alertModule.dispatchAdminWhatsAppAlert = originalAlert;
  }
});

test("paused swap delivery never writes vault credentials or alerts", async () => {
  for (const deliverySide of ["seller", "buyer"] as const) {
    const db = fakeDb("escrow_locked", { swap: true });
    await assert.rejects(new EscrowService(db as any).submitDelivery({ orderId,
      sellerId: deliverySide === "seller" ? seller : buyer, deliverySide,
      konamiEmail: "safe@example.invalid", konamiPassword: "test-credential" }),
    /Swap credential delivery is paused/);
    assert.deepEqual(db.deliveries, []);
    assert.deepEqual(db.updates, []);
    assert.deepEqual(db.notifications, []);
  }
});

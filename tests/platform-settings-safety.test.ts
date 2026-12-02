import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_PLATFORM_SETTINGS,
  getPlatformSettings,
  invalidatePlatformSettingsCache,
} from "@/lib/settings/platformSettings";
import { OrderService } from "@/services/orderService";
import { EscrowService } from "@/services/escrowService";

const settingsModule = require("@/lib/settings/platformSettings") as {
  getPlatformSettings: (...args: any[]) => Promise<any>;
};
const originalSettings = settingsModule.getPlatformSettings;
const listingId = "11111111-1111-4111-8111-111111111111";
const buyer = "22222222-2222-4222-8222-222222222222";
const seller = "33333333-3333-4333-8333-333333333333";
const orderId = "44444444-4444-4444-8444-444444444444";
const rows = [
  { key: "platform_fee_percent", value: 5 },
  { key: "escrow_inspection_hours", value: 48 },
  { key: "min_withdrawal_amount", value: 200 },
];
const client = (data: any) => ({ from(table: string) {
  assert.equal(table, "system_settings");
  return { select() { return { async in() { return { data, error: null }; } }; } };
} });

test("missing, null or corrupt settings are degraded, never a confirmed one-hour inspection policy", async () => {
  try {
    for (const data of [[], rows.filter((r) => r.key !== "escrow_inspection_hours"),
      rows.map((r) => r.key === "escrow_inspection_hours" ? { ...r, value: null } : r),
      rows.map((r) => r.key === "escrow_inspection_hours" ? { ...r, value: "" } : r),
      rows.map((r) => r.key === "escrow_inspection_hours" ? { ...r, value: 0 } : r)]) {
      invalidatePlatformSettingsCache();
      assert.deepEqual(await getPlatformSettings(client(data) as any), DEFAULT_PLATFORM_SETTINGS);
    }
    invalidatePlatformSettingsCache();
    const valid = await getPlatformSettings(client(rows) as any);
    assert.equal(valid.source, "database");
    assert.equal(valid.escrowInspectionHours, 48);
    invalidatePlatformSettingsCache();
    const promo = await getPlatformSettings(client(rows.map((r) => r.key === "platform_fee_percent"
      ? { ...r, value: 0 } : r)) as any);
    assert.equal(promo.source, "database");
    assert.equal(promo.platformFeePercent, 0, "A legitimate zero-fee promotion is not a missing setting");
    const outage = client([]) as any;
    assert.equal((await getPlatformSettings(outage)).source, "database", "Nonfinancial views may use the short cache");
    assert.deepEqual(await getPlatformSettings(outage, { fresh: true }), DEFAULT_PLATFORM_SETTINGS,
      "Money paths must bypass that cache if the policy has disappeared");
    assert.deepEqual(await getPlatformSettings(outage), DEFAULT_PLATFORM_SETTINGS,
      "A failed fresh check also clears a stale confirmed policy");
  } finally {
    invalidatePlatformSettingsCache();
  }
});

test("order creation and seller delivery stop before writing when policy is not verified", async () => {
  const writes: string[] = [];
  settingsModule.getPlatformSettings = async () => DEFAULT_PLATFORM_SETTINGS;
  const fakeDb = {
    from(table: string) {
      if (table !== "listings" && table !== "orders") {
        writes.push(table); throw new Error(`Unexpected write: ${table}`);
      }
      const query = {
        select() { return query; }, eq() { return query; },
        async single() {
          if (table === "listings") return { data: { id: listingId, status: "published", seller_id: seller, price: 2000, currency: "KES" }, error: null };
          return { data: { id: orderId, order_number: "EFM-TEST", status: "escrow_locked",
            order_type: "purchase", seller_id: seller, buyer_id: buyer }, error: null };
        },
        insert() { writes.push(table); throw new Error("An order or escrow was written"); },
        upsert() { writes.push(table); throw new Error("Vault credentials were stored"); },
        update() { writes.push(table); throw new Error("Order status was changed"); },
      };
      return query;
    },
  };
  try {
    await assert.rejects(new OrderService(fakeDb as any).createOrder(buyer, listingId), /Checkout fees cannot be verified/);
    await assert.rejects(new EscrowService(fakeDb as any).submitDelivery({
      orderId, sellerId: seller, konamiEmail: "sample@example.invalid", konamiPassword: "test-only",
    }), /inspection window cannot be verified/);
    assert.deepEqual(writes, [], "Neither an order nor vault credentials were written");
  } finally {
    settingsModule.getPlatformSettings = originalSettings;
  }
});

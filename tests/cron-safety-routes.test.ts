import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const marker = id(900);
const orderId = id(1);
const buyerId = id(2);
const listingId = id(3);
const err = { message: "synthetic database read failed", code: "DB_DOWN" };
type Reply = { data: any; error: { message: string; code?: string } | null; count?: number | null };
const ok = (data: any): Reply => ({ data, error: null, count: Array.isArray(data) ? data.length : null });
const fail = (): Reply => ({ data: null, error: err, count: null });

class FakeCronDb {
  replies = new Map<string, Reply>();
  calls: Array<{ table: string; op: string; filters: Record<string, any>; payload?: any }> = [];
  rpcs: Array<{ name: string; args?: Record<string, any> }> = [];
  releases: Array<{ orderId: string; buyerId: string }> = [];
  remainderReleases: string[] = [];
  emails: any[] = [];
  whatsapps: any[] = [];
  settingsSource: "database" | "defaults" = "database";
  inspectionHours = 24;

  set(key: string, reply: Reply) { this.replies.set(key, reply); }
  from(table: string) {
    const db = this;
    let op = "select";
    let payload: any;
    const filters: Record<string, any> = {};
    const query: any = {
      select() { return query; },
      update(value: any) { op = "update"; payload = value; return query; },
      insert(value: any) { op = "insert"; payload = value; return query; },
      eq(key: string, value: any) { filters[key] = value; return query; },
      in(key: string, value: any) { filters[key] = value; return query; },
      lt(key: string, value: any) { filters[`lt:${key}`] = value; return query; },
      lte(key: string, value: any) { filters[`lte:${key}`] = value; return query; },
      is(key: string, value: any) { filters[`is:${key}`] = value; return query; },
      not(key: string, kind: string, value: any) { filters[`not:${key}`] = [kind, value]; return query; },
      or(value: string) { filters.or = value; return query; },
      order() { return query; },
      limit() { return query; },
      maybeSingle() { return Promise.resolve(run()); },
      then(onFulfilled: (response: Reply) => any, onRejected?: (error: unknown) => any) {
        return Promise.resolve(run()).then(onFulfilled, onRejected);
      },
    };
    function run(): Reply {
      db.calls.push({ table, op, filters: { ...filters }, payload });
      let key = table;
      if (table === "orders") {
        key = Array.isArray(filters.status) && filters.status.includes("seller_delivered")
          ? "deliveredOrders" : Array.isArray(filters.status) ? "reviewOrders" : "staleOrders";
      } else if (table === "escrow_accounts") {
        key = Array.isArray(filters.order_id) ? "inspectionEscrows" : "recallEscrows";
      } else if (table === "listings") {
        key = filters.status === "in_escrow" ? "lockedListings" : "unlockedListing";
      } else if (table === "audit_logs") {
        key = op === "update" ? "auditUpdate" : "auditRead";
      } else if (table === "notifications") {
        key = "notificationInsert";
      }
      return db.replies.get(key) || (key === "unlockedListing" ? ok({ id: listingId })
        : key === "auditUpdate" ? ok({ id: marker }) : key === "disputes" ? ok(null) :
          key === "notificationInsert" ? ok(null) : ok([]));
    }
    return query;
  }
  async rpc(name: string, args?: Record<string, any>): Promise<Reply> {
    this.rpcs.push({ name, args });
    return this.replies.get(`rpc:${name}`) || (name === "prune_runtime_state" ? ok({})
      : name === "claim_order_review_prompt" ? ok(marker) : ok(false));
  }
}

const adminModule = require("@/lib/supabase/admin") as {
  createAdminClient: () => unknown; hasServiceRoleKey: () => boolean;
};
const settingsModule = require("@/lib/settings/platformSettings") as { getPlatformSettings: () => Promise<unknown> };
const escrowModule = require("@/services/escrowService") as {
  EscrowService: { prototype: {
    confirmAndRelease: (orderId: string, buyerId: string) => Promise<void>;
    releaseRemainder: (orderId: string, buyerId: string | null) => Promise<void>;
  } };
};
const whatsAppModule = require("@/lib/whatsapp/cloudApi") as { sendWhatsAppMessage: (payload: any) => Promise<any> };
const emailModule = require("@/lib/resend") as { sendTransactionalEmail: (payload: any) => Promise<any> };
const saved = {
  client: adminModule.createAdminClient, key: adminModule.hasServiceRoleKey,
  settings: settingsModule.getPlatformSettings,
  release: escrowModule.EscrowService.prototype.confirmAndRelease,
  remainder: escrowModule.EscrowService.prototype.releaseRemainder,
  whatsapp: whatsAppModule.sendWhatsAppMessage, email: emailModule.sendTransactionalEmail,
};
const housekeeping: typeof import("@/app/api/cron/housekeeping/route") = require("@/app/api/cron/housekeeping/route");
const prompts: typeof import("@/app/api/cron/review-prompts/route") = require("@/app/api/cron/review-prompts/route");

function cronRequest(secret = "cron-test-only") {
  return new NextRequest("https://www.efootballmarket.co.ke/api/cron/housekeeping", {
    headers: { authorization: `Bearer ${secret}` },
  });
}
async function withCron(run: (db: FakeCronDb) => Promise<void>) {
  const db = new FakeCronDb();
  const originalSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "cron-test-only";
  adminModule.createAdminClient = () => db;
  adminModule.hasServiceRoleKey = () => true;
  settingsModule.getPlatformSettings = async () => ({ source: db.settingsSource,
    escrowInspectionHours: db.inspectionHours, platformFeePercent: 5, minWithdrawalAmount: 200 });
  escrowModule.EscrowService.prototype.confirmAndRelease = async (order, buyer) => {
    db.releases.push({ orderId: order, buyerId: buyer });
  };
  escrowModule.EscrowService.prototype.releaseRemainder = async (order) => { db.remainderReleases.push(order); };
  whatsAppModule.sendWhatsAppMessage = async (payload) => {
    db.whatsapps.push(payload); return { success: true, provider: "test" };
  };
  emailModule.sendTransactionalEmail = async (payload) => {
    db.emails.push(payload); return { success: true };
  };
  try { await run(db); } finally {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
    adminModule.createAdminClient = saved.client; adminModule.hasServiceRoleKey = saved.key;
    settingsModule.getPlatformSettings = saved.settings;
    escrowModule.EscrowService.prototype.confirmAndRelease = saved.release;
    escrowModule.EscrowService.prototype.releaseRemainder = saved.remainder;
    whatsAppModule.sendWhatsAppMessage = saved.whatsapp;
    emailModule.sendTransactionalEmail = saved.email;
  }
}
const delivered = [{ id: orderId, buyer_id: buyerId, status: "seller_delivered", order_type: "purchase" }];
const overdue = [{ order_id: orderId, escrow_state: "seller_delivered",
  inspection_deadline: new Date(Date.now() - 60_000).toISOString(),
  delivered_at: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString() }];
const reviewOrder = [{ id: orderId, buyer_id: buyerId, order_number: "EFM-TEST",
  status: "completed", updated_at: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString() }];

test("cron authorization and missing service key block all reads", async () => {
  await withCron(async (db) => {
    assert.equal((await housekeeping.GET(cronRequest("wrong"))).status, 401);
    assert.equal((await prompts.GET(cronRequest("wrong"))).status, 401);
    adminModule.hasServiceRoleKey = () => false;
    assert.equal((await housekeeping.GET(cronRequest())).status, 503);
    assert.equal((await prompts.GET(cronRequest())).status, 503);
    assert.deepEqual(db.calls, []);
  });
});

test("housekeeping never releases money on fallback settings, failed escrow or dispute reads", async () => {
  await withCron(async (db) => {
    db.set("deliveredOrders", ok(delivered)); db.set("inspectionEscrows", ok(overdue));
    db.settingsSource = "defaults";
    let response = await housekeeping.GET(cronRequest());
    assert.equal(response.status, 500);
    assert.match((await response.json()).errors.join(" "), /settings could not be read/);
    assert.equal(db.releases.length, 0);

    db.settingsSource = "database";
    db.set("inspectionEscrows", fail());
    response = await housekeeping.GET(cronRequest());
    assert.equal(response.status, 500);
    assert.match((await response.json()).errors.join(" "), /escrow fetch/);
    assert.equal(db.releases.length, 0);

    db.set("inspectionEscrows", ok(overdue)); db.set("disputes", fail());
    response = await housekeeping.GET(cronRequest());
    assert.equal(response.status, 500);
    assert.match((await response.json()).errors.join(" "), /dispute lookup failed/);
    assert.equal(db.releases.length, 0);

    db.set("disputes", ok(null));
    response = await housekeeping.GET(cronRequest());
    assert.equal(response.status, 500, "An elapsed inspection is an operator reconciliation task, not a payout command");
    const body = await response.json();
    assert.equal(body.auto_released_orders, 0);
    assert.equal(body.inspection_orders_deferred, 1);
    assert.deepEqual(db.releases, []);
  });
});

test("housekeeping never releases a swap after only the seller's inspection timer", async () => {
  await withCron(async (db) => {
    db.set("deliveredOrders", ok([{ ...delivered[0], order_type: "swap" }]));
    db.set("inspectionEscrows", ok(overdue));
    const result = await housekeeping.GET(cronRequest());
    assert.equal(result.status, 200);
    assert.equal((await result.json()).auto_released_orders, 0);
    assert.deepEqual(db.releases, []);
  });
});

test("due recall remainders are reported without calling a bypassable legacy payout RPC", async () => {
  await withCron(async (db) => {
    db.set("recallEscrows", ok([{ order_id: orderId, recall_deadline: new Date(Date.now() - 1000).toISOString(), held_amount: 380 }]));
    const response = await housekeeping.GET(cronRequest());
    assert.equal(response.status, 500);
    const body = await response.json();
    assert.equal(body.recall_remainders_deferred, 1);
    assert.equal(body.recall_remainders_released, 0);
    assert.deepEqual(db.remainderReleases, []);
    assert.match(body.errors.join(" "), /none were released/);
  });
});

test("housekeeping cannot release earlier than a longer current or recorded inspection window", async () => {
  await withCron(async (db) => {
    db.set("deliveredOrders", ok(delivered));
    const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
    const sixHoursAgo = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    db.set("inspectionEscrows", ok([{ ...overdue[0], delivered_at: twelveHoursAgo,
      inspection_deadline: sixHoursAgo }]));
    assert.equal((await housekeeping.GET(cronRequest())).status, 200);
    assert.deepEqual(db.releases, [], "Extending the current policy must not release under an old 6h deadline");

    db.inspectionHours = 1;
    db.set("inspectionEscrows", ok([{ ...overdue[0], delivered_at: twelveHoursAgo,
      inspection_deadline: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString() }]));
    assert.equal((await housekeeping.GET(cronRequest())).status, 200);
    assert.deepEqual(db.releases, [], "Reducing the policy must not shorten a recorded deadline");

    for (const invalid of [null, "not-a-date"]) {
      db.set("inspectionEscrows", ok([{ ...overdue[0], inspection_deadline: invalid }]));
      const response = await housekeeping.GET(cronRequest());
      assert.equal(response.status, 500);
      assert.match((await response.json()).errors.join(" "), /deadline is missing or invalid/);
      assert.deepEqual(db.releases, []);
    }
  });
});

test("housekeeping treats row-limited candidate reads as incomplete, not as zero work", async () => {
  await withCron(async (db) => {
    db.set("deliveredOrders", { ...ok(delivered), count: 101 });
    let response = await housekeeping.GET(cronRequest());
    assert.equal(response.status, 500);
    assert.equal(db.releases.length, 0);
    db.set("deliveredOrders", ok(delivered));
    db.set("inspectionEscrows", { ...ok(overdue), count: 201 });
    response = await housekeeping.GET(cronRequest());
    assert.equal(response.status, 500);
    assert.equal(db.releases.length, 0);
    db.set("deliveredOrders", ok([]));
    db.set("staleOrders", { ...ok([{ id: orderId }]), count: 1001 });
    response = await housekeeping.GET(cronRequest());
    assert.equal(response.status, 500);
    assert.equal(db.rpcs.some((call) => call.name === "cancel_unpaid_order_atomic"), false);
  });
});

test("housekeeping reports stale payments for operator review but never cancels or relists automatically", async () => {
  await withCron(async (db) => {
    db.set("staleOrders", fail());
    let response = await housekeeping.GET(cronRequest());
    assert.equal(response.status, 500);
    assert.equal(db.rpcs.some((call) => call.name === "cancel_unpaid_order_atomic"), false);

    db.set("staleOrders", ok([{ id: orderId }]));
    db.set("lockedListings", ok([{ id: listingId }]));
    response = await housekeeping.GET(cronRequest());
    assert.equal(response.status, 500, "A stale Manual Till checkout must require operator attention");
    const body = await response.json();
    assert.equal(body.stale_orders_cancelled, 0);
    assert.equal(body.stale_orders_deferred, 1);
    assert.equal(body.unlocked_listings, 0);
    assert.equal(body.locked_listings_deferred, 1);
    assert.match(body.errors.join(" "), /operator reconciliation/);
    assert.equal(db.rpcs.some((call) => ["cancel_unpaid_order_atomic", "housekeeping_unlock_unfunded_listing"]
      .includes(call.name)), false);
    assert.equal(db.calls.some((call) => call.table === "payments"), false);
    assert.equal(db.calls.some((call) => call.op === "update" &&
      ["orders", "payments", "listings", "escrow_accounts"].includes(call.table)), false);

    db.set("staleOrders", ok([]));
    db.set("lockedListings", fail());
    assert.equal((await housekeeping.GET(cronRequest())).status, 500,
      "A failed listing inventory read cannot report a clean run");
    db.set("lockedListings", ok([{ id: listingId }]));
    response = await housekeeping.GET(cronRequest());
    assert.equal(response.status, 200, "A normal funded in-escrow listing is not a cron failure");

    db.set("listing_offers", fail());
    response = await housekeeping.GET(cronRequest());
    assert.equal(response.status, 500, "An offer update failure is not a successful zero-expiry run");
    const expiry = db.calls.find((call) => call.table === "listing_offers");
    assert.match(expiry?.filters.or || "", /expires_at\.lt\./);
    db.set("listing_offers", ok([]));
    db.set("recallEscrows", fail());
    response = await housekeeping.GET(cronRequest());
    assert.equal(response.status, 500, "An unreadable recall queue must be visible to the operator");
  });
});

test("review prompts refuse a capped queue or truncated history instead of spamming unseen buyers", async () => {
  await withCron(async (db) => {
    db.set("reviewOrders", { ...ok(reviewOrder), count: 101 });
    let result = await prompts.GET(cronRequest());
    assert.equal(result.status, 503);
    assert.deepEqual(db.whatsapps, []);
    assert.deepEqual(db.rpcs.filter((call) => call.name === "claim_order_review_prompt"), []);

    db.set("reviewOrders", ok(reviewOrder));
    db.set("reviews", { ...ok([]), count: 1001 });
    result = await prompts.GET(cronRequest());
    assert.equal(result.status, 500);
    assert.deepEqual(db.whatsapps, []);
    assert.deepEqual(db.rpcs.filter((call) => call.name === "claim_order_review_prompt"), []);
  });
});

test("review prompts refuse unreadable review, audit or buyer history before any delivery", async () => {
  await withCron(async (db) => {
    db.set("reviewOrders", ok(reviewOrder));
    for (const table of ["reviews", "auditRead", "profiles"]) {
      db.set(table, fail());
      const response = await prompts.GET(cronRequest());
      assert.equal(response.status, 500, `${table} failure must stop all sends`);
      assert.deepEqual(db.whatsapps, []); assert.deepEqual(db.emails, []);
      assert.equal(db.rpcs.some((call) => call.name === "claim_order_review_prompt"), false);
      db.set(table, ok([]));
    }
    db.set("profiles", ok([{ id: buyerId, username: "Buyer", phone_number: "254712345678", email: "buyer@example.invalid" }]));
    db.set("rpc:claim_order_review_prompt", fail());
    const response = await prompts.GET(cronRequest());
    assert.equal(response.status, 500);
    assert.equal(db.calls.some((call) => call.table === "notifications"), false);
    assert.equal(db.whatsapps.length, 0); assert.equal(db.emails.length, 0);
  });
});

test("review prompts claim before sending, record real channels, and suppress already rated/prompted orders", async () => {
  await withCron(async (db) => {
    db.set("reviewOrders", ok(reviewOrder)); db.set("reviews", ok([])); db.set("auditRead", ok([]));
    db.set("profiles", ok([{ id: buyerId, username: "<b>Buyer</b>",
      phone_number: "254712345678", email: "buyer@example.invalid" }]));
    const response = await prompts.GET(cronRequest());
    assert.equal(response.status, 200);
    assert.equal((await response.json()).prompted, 1);
    assert.equal(db.rpcs.some((call) => call.name === "claim_order_review_prompt"), true);
    assert.equal(db.calls.some((call) => call.table === "notifications" && call.op === "insert"), true);
    assert.equal(db.whatsapps.length, 1); assert.equal(db.emails.length, 1);
    assert.match(db.emails[0].html, /&lt;b&gt;Buyer&lt;\/b&gt;/);
    assert.equal(db.emails[0].idempotencyKey, `review-prompt-${orderId}`);
    assert.deepEqual(db.calls.find((call) => call.table === "audit_logs" && call.op === "update")?.payload.changes.channels,
      ["in_app", "whatsapp", "email"]);

    db.set("auditRead", ok([{ action: "ORDER_REVIEW_PROMPTED", resource_id: orderId }]));
    const repeated = await prompts.GET(cronRequest());
    assert.equal((await repeated.json()).skipped_prompted, 1);
    assert.equal(db.whatsapps.length, 1);
    db.set("auditRead", ok([])); db.set("reviews", ok([{ order_id: orderId }]));
    const rated = await prompts.GET(cronRequest());
    assert.equal((await rated.json()).skipped_rated, 1);
    assert.equal(db.whatsapps.length, 1);

    db.set("reviews", ok([])); db.set("rpc:claim_order_review_prompt", ok(null));
    const raced = await prompts.GET(cronRequest());
    assert.equal((await raced.json()).skipped_prompted, 1);
    assert.equal(db.whatsapps.length, 1);
  });
});

test("review prompts report an unconfirmed audit/delivery instead of claiming success or blindly retrying", async () => {
  await withCron(async (db) => {
    db.set("reviewOrders", ok(reviewOrder)); db.set("reviews", ok([])); db.set("auditRead", ok([]));
    db.set("profiles", ok([{ id: buyerId, username: "Buyer", phone_number: null, email: null }]));
    db.set("notificationInsert", fail());
    let response = await prompts.GET(cronRequest());
    assert.equal(response.status, 500);
    assert.equal((await response.json()).failed, 1);
    assert.equal(db.rpcs.some((call) => call.name === "claim_order_review_prompt"), true);

    db.set("notificationInsert", ok(null)); db.set("auditUpdate", fail());
    response = await prompts.GET(cronRequest());
    assert.equal(response.status, 500);
    assert.match((await response.json()).errors.join(" "), /delivery audit could not be updated/);
  });
});

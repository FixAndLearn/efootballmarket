import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const seller = id(901), buyer = id(900);
const schema = fs.readFileSync("tests/cron-safety-migration.test.ts", "utf8").match(/const schema = `([\s\S]*?)`;/)?.[1];

async function seed(db: PGlite) {
  assert.ok(schema);
  await db.exec(schema);
  await db.exec(fs.readFileSync("supabase/migrations/20261202114315_safe_scheduled_decisions.sql", "utf8"));
  await db.exec(fs.readFileSync("supabase/migrations/20261204150000_reopen_resolved_listing_checkout.sql", "utf8"));
  // Historical rows below were written while their orders were live, then the
  // orders cancelled. Disable the payment/receipt intake guards so the seed can
  // represent that settled history; the clearance predicate is what we test.
  await db.exec("ALTER TABLE public.payments DISABLE TRIGGER USER; ALTER TABLE public.mpesa_settlement_receipts DISABLE TRIGGER USER;");
  await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
}
const newListing = (db: PGlite, n: number) =>
  db.query(`INSERT INTO listings(id,seller_id,status,price,currency) VALUES ('${id(n)}','${seller}','published',2000,'KES')`);
const allowed = async (db: PGlite, n: number) =>
  (await db.query<{ a: boolean }>(`SELECT public.listing_checkout_allowed_v2('${id(n)}') AS a`)).rows[0].a;
const blocks = async (db: PGlite, n: number) =>
  (await db.query<{ b: boolean }>(`SELECT public.listing_history_blocks_checkout('${id(n)}') AS b`)).rows[0].b;
const create = (db: PGlite, n: number) =>
  db.query<{ id: string | null }>(`SELECT public.create_protected_purchase_order_v2('${id(n)}','${buyer}','EFM-TEST-${1000 + n}',2000,100,'254712345678',NULL,30) AS id`);

test("resolved cancelled history is buyable again; the precise predicate still blocks live or unreconciled money", async () => {
  const db = new PGlite();
  try {
    await seed(db);

    // L1: cancelled purchase, cancelled zero escrow, failed payment, no receipt -> buyable.
    await newListing(db, 1);
    await db.query(`INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type) VALUES ('${id(11)}','${id(1)}','${buyer}','${seller}','cancelled','purchase')`);
    await db.query(`INSERT INTO escrow_accounts(order_id,buyer_id,seller_id,escrow_state,held_amount,initial_release_amount) VALUES ('${id(11)}','${buyer}','${seller}','cancelled',0,0)`);
    await db.query(`INSERT INTO payments(id,order_id,status,amount,currency) VALUES ('${id(111)}','${id(11)}','failed',2000,'KES')`);
    assert.equal(await blocks(db, 1), false);
    assert.equal(await allowed(db, 1), true);
    assert.ok((await create(db, 1)).rows[0].id, "a fully resolved cancelled listing must be checkout-able");

    // L2: cancelled purchase with a buyer-claimed receipt that is NOT reconciled -> blocked.
    await newListing(db, 2);
    await db.query(`INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type) VALUES ('${id(22)}','${id(2)}','${buyer}','${seller}','cancelled','purchase')`);
    await db.query(`INSERT INTO escrow_accounts(order_id,buyer_id,seller_id,escrow_state,held_amount,initial_release_amount) VALUES ('${id(22)}','${buyer}','${seller}','cancelled',0,0)`);
    await db.query(`INSERT INTO payments(id,order_id,status,amount,currency,raw_callback) VALUES ('${id(222)}','${id(22)}','failed',2000,'KES','{"buyer_submitted_receipt":"UYYFFHIIK"}'::jsonb)`);
    assert.equal(await blocks(db, 2), true);
    assert.equal(await allowed(db, 2), false);
    assert.equal((await create(db, 2)).rows[0].id, null, "an unreconciled claimed receipt must keep checkout blocked");

    // L3: same claimed receipt, but the Escrow Desk reconciled it as no_transfer_found -> buyable.
    await newListing(db, 3);
    await db.query(`INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type) VALUES ('${id(33)}','${id(3)}','${buyer}','${seller}','cancelled','purchase')`);
    await db.query(`INSERT INTO escrow_accounts(order_id,buyer_id,seller_id,escrow_state,held_amount,initial_release_amount) VALUES ('${id(33)}','${buyer}','${seller}','cancelled',0,0)`);
    await db.query(`INSERT INTO payments(id,order_id,status,amount,currency,raw_callback) VALUES ('${id(333)}','${id(33)}','failed',2000,'KES','{"buyer_submitted_receipt":"UYYFFHIIK","statement_reconciliation":{"outcome":"no_transfer_found","verified":false}}'::jsonb)`);
    assert.equal(await blocks(db, 3), false);
    assert.equal(await allowed(db, 3), true);

    // L4: a live (non-cancelled) order still blocks.
    await newListing(db, 4);
    await db.query(`INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type) VALUES ('${id(44)}','${id(4)}','${buyer}','${seller}','payment_pending','purchase')`);
    assert.equal(await allowed(db, 4), false);
    assert.equal((await create(db, 4)).rows[0].id, null);

    // L5: a cancelled order whose escrow still holds money blocks.
    await newListing(db, 5);
    await db.query(`INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type) VALUES ('${id(55)}','${id(5)}','${buyer}','${seller}','cancelled','purchase')`);
    await db.query(`INSERT INTO escrow_accounts(order_id,buyer_id,seller_id,escrow_state,held_amount,initial_release_amount) VALUES ('${id(55)}','${buyer}','${seller}','cancelled',400,0)`);
    assert.equal(await allowed(db, 5), false);

    // L6: a cancelled order with a completed payment blocks.
    await newListing(db, 6);
    await db.query(`INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type) VALUES ('${id(66)}','${id(6)}','${buyer}','${seller}','cancelled','purchase')`);
    await db.query(`INSERT INTO payments(id,order_id,status,amount,currency,mpesa_receipt_number) VALUES ('${id(666)}','${id(66)}','completed',2000,'KES','TKE7ST0001')`);
    assert.equal(await allowed(db, 6), false);

    // L7: any swap involvement stays paused.
    await newListing(db, 7);
    await db.query(`INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type,swap_buyer_listing_id) VALUES ('${id(77)}','${id(7)}','${buyer}','${seller}','cancelled','swap','${id(7)}')`);
    assert.equal(await allowed(db, 7), false);

    // L8: a marketplace settlement receipt on a cancelled order blocks.
    await newListing(db, 8);
    await db.query(`INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type) VALUES ('${id(88)}','${id(8)}','${buyer}','${seller}','cancelled','purchase')`);
    await db.query(`INSERT INTO payments(id,order_id,status,amount,currency) VALUES ('${id(888)}','${id(88)}','failed',2000,'KES')`);
    await db.query(`INSERT INTO mpesa_settlement_receipts(receipt_number,source,entity_id,provider,verification_method,transaction_id,amount,verified_at) VALUES ('TKE7ST0008','marketplace','${id(888)}','legacy','legacy','ref8',2000,now())`);
    assert.equal(await allowed(db, 8), false);

    // L9: no history at all is buyable.
    await newListing(db, 9);
    assert.equal(await allowed(db, 9), true);
    assert.ok((await create(db, 9)).rows[0].id);
  } finally { await db.close(); }
});

test("resume ignores the order being resumed but still blocks on other live history; display RPC is service-role only", async () => {
  const db = new PGlite();
  try {
    await seed(db);
    // L20: a current payment_pending v2 order plus an old cancelled purchase.
    await newListing(db, 20);
    await db.query(`INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type,checkout_protocol_version) VALUES ('${id(201)}','${id(20)}','${buyer}','${seller}','cancelled','purchase',2)`);
    await db.query(`INSERT INTO escrow_accounts(order_id,buyer_id,seller_id,escrow_state,held_amount,initial_release_amount) VALUES ('${id(201)}','${buyer}','${seller}','cancelled',0,0)`);
    await db.query(`INSERT INTO orders(id,order_number,listing_id,buyer_id,seller_id,status,order_type,checkout_protocol_version) VALUES ('${id(200)}','EFM-TEST-RESUME','${id(20)}','${buyer}','${seller}','payment_pending','purchase',2)`);
    // The predicate excluding the resumed order is clear (old order is cancelled).
    assert.equal((await db.query<{ b: boolean }>(`SELECT public.listing_history_blocks_checkout('${id(20)}','${id(200)}') AS b`)).rows[0].b, false);
    const ok = (await db.query<{ ok: boolean }>(`SELECT public.reserve_protected_purchase_checkout_v2('${id(20)}','${id(200)}',30) AS ok`)).rows[0].ok;
    assert.equal(ok, true, "resume must succeed despite an old cancelled order");

    // L21: resume is refused when another LIVE order exists.
    await newListing(db, 21);
    await db.query(`INSERT INTO orders(id,order_number,listing_id,buyer_id,seller_id,status,order_type,checkout_protocol_version) VALUES ('${id(210)}','EFM-TEST-R2','${id(21)}','${buyer}','${seller}','payment_pending','purchase',2)`);
    await db.query(`INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type) VALUES ('${id(211)}','${id(21)}','${id(902)}','${seller}','payment_pending','purchase')`);
    const ok2 = (await db.query<{ ok: boolean }>(`SELECT public.reserve_protected_purchase_checkout_v2('${id(21)}','${id(210)}',30) AS ok`)).rows[0].ok;
    assert.equal(ok2, false, "another live order must block resume");

    // The display RPC refuses a non-service-role caller.
    await db.query("SELECT set_config('request.jwt.claim.role','authenticated',false)");
    await assert.rejects(db.query(`SELECT public.listing_checkout_allowed_v2('${id(20)}')`), /Service role required/);
  } finally { await db.close(); }
});

test("listing and checkout pages use the shared precise clearance RPC", () => {
  const detail = fs.readFileSync("src/app/(marketplace)/listings/[id]/page.tsx", "utf8");
  const pay = fs.readFileSync("src/app/(marketplace)/pay/[id]/page.tsx", "utf8");
  assert.match(detail, /rpc\("listing_checkout_allowed_v2"/);
  assert.match(pay, /rpc\("listing_checkout_allowed_v2"/);
  // The blunt zero-history count query must no longer gate the public pages.
  assert.doesNotMatch(detail, /hasPriorCheckout = count > 0/);
  assert.doesNotMatch(pay, /priorCheckoutDetected = checked\.count > 0/);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const seller=id(901), buyer=id(900), actor=id(902);
const originalTest = fs.readFileSync("tests/cron-safety-migration.test.ts", "utf8");
const schema = originalTest.match(/const schema = `([\s\S]*?)`;/)?.[1];
const evidence = (source:string, outcome:string, payment: string | null) =>
  `SELECT public.record_listing_payment_observation('${id(1)}','${id(2)}',${payment ? `'${payment}'` : 'NULL'},'${actor}','${source}','${outcome}','case-12345',${source === 'merchant_statement' ? "((now() AT TIME ZONE 'Africa/Nairobi')::date - 1),(now() AT TIME ZONE 'Africa/Nairobi')::date" : 'NULL,NULL'})`;
const checkout = `SELECT public.create_protected_purchase_order_v3('${id(1)}','${buyer}','EFM-TEST-1001',2000,100,'254712345678',NULL,30) AS id`;

test("clearance requires every evidence type, preserves history and atomically gates a new checkout", async () => {
  const db=new PGlite();
  try {
    assert.ok(schema); await db.exec(schema);
    await db.exec(`INSERT INTO listings(id,seller_id,status) VALUES ('${id(1)}','${seller}','published');
      INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type) VALUES ('${id(2)}','${id(1)}','${buyer}','${seller}','cancelled','purchase');
      INSERT INTO payments(id,order_id,status,amount,currency,checkout_request_id,merchant_request_id) VALUES ('${id(3)}','${id(2)}','pending',2000,'KES','provider-old','merchant-old');`);
    for (const file of ["supabase/migrations/20261202114315_safe_scheduled_decisions.sql", "supabase/migrations/20261202211954_record_listing_evidence.sql", "supabase/drafts/20261202212102_atomic_listing_clearance.sql"]) await db.exec(fs.readFileSync(file,"utf8"));
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    const allow = async () => (await db.query<{allowed:boolean}>(`SELECT public.listing_checkout_allowed_v3('${id(1)}') AS allowed`)).rows[0].allowed;
    assert.equal(await allow(),false);
    assert.equal((await db.query<{id:string|null}>(checkout)).rows[0].id,null);
    await assert.rejects(db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`), /Buyer confirmation/);
    await db.query(evidence("customer_report","no_future_payment",null));
    await assert.rejects(db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`), /statement coverage/);
    await db.query(evidence("merchant_statement","no_matching_credit",null));
    await assert.rejects(db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`), /provider evidence/);
    await db.query(evidence("provider_record","final_cancellation_no_charge",id(3)));
    const clearance = (await db.query<{id:string}>(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}') AS id`)).rows[0].id;
    assert.ok(clearance); assert.equal(await allow(),true);
    await db.query(evidence("provider_record","unknown",id(3)));
    assert.equal(await allow(),false);
    await assert.rejects(db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`), /provider evidence/);
    await db.query(evidence("provider_record","final_cancellation_no_charge",id(3)));
    await db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`);
    // Late payment metadata makes the review stale before checkout.
    await db.query(`UPDATE payments SET result_desc='new evidence' WHERE id='${id(3)}'`);
    assert.equal(await allow(),false);
    assert.equal((await db.query<{id:string|null}>(checkout)).rows[0].id,null);
    await assert.rejects(db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`), /provider evidence/);
    await db.query(evidence("provider_record","final_cancellation_no_charge",id(3)));
    await db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`);
    const newOrder=(await db.query<{id:string}>(checkout)).rows[0].id;
    assert.ok(newOrder);
    assert.equal((await db.query<{ok:boolean}>(`SELECT public.reserve_protected_purchase_checkout_v3('${id(1)}','${newOrder}',30) AS ok`)).rows[0].ok, true);
    assert.equal((await db.query<{status:string}>(`SELECT status FROM payments WHERE id='${id(3)}'`)).rows[0].status,'pending');
    assert.equal((await db.query<{status:string}>(`SELECT status FROM orders WHERE id='${id(2)}'`)).rows[0].status,'cancelled');
    // Once checkout exists, any old history change prevents a first STK intent.
    await db.query(`INSERT INTO mpesa_settlement_receipts(receipt_number,source,entity_id,provider,verification_method,transaction_id,amount,verified_at) VALUES ('FAKETEST01','marketplace','${id(3)}','legacy','legacy','testref',2000,now())`);
    assert.equal((await db.query<{ok:boolean}>(`SELECT public.reserve_protected_purchase_checkout_v3('${id(1)}','${newOrder}',30) AS ok`)).rows[0].ok, false);
    await assert.rejects(db.query(`INSERT INTO payments(order_id,status,amount,currency) VALUES ('${newOrder}','pending',2000,'KES')`), /history changed/);
    assert.equal((await db.query(`SELECT * FROM payments WHERE order_id='${newOrder}'`)).rows.length,0);
  } finally { await db.close(); }
});

test("orders without a payment row are not automatically safe; changed history prevents settlement", async () => {
  const db = new PGlite();
  try {
    assert.ok(schema); await db.exec(schema);
    await db.exec(`INSERT INTO listings(id,seller_id,status) VALUES ('${id(1)}','${seller}','published');
      INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type) VALUES ('${id(2)}','${id(1)}','${buyer}','${seller}','cancelled','purchase');`);
    for (const file of ["supabase/migrations/20261202114315_safe_scheduled_decisions.sql", "supabase/migrations/20261202211954_record_listing_evidence.sql", "supabase/drafts/20261202212102_atomic_listing_clearance.sql"]) await db.exec(fs.readFileSync(file,"utf8"));
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    await assert.rejects(db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`), /Buyer confirmation/);
    await db.query(evidence("customer_report","no_future_payment",null));
    await assert.rejects(db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`), /statement coverage/);
    await db.query(evidence("merchant_statement","no_matching_credit",null));
    await db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`);
    const newOrder=(await db.query<{id:string}>(checkout)).rows[0].id;
    assert.ok(newOrder);
    await db.query(`INSERT INTO payments(order_id,status,amount,currency) VALUES ('${newOrder}','pending',2000,'KES')`);
    await db.query(`UPDATE orders SET updated_at=updated_at+interval '1 second' WHERE id='${id(2)}'`);
    await assert.rejects(db.query(`UPDATE orders SET status='escrow_locked' WHERE id='${newOrder}'`), /history changed/);
    assert.equal((await db.query<{status:string}>(`SELECT status FROM orders WHERE id='${newOrder}'`)).rows[0].status, 'payment_pending');
  } finally { await db.close(); }
});

test("an attempt without provider IDs still requires final evidence unless demonstrably never started", async () => {
  const db = new PGlite();
  try {
    assert.ok(schema); await db.exec(schema);
    await db.exec(`INSERT INTO listings(id,seller_id,status) VALUES ('${id(1)}','${seller}','published');
      INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type) VALUES ('${id(2)}','${id(1)}','${buyer}','${seller}','cancelled','purchase');
      INSERT INTO payments(id,order_id,status,amount,currency) VALUES ('${id(3)}','${id(2)}','pending',2000,'KES');`);
    for (const file of ["supabase/migrations/20261202114315_safe_scheduled_decisions.sql", "supabase/migrations/20261202211954_record_listing_evidence.sql", "supabase/drafts/20261202212102_atomic_listing_clearance.sql"]) await db.exec(fs.readFileSync(file,"utf8"));
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    await db.query(evidence("customer_report","no_future_payment",null));
    await db.query(evidence("merchant_statement","no_matching_credit",null));
    await assert.rejects(db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`), /provider evidence/);
    await db.query(`UPDATE payments SET status='failed', result_desc=NULL WHERE id='${id(3)}'`);
    await assert.rejects(db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`), /provider evidence/);
    await db.query(evidence("provider_record","cancelled",id(3)));
    await assert.rejects(db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`), /provider evidence/);
    await db.query(evidence("provider_record","final_cancellation_no_charge",id(3)));
    await db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${actor}')`);
  } finally { await db.close(); }
});

test("unknown failed attempts count as possibly charged in the v2 settlement guard", async () => {
  const db = new PGlite();
  try {
    assert.ok(schema); await db.exec(schema);
    await db.exec(`ALTER TABLE public.orders ADD COLUMN checkout_protocol_version integer NOT NULL DEFAULT 1;
      INSERT INTO listings(id,seller_id,status,reserved_order_id) VALUES ('${id(1)}','${seller}','published','${id(2)}');
      INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type,checkout_protocol_version) VALUES ('${id(2)}','${id(1)}','${buyer}','${seller}','payment_pending','purchase',2);
      INSERT INTO payments(order_id,status,amount,currency,result_desc) VALUES ('${id(2)}','failed',2000,'KES',NULL), ('${id(2)}','completed',2000,'KES','confirmed');`);
    await db.exec(fs.readFileSync("supabase/migrations/20261202114315_safe_scheduled_decisions.sql","utf8"));
    await db.exec(fs.readFileSync("supabase/migrations/20261202211732_null_safe_payment_attempts.sql","utf8"));
    await assert.rejects(db.query(`UPDATE orders SET status='escrow_locked' WHERE id='${id(2)}'`), /Multiple or missing payment attempts/);
  } finally { await db.close(); }
});

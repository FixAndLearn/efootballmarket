import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

// Synthetic database only; no production data or M-Pesa transactions.
test("listing observations are append-only, scoped, and cannot release a listing", async () => {
  const db = new PGlite();
  const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
  const call = (listing: number, order: number, payment: number | null, source: string, outcome: string) =>
    `SELECT public.record_listing_payment_observation('${id(listing)}','${id(order)}',${payment === null ? "NULL" : `'${id(payment)}'`},'${id(9)}','${source}','${outcome}','case-12345',${source === 'merchant_statement' ? "'2026-01-01'::date,CURRENT_DATE" : 'NULL,NULL'}) AS result`;
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth; CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.role', true) $$;
      CREATE TABLE listings(id uuid PRIMARY KEY, status text, reserved_order_id uuid);
      CREATE TABLE orders(id uuid PRIMARY KEY, listing_id uuid, swap_buyer_listing_id uuid, status text, total_amount numeric, currency text, checkout_protocol_version int, updated_at timestamptz DEFAULT now());
      CREATE TABLE payments(id uuid PRIMARY KEY, order_id uuid, status text, amount numeric, checkout_request_id text, merchant_request_id text, mpesa_receipt_number text, result_code int, completed_at timestamptz);
      INSERT INTO listings VALUES ('${id(1)}','published',NULL),('${id(2)}','published',NULL);
      INSERT INTO orders(id,listing_id,status,total_amount,currency,checkout_protocol_version) VALUES ('${id(3)}','${id(1)}','cancelled',1400,'KES',1),('${id(4)}','${id(2)}','cancelled',100,'KES',1);
      INSERT INTO payments(id,order_id,status,amount) VALUES ('${id(5)}','${id(3)}','pending',1400);
    `);
    await db.exec(fs.readFileSync("supabase/migrations/20261202211954_record_listing_evidence.sql", "utf8"));
    await db.query("SELECT set_config('request.jwt.claim.role','authenticated',false)");
    await assert.rejects(db.query(call(1, 3, 5, "customer_report", "cancelled")), /Service role required/);
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    await assert.rejects(db.query(call(1, 4, null, "customer_report", "unknown")), /not linked/);
    await assert.rejects(db.query(call(1, 3, 5, "merchant_statement", "cancelled")), /does not establish provider cancellation/);
    await assert.rejects(db.query(call(1, 3, null, "provider_record", "cancelled")), /specific payment attempt/);
    await db.query(call(1, 3, 5, "customer_report", "cancelled"));
    await db.query(call(1, 3, null, "merchant_statement", "no_matching_credit"));
    const data = await db.query<{ order_state: any; payment_state: any; evidence_source: string }>("SELECT order_state,payment_state,evidence_source FROM listing_payment_review_observations ORDER BY evidence_source");
    assert.equal(data.rows[0].evidence_source, "customer_report");
    assert.equal(data.rows[0].payment_state.status, "pending");
    assert.equal(data.rows[1].payment_state, null);
    assert.equal(data.rows[0].order_state.status, "cancelled");
    await assert.rejects(db.exec("UPDATE listing_payment_review_observations SET reported_outcome='settled'"), /append-only/);
    await assert.rejects(db.exec("DELETE FROM listing_payment_review_observations"), /append-only/);
    assert.equal((await db.query<{status:string}>("SELECT status FROM payments")).rows[0].status, "pending");
    assert.equal((await db.query<{status:string}>(`SELECT status FROM orders WHERE id='${id(3)}'`)).rows[0].status, "cancelled");
    assert.equal((await db.query<{reserved_order_id:string|null}>(`SELECT reserved_order_id FROM listings WHERE id='${id(1)}'`)).rows[0].reserved_order_id, null);
    assert.equal((await db.query<{allowed:boolean}>("SELECT has_function_privilege('authenticated','public.record_listing_payment_observation(uuid,uuid,uuid,uuid,text,text,text,date,date)','execute') AS allowed")).rows[0].allowed, false);
  } finally { await db.close(); }
});

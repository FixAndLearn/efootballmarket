import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

/** Synthetic PostgreSQL fixture only. This is NOT a rehearsal against the
 * live schema, provider callbacks, or a separate staging database. */
const schema = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE
  AS $$ SELECT current_setting('request.jwt.claim.role', true) $$;
CREATE TABLE public.listings (
  id uuid PRIMARY KEY, seller_id uuid, status text NOT NULL, deleted_at timestamptz,
  price numeric NOT NULL DEFAULT 2000, currency text NOT NULL DEFAULT 'KES',
  reserved_order_id uuid, reserved_until timestamptz, updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_number text DEFAULT 'EFM-TEST-LEGACY', listing_id uuid REFERENCES public.listings(id),
  swap_buyer_listing_id uuid, buyer_id uuid, seller_id uuid, status text NOT NULL,
  order_type text NOT NULL DEFAULT 'purchase',
  total_amount numeric NOT NULL DEFAULT 2000, platform_fee numeric NOT NULL DEFAULT 100,
  seller_net_amount numeric NOT NULL DEFAULT 1900, currency text NOT NULL DEFAULT 'KES',
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.listing_offers (
  id uuid PRIMARY KEY, listing_id uuid REFERENCES public.listings(id), seller_id uuid,
  buyer_id uuid, buyer_phone text, status text NOT NULL,
  offered_price numeric, offer_amount numeric, expires_at timestamptz,
  note text, message text
);
CREATE TABLE public.system_settings (key text PRIMARY KEY, value jsonb NOT NULL);
INSERT INTO public.system_settings(key,value) VALUES ('platform_fee_percent','5'::jsonb);
CREATE TABLE public.escrow_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE REFERENCES public.orders(id),
  buyer_id uuid, seller_id uuid, escrow_state text,
  gross_amount numeric NOT NULL DEFAULT 2000, fee_amount numeric NOT NULL DEFAULT 100,
  net_amount numeric NOT NULL DEFAULT 1900, currency text NOT NULL DEFAULT 'KES',
  delivered_at timestamptz, swap_buyer_delivered_at timestamptz,
  swap_seller_confirmed_at timestamptz, swap_buyer_confirmed_at timestamptz,
  recall_deadline timestamptz, held_amount numeric, initial_release_amount numeric,
  released_at timestamptz, completed_at timestamptz, initial_released_at timestamptz, refunded_at timestamptz,
  updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.account_deliveries (
  order_id uuid REFERENCES public.orders(id), delivery_side text NOT NULL,
  encrypted_konami_email text, encrypted_konami_password text,
  encrypted_backup_codes text, transfer_instructions text,
  buyer_confirmed_at timestamptz,
  delivered_at timestamptz DEFAULT now(), UNIQUE(order_id,delivery_side)
);
CREATE TABLE public.disputes (order_id uuid REFERENCES public.orders(id), status text NOT NULL);
CREATE TABLE public.account_recall_claims (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES public.orders(id), status text NOT NULL, claimed_amount numeric);
CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid REFERENCES public.orders(id),
  status text, payment_method text DEFAULT 'mpesa', amount numeric DEFAULT 2000,
  currency text DEFAULT 'KES', checkout_request_id text, merchant_request_id text,
  mpesa_receipt_number text, result_code integer, result_desc text, raw_callback jsonb,
  completed_at timestamptz, created_at timestamptz DEFAULT now()
);
CREATE TABLE public.mpesa_settlement_receipts (
  receipt_number text PRIMARY KEY, source text NOT NULL, entity_id text NOT NULL,
  provider text NOT NULL, verification_method text NOT NULL, transaction_id text NOT NULL,
  amount numeric, verified_at timestamptz NOT NULL
);
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY, escrow_balance numeric NOT NULL DEFAULT 0,
  available_balance numeric NOT NULL DEFAULT 0, is_suspended boolean DEFAULT false,
  updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.seller_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid REFERENCES public.profiles(id), amount numeric NOT NULL,
  phone_number text NOT NULL, payout_method text NOT NULL DEFAULT 'mpesa',
  status text NOT NULL DEFAULT 'pending', b2c_conversation_id text,
  b2c_originator_conversation_id text, b2c_transaction_id text,
  reviewed_by uuid, failure_reason text, request_key text,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.reviews (order_id uuid REFERENCES public.orders(id));
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid,
  action varchar(100) NOT NULL, resource_type varchar(100) NOT NULL,
  resource_id varchar(100), changes jsonb DEFAULT '{}', created_at timestamptz DEFAULT now()
);
`;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const buyer = id(900);
const seller = id(901);

test("expired reservations cannot displace unsettled orders and late settlement checks ownership", async () => {
  const db = new PGlite();
  const one = async (sql: string, key: string) => ((await db.query(sql)).rows[0] as Record<string, any>)[key];
  const reserve = (listing: number, order: number) =>
    `SELECT public.reserve_protected_purchase_checkout_v2('${id(listing)}','${id(order)}',30) AS reserved`;
  const legacyReserve = (listing: number, order: number) =>
    `SELECT public.reserve_listing_for_checkout('${id(listing)}','${id(order)}',30) AS reserved`;
  try {
    await db.exec(schema);
    await db.exec(fs.readFileSync(path.join(process.cwd(),
      "supabase/migrations/20261202114315_safe_scheduled_decisions.sql"), "utf8"));
    assert.equal(await one("SELECT has_function_privilege('authenticated', 'public.reserve_listing_for_checkout(uuid,uuid,integer)', 'EXECUTE') AS allowed", "allowed"), false);
    assert.equal(await one("SELECT has_function_privilege('authenticated', 'public.claim_order_review_prompt(uuid)', 'EXECUTE') AS allowed", "allowed"), false);
    await db.query("SELECT set_config('request.jwt.claim.role','authenticated',false)");
    await assert.rejects(db.query(reserve(1, 1001)), /Service role required/);
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");

    await db.exec(`INSERT INTO public.listings(id,seller_id,status) VALUES
      ('${id(1)}','${seller}','published'), ('${id(2)}','${seller}','published'),
      ('${id(3)}','${seller}','published');
      INSERT INTO public.orders(id,listing_id,buyer_id,seller_id,status,checkout_protocol_version)
      VALUES ('${id(1001)}','${id(1)}','${buyer}','${seller}','payment_pending',2),
             ('${id(1003)}','${id(2)}','${buyer}','${seller}','payment_pending',2),
             ('${id(1004)}','${id(3)}','${buyer}','${seller}','payment_pending',1);
      INSERT INTO public.listings(id,seller_id,status) VALUES
        ('${id(4)}','${seller}','published');
      INSERT INTO public.orders(id,listing_id,buyer_id,seller_id,status,checkout_protocol_version)
        VALUES ('${id(1005)}','${id(4)}','${buyer}','${seller}','payment_pending',2);`);
    assert.equal(await one(legacyReserve(1, 1001), "reserved"), false,
      "An older instance cannot restart checkout on even a v2 order");
    assert.equal(await one(reserve(1, 1001), "reserved"), true);
    assert.equal(await one(reserve(1, 1001), "reserved"), true, "The same v2 order may refresh its own hold");
    await assert.rejects(db.query(`UPDATE public.orders SET checkout_protocol_version=2 WHERE id='${id(1004)}'`),
      /marker is immutable/, "A legacy order cannot be relabelled as protected after Till details may have been shown");
    await db.query(`UPDATE public.listings SET reserved_until=now()-interval '1 hour' WHERE id='${id(1)}'`);
    await db.query(`INSERT INTO public.orders(id,listing_id,buyer_id,seller_id,status)
      VALUES('${id(1002)}','${id(1)}','${seller}','${seller}','payment_pending')`);
    assert.equal(await one(reserve(1, 1002), "reserved"), false,
      "An expired timer cannot replace a different buyer's unsettled checkout, even without a payment row");
    assert.equal(await one(`SELECT reserved_order_id FROM public.listings WHERE id='${id(1)}'`, "reserved_order_id"), id(1001));
    await db.query(`UPDATE public.orders SET status='cancelled' WHERE id='${id(1002)}'`);
    assert.equal(await one(reserve(1, 1001), "reserved"), false,
      "Even a cancelled legacy competitor without a payment row might have received Till instructions");
    await db.query(`INSERT INTO public.payments(order_id,status) VALUES('${id(1002)}','pending')`).then(
      () => { throw new Error("A late payment intent should never insert for a cancelled order"); },
      (e) => assert.match(String(e), /requires an order still awaiting payment/)
    );
    await db.query(`INSERT INTO public.payments(order_id,status) VALUES('${id(1001)}','pending')`);
    await db.query(`UPDATE public.listings SET reserved_order_id=NULL, reserved_until=NULL WHERE id='${id(1)}'`);
    assert.equal(await one(reserve(1, 1002), "reserved"), false, "Cancelled orders cannot claim a new reservation");
    await db.query(`UPDATE public.orders SET status='payment_pending' WHERE id='${id(1002)}'`);
    assert.equal(await one(reserve(1, 1002), "reserved"), false,
      "Cleared hold and another buyer's pending payment are still not proof the listing is free");
    await assert.rejects(db.query(`INSERT INTO public.payments(order_id,status)
      VALUES('${id(1002)}','pending')`), /requires its own active listing reservation/,
      "An old app cannot initiate STK without its own protected hold");
    assert.equal(await one(reserve(2, 1002), "reserved"), false,
      "A payment order cannot reserve a different listing");
    assert.equal(await one(reserve(2, 1003), "reserved"), true);

    await assert.rejects(db.query(`UPDATE public.orders SET status='escrow_locked' WHERE id='${id(1001)}'`),
      /reservation no longer belongs/, "Late callbacks cannot lock an order that lost its reservation");
    await db.query(`INSERT INTO public.payments(order_id,status) VALUES('${id(1003)}','pending')`);
    await assert.rejects(db.query(`INSERT INTO public.payments(order_id,status)
      VALUES('${id(1003)}','pending')`), /no second payment intent/,
      "An STK request and Manual Till attempt cannot both be active for one order");
    // Model a historical pre-provider failure alongside the real attempt:
    // both rows existed BEFORE this new insert trigger in the live database.
    await db.exec(`ALTER TABLE public.payments DISABLE TRIGGER trg_guard_new_payment_order_status;
      INSERT INTO public.payments(order_id,status,result_desc)
        VALUES('${id(1003)}','failed','Provider request was not started.');
      ALTER TABLE public.payments ENABLE TRIGGER trg_guard_new_payment_order_status;`);
    await db.query(`UPDATE public.orders SET status='escrow_locked' WHERE id='${id(1003)}'`);
    assert.equal(await one(`SELECT status FROM public.orders WHERE id='${id(1003)}'`, "status"), "escrow_locked",
      "One real attempt and a proven pre-provider failure remain valid");
    assert.equal(await one(reserve(4, 1005), "reserved"), true);
    await assert.rejects(db.query(`UPDATE public.orders SET status='escrow_locked' WHERE id='${id(1005)}'`),
      /Multiple or missing payment attempts/, "An order without a payment row cannot settle");
    await db.query(`INSERT INTO public.payments(order_id,status,checkout_request_id)
      VALUES('${id(1005)}','failed','CHK-OLDER')`);
    await assert.rejects(db.query(`INSERT INTO public.payments(order_id,status,checkout_request_id)
      VALUES('${id(1005)}','pending','CHK-NEWER')`), /no second payment intent/,
      "The new write guard cannot ignore a failed callback with a real provider ID");
    // Pre-existing duplicates still exist after migration and must not settle.
    await db.exec(`ALTER TABLE public.payments DISABLE TRIGGER trg_guard_new_payment_order_status;
      INSERT INTO public.payments(order_id,status,checkout_request_id)
        VALUES('${id(1005)}','pending','CHK-NEWER');
      ALTER TABLE public.payments ENABLE TRIGGER trg_guard_new_payment_order_status;`);
    await assert.rejects(db.query(`UPDATE public.orders SET status='escrow_locked' WHERE id='${id(1005)}'`),
      /Multiple or missing payment attempts/,
      "A late successful callback from either provider attempt must not silently select a winner");
    await db.query(`UPDATE public.orders SET order_type='swap' WHERE id='${id(1004)}'`);
    assert.equal(await one(reserve(3, 1004), "reserved"), false,
      "A swap top-up needs an atomic dual-listing reservation, not a purchase hold");
    await assert.rejects(db.query(`INSERT INTO public.payments(order_id,status)
      VALUES('${id(1004)}','pending')`), /Swap top-up payment intents are paused/,
      "An old app cannot start another swap provider request");
    await assert.rejects(db.query(`UPDATE public.orders SET status='escrow_locked' WHERE id='${id(1004)}'`),
      /atomic dual-listing settlement/,
      "Even a late callback from an old swap STK push cannot fund only the seller's side");

    await db.exec(`INSERT INTO public.listings(id,seller_id,status,reserved_order_id)
      VALUES('${id(5)}','${seller}','published','${id(1006)}');
      INSERT INTO public.orders(id,order_number,listing_id,buyer_id,seller_id,status)
      VALUES('${id(1006)}','EFM-TEST-LEGACY','${id(5)}','${buyer}','${seller}','payment_pending');`);
    assert.equal(await one(legacyReserve(5, 1006), "reserved"), false,
      "Old app instances cannot expose Till details on a new legacy order");
    assert.equal(await one(reserve(5, 1006), "reserved"), false,
      "A legacy order cannot claim a v2 reservation");
    await assert.rejects(db.query(`INSERT INTO public.payments(order_id,status,checkout_request_id)
      VALUES('${id(1006)}','pending','STK-FROM-OLD-APP')`),
      /Legacy checkout cannot start a new provider payment/);
    await db.query(`INSERT INTO public.payments(order_id,status,checkout_request_id,merchant_request_id,raw_callback)
      VALUES('${id(1006)}','pending','MANUAL-CLAIM-EFM-TEST-LEGACY','MANUAL-CLAIM-EFM-TEST-LEGACY',
        '{"verification_state":"awaiting_statement_reconciliation","buyer_submitted_receipt":"UJI9EA6SM1","submitted_by":"${buyer}"}'::jsonb)`);
    await assert.rejects(db.query(`INSERT INTO public.payments(order_id,status,checkout_request_id)
      VALUES('${id(1006)}','pending','STK-AFTER-CLAIM')`), /no second payment intent/,
      "A receipt claim cannot be turned into a second provider prompt");
    await assert.rejects(db.query(`UPDATE public.orders SET status='escrow_locked' WHERE id='${id(1006)}'`),
      /Legacy checkout may have an unrecorded Till transfer/,
      "A legacy order's single recorded row cannot prove no offline transfer occurred");
  } finally {
    await db.close();
  }
});

test("real marketplace settlement SQL cooperates with v2 guards and rolls back on ambiguity", async () => {
  // Extract the actual repository settlement RPC and the already-applied
  // reservation-clear trigger. This still uses a SYNTHETIC PGlite schema;
  // it is not a rehearsal against the live database or provider.
  const liveGuardrails = fs.readFileSync(path.join(process.cwd(),
    "supabase/migrations/20261110_p0_mpesa_settlement_guardrails.sql"), "utf8");
  const settlementStart = liveGuardrails.indexOf(
    "CREATE OR REPLACE FUNCTION public.settle_mpesa_marketplace_payment(");
  const settlementEnd = liveGuardrails.indexOf("\n$$;", settlementStart);
  assert.ok(settlementStart > 0 && settlementEnd > settlementStart);
  const settlementRpc = liveGuardrails.slice(settlementStart, settlementEnd + 4);
  const reservationMigration = fs.readFileSync(path.join(process.cwd(),
    "supabase/migrations/20261117180000_trust_and_safety_foundation.sql"), "utf8");
  const syncStart = reservationMigration.indexOf("create or replace function public.sync_listing_reservation()");
  const syncEnd = reservationMigration.indexOf("\n\n-- These SECURITY DEFINER", syncStart);
  assert.ok(syncStart > 0 && syncEnd > syncStart);

  const db = new PGlite();
  const one = async (sql: string, key: string) => ((await db.query(sql)).rows[0] as Record<string, any>)[key];
  const pay = (payment: number, receipt: string, transaction: string) =>
    `SELECT public.settle_mpesa_marketplace_payment('${id(payment)}','${receipt}',2000,
       'unifiedpay','provider_status_query','${transaction}',now(),'{}'::jsonb) AS result`;
  try {
    await db.exec(schema);
    await db.exec(fs.readFileSync(path.join(process.cwd(),
      "supabase/migrations/20261202114315_safe_scheduled_decisions.sql"), "utf8"));
    await db.exec(settlementRpc);
    await db.exec(reservationMigration.slice(syncStart, syncEnd));
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    await db.exec(`INSERT INTO public.profiles(id) VALUES('${seller}');
      INSERT INTO public.listings(id,seller_id,status,reserved_order_id)
        VALUES('${id(61)}','${seller}','published','${id(1061)}');
      INSERT INTO public.orders(id,order_number,listing_id,buyer_id,seller_id,status,checkout_protocol_version)
        VALUES('${id(1061)}','EFM-TEST-61','${id(61)}','${buyer}','${seller}','payment_pending',2);
      INSERT INTO public.escrow_accounts(order_id,buyer_id,seller_id,escrow_state)
        VALUES('${id(1061)}','${buyer}','${seller}','pending');
      INSERT INTO public.payments(id,order_id,status,checkout_request_id,merchant_request_id)
        VALUES('${id(2061)}','${id(1061)}','pending','STK-61','MER-61');`);
    const settled = await one(pay(2061, "UJI9EA6SM1", "STK-61"), "result") as Record<string, any>;
    assert.equal(settled.success, true);
    assert.equal(settled.already_settled, false);
    assert.equal(await one(`SELECT status FROM public.orders WHERE id='${id(1061)}'`, "status"), "escrow_locked");
    assert.equal(await one(`SELECT escrow_state FROM public.escrow_accounts WHERE order_id='${id(1061)}'`, "escrow_state"), "waiting_for_seller");
    assert.equal(await one(`SELECT status FROM public.listings WHERE id='${id(61)}'`, "status"), "in_escrow");
    assert.equal(await one(`SELECT reserved_order_id FROM public.listings WHERE id='${id(61)}'`, "reserved_order_id"), null,
      "The already-applied AFTER order-status trigger clears a hold only after the new BEFORE check");
    assert.equal(Number(await one(`SELECT escrow_balance FROM public.profiles WHERE id='${seller}'`, "escrow_balance")), 1900);
    assert.equal((await one(pay(2061, "UJI9EA6SM1", "STK-61"), "result") as Record<string, any>).already_settled, true,
      "Idempotent callback must not credit the seller ledger again");

    await db.exec(`INSERT INTO public.listings(id,seller_id,status,reserved_order_id)
        VALUES('${id(62)}','${seller}','published','${id(1062)}');
      INSERT INTO public.orders(id,order_number,listing_id,buyer_id,seller_id,status,checkout_protocol_version)
        VALUES('${id(1062)}','EFM-TEST-62','${id(62)}','${buyer}','${seller}','payment_pending',2);
      INSERT INTO public.escrow_accounts(order_id,buyer_id,seller_id,escrow_state)
        VALUES('${id(1062)}','${buyer}','${seller}','pending');
      INSERT INTO public.payments(id,order_id,status,checkout_request_id)
        VALUES('${id(2062)}','${id(1062)}','failed','STK-OLDER');
      -- Simulate a second row that existed before the new insert guard.
      ALTER TABLE public.payments DISABLE TRIGGER trg_guard_new_payment_order_status;
      INSERT INTO public.payments(id,order_id,status,checkout_request_id)
        VALUES('${id(2063)}','${id(1062)}','pending','STK-NEWER');
      ALTER TABLE public.payments ENABLE TRIGGER trg_guard_new_payment_order_status;`);
    await assert.rejects(db.query(pay(2062, "UJI9EA6SM2", "STK-OLDER")),
      /Multiple or missing payment attempts/);
    assert.equal(await one(`SELECT status FROM public.payments WHERE id='${id(2062)}'`, "status"), "failed",
      "The provider success must not partly overwrite a failed historical attempt");
    assert.equal(await one("SELECT count(*)::int AS n FROM public.mpesa_settlement_receipts", "n"), 1,
      "The second receipt claim must roll back with the order and listing");
    assert.equal(await one(`SELECT status FROM public.orders WHERE id='${id(1062)}'`, "status"), "payment_pending");
    assert.equal(await one(`SELECT status FROM public.listings WHERE id='${id(62)}'`, "status"), "published");
    assert.equal(Number(await one(`SELECT escrow_balance FROM public.profiles WHERE id='${seller}'`, "escrow_balance")), 1900);

    await db.exec(`INSERT INTO public.listings(id,seller_id,status,reserved_order_id)
        VALUES('${id(63)}','${seller}','published','${id(1063)}');
      INSERT INTO public.orders(id,order_number,listing_id,buyer_id,seller_id,status,checkout_protocol_version)
        VALUES('${id(1063)}','EFM-TEST-63','${id(63)}','${buyer}','${seller}','payment_pending',2);
      INSERT INTO public.escrow_accounts(order_id,buyer_id,seller_id,escrow_state)
        VALUES('${id(1063)}','${buyer}','${seller}','pending');
      INSERT INTO public.payments(id,order_id,status,checkout_request_id)
        VALUES('${id(2064)}','${id(1063)}','pending','STK-63');
      UPDATE public.listings SET reserved_order_id=NULL WHERE id='${id(63)}';`);
    await assert.rejects(db.query(pay(2064, "UJI9EA6SM3", "STK-63")),
      /reservation no longer belongs/);
    assert.equal(await one(`SELECT status FROM public.payments WHERE id='${id(2064)}'`, "status"), "pending");
    assert.equal(await one("SELECT count(*)::int AS n FROM public.mpesa_settlement_receipts", "n"), 1);

    await db.exec(`INSERT INTO public.listings(id,seller_id,status,reserved_order_id)
        VALUES('${id(64)}','${seller}','published','${id(1064)}');
      INSERT INTO public.orders(id,order_number,listing_id,buyer_id,seller_id,status)
        VALUES('${id(1064)}','EFM-TEST-LEGACY','${id(64)}','${buyer}','${seller}','payment_pending');
      INSERT INTO public.escrow_accounts(order_id,buyer_id,seller_id,escrow_state)
        VALUES('${id(1064)}','${buyer}','${seller}','pending');
      ALTER TABLE public.payments DISABLE TRIGGER trg_guard_new_payment_order_status;
      INSERT INTO public.payments(id,order_id,status,checkout_request_id)
        VALUES('${id(2065)}','${id(1064)}','pending','STK-LEGACY');
      ALTER TABLE public.payments ENABLE TRIGGER trg_guard_new_payment_order_status;`);
    await assert.rejects(db.query(pay(2065, "UJI9EA6SM4", "STK-LEGACY")),
      /Legacy checkout may have an unrecorded Till transfer/);
    assert.equal(await one(`SELECT status FROM public.payments WHERE id='${id(2065)}'`, "status"), "pending");
    assert.equal(await one("SELECT count(*)::int AS n FROM public.mpesa_settlement_receipts", "n"), 1);
  } finally {
    await db.close();
  }
});

test("reopened payout RPCs reserve, review and settle atomically while in-flight reserves stay protected", async () => {
  const reviewMigration = fs.readFileSync(path.join(process.cwd(),
    "supabase/migrations/20261114184512_secure_money_action_rpcs.sql"), "utf8");
  const requestMigration = fs.readFileSync(path.join(process.cwd(),
    "supabase/migrations/20261130180000_audit_security_and_integrity_fixes.sql"), "utf8");
  const callbackMigration = fs.readFileSync(path.join(process.cwd(),
    "supabase/migrations/20261117_b2c_payout_reconciliation.sql"), "utf8");
  const extract = (sql: string, name: string) => {
    const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    const end = sql.indexOf("\n$function$;", start);
    assert.ok(start > 0 && end > start, `${name} exists in the already-applied migrations`);
    return sql.slice(start, end + "\n$function$;".length);
  };
  const db = new PGlite();
  const one = async (sql: string, key: string) => ((await db.query(sql)).rows[0] as Record<string, any>)[key];
  const review = (status: string, withdrawal = 3001) => `SELECT public.review_seller_withdrawal(
    '${id(withdrawal)}','${status}','${id(901)}',NULL) AS result`;
  const finalize = (outcome: string, receipt: string | null = null, conversation = "CONV-1") =>
    `SELECT public.finalize_b2c_payout('${id(3001)}','${outcome}',
       '${conversation}','ORIGIN-1',${receipt ? `'${receipt}'` : "NULL"},'provider result') AS result`;
  const balance = () => one(`SELECT available_balance FROM public.profiles WHERE id='${seller}'`, "available_balance").then(Number);
  try {
    await db.exec(schema);
    // A processing row predates the migration: a B2C call that may still complete.
    await db.exec(`INSERT INTO public.profiles(id,available_balance) VALUES('${seller}',4000);
      INSERT INTO public.seller_withdrawals(id,seller_id,amount,phone_number,status,b2c_conversation_id,b2c_originator_conversation_id)
      VALUES('${id(3001)}','${seller}',1000,'254712345678','processing','CONV-1','ORIGIN-1');`);
    await db.exec(fs.readFileSync(path.join(process.cwd(),
      "supabase/migrations/20261202114315_safe_scheduled_decisions.sql"), "utf8"));
    await db.exec(fs.readFileSync(path.join(process.cwd(),
      "supabase/migrations/20261204120000_reopen_guarded_money_flows.sql"), "utf8"));
    await db.exec(extract(reviewMigration, "review_seller_withdrawal"));
    await db.exec(extract(callbackMigration, "finalize_b2c_payout"));
    await db.exec(extract(requestMigration, "request_seller_withdrawal"));
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");

    // A new request reserves the balance atomically; a raw insert cannot.
    const req = await one(`SELECT public.request_seller_withdrawal('${seller}',1000,'254712345678','fresh-request') AS result`, "result") as Record<string, any>;
    assert.equal(req.status, "pending");
    assert.equal(await balance(), 3000, "The request RPC debits the available balance");
    await assert.rejects(db.query(`INSERT INTO public.seller_withdrawals(seller_id,amount,phone_number,status,request_key)
      VALUES('${seller}',50,'254712345678','pending','raw-insert')`), /atomically reserved/);
    assert.equal(await balance(), 3000, "A refused raw insert never reserves funds");

    // Rejecting a never-dispatched pending request restores the reserve.
    const rej = await one(`SELECT public.review_seller_withdrawal('${req.id}','rejected','${id(901)}','changed mind') AS result`, "result") as Record<string, any>;
    assert.equal(rej.balance_restored, true);
    assert.equal(await balance(), 4000);

    // Manual completion is atomic and requires a real M-Pesa reference.
    const req2 = await one(`SELECT public.request_seller_withdrawal('${seller}',1500,'254712345678','manual-request') AS result`, "result") as Record<string, any>;
    await assert.rejects(db.query(`SELECT public.complete_seller_withdrawal_manual('${req2.id}','${id(901)}','AB',NULL)`), /4-64 characters/);
    const man = await one(`SELECT public.complete_seller_withdrawal_manual('${req2.id}','${id(901)}','tke7st0002',NULL) AS result`, "result") as Record<string, any>;
    assert.equal(man.status, "completed");
    assert.equal(await one(`SELECT b2c_transaction_id FROM public.seller_withdrawals WHERE id='${req2.id}'`, "b2c_transaction_id"), "TKE7ST0002");
    assert.equal(await balance(), 2500, "Manual completion records proof without restoring the reserve");

    // The in-flight processing row cannot be rejected, reverted, or restored on an
    // ambiguous failure; only a correlated provider success settles it.
    await assert.rejects(db.query(review("rejected")), /never-dispatched pending/);
    await assert.rejects(db.query(`UPDATE public.seller_withdrawals SET status='pending' WHERE id='${id(3001)}'`), /Unsupported withdrawal status transition/);
    await assert.rejects(db.query(finalize("failed")), /never-dispatched pending/);
    await assert.rejects(db.query(finalize("success")), /real M-Pesa transaction id/);
    assert.equal(await one(`SELECT status FROM public.seller_withdrawals WHERE id='${id(3001)}'`, "status"), "processing");
    assert.equal(await balance(), 2500, "No ambiguous outcome restored reserved funds");
    const confirmed = await one(finalize("success", "TKE7ST0001"), "result") as Record<string, any>;
    assert.equal(confirmed.status, "completed");
    assert.equal((await one(finalize("success", "TKE7ST0001"), "result") as Record<string, any>).changed, false);
    await assert.rejects(db.query(`UPDATE public.seller_withdrawals SET b2c_conversation_id='DIFFERENT' WHERE id='${id(3001)}'`),
      /provider identifiers cannot be replaced/);
    assert.equal(await balance(), 2500);
  } finally {
    await db.close();
  }
});

test("atomic purchase preparation validates current offer and fee; failed or contested checkouts leave no orphan", async () => {
  const db = new PGlite();
  const one = async (sql: string, key: string) => ((await db.query(sql)).rows[0] as Record<string, any>)[key];
  const prepare = (listing: number, number: number, amount = 2000, fee = 100, offer: number | null = null,
    phone = "254712345678", actor = buyer) => `SELECT public.create_protected_purchase_order_v2(
      '${id(listing)}','${actor}','EFM-TEST-${number}',${amount},${fee},'${phone}',
      ${offer === null ? "NULL" : `'${id(offer)}'`},30) AS order_id`;
  try {
    await db.exec(schema);
    await db.exec(fs.readFileSync(path.join(process.cwd(),
      "supabase/migrations/20261202114315_safe_scheduled_decisions.sql"), "utf8"));
    assert.equal(await one("SELECT has_function_privilege('authenticated', 'public.create_protected_purchase_order_v2(uuid,uuid,text,numeric,numeric,text,uuid,integer)', 'EXECUTE') AS allowed", "allowed"), false);
    await db.query("SELECT set_config('request.jwt.claim.role','authenticated',false)");
    await assert.rejects(db.query(prepare(50, 1)), /Service role required/);
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    await db.exec(`INSERT INTO public.listings(id,seller_id,status,price) VALUES
      ('${id(50)}','${seller}','published',2000),
      ('${id(51)}','${seller}','published',2000),
      ('${id(52)}','${seller}','published',2000),
      ('${id(53)}','${seller}','published',2000),
      ('${id(54)}','${seller}','published',2000);`);

    await assert.rejects(db.query(prepare(50, 2, 2000, 50)), /fee changed/);
    assert.equal(await one("SELECT count(*)::int AS n FROM public.orders", "n"), 0,
      "Wrong fee must not leave a pending order or a hold");
    assert.equal((await one(prepare(50, 3), "order_id"))?.length, 36);
    assert.equal(await one(`SELECT count(*)::int AS n FROM public.escrow_accounts`, "n"), 1,
      "The hold, pending order and escrow are prepared together");
    assert.equal(await one(prepare(50, 4, 2000, 100, null, "254712345678", seller), "order_id"), null,
      "No new order can displace an existing checkout even when hold ownership is stale");
    assert.equal(await one("SELECT count(*)::int AS n FROM public.orders", "n"), 1,
      "A losing checkout cannot insert a cancelled orphan that blocks the winner");
    await db.query(`UPDATE public.listings SET reserved_until=now()-interval '1 hour',
      reserved_order_id=NULL WHERE id='${id(50)}'`);
    assert.equal(await one(prepare(50, 5), "order_id"), null,
      "Neither an expired timer nor a cleared hold proves a prior Till payment was absent");
    await db.query(`UPDATE public.orders SET status='cancelled' WHERE listing_id='${id(50)}'`);
    assert.equal(await one(prepare(50, 6), "order_id"), null,
      "Cancelled pre-migration orders are still possible unrecorded transfers");

    await assert.rejects(db.query(prepare(51, 7, 1800, 90)), /Listing price changed/);
    await db.exec(`INSERT INTO public.listing_offers(id,listing_id,seller_id,buyer_id,status,
       offered_price,expires_at,note) VALUES
       ('${id(701)}','${id(51)}','${seller}','${buyer}','accepted',1800,
        now()+interval '3 hours','cash offer'),
       ('${id(702)}','${id(52)}','${seller}',NULL,'accepted',1800,
        now()+interval '3 hours','cash offer'),
       ('${id(703)}','${id(53)}','${seller}','${buyer}','accepted',1800,
        now()+interval '3 hours','[SWAP PROPOSAL] no cash purchase');
      UPDATE public.listing_offers SET buyer_phone='+254712345678' WHERE id='${id(702)}';`);
    assert.equal((await one(prepare(51, 8, 1800, 90, 701), "order_id"))?.length, 36);
    await assert.rejects(db.query(prepare(52, 9, 1800, 90, 702, "254722222222")), /phone does not match/);
    assert.equal((await one(prepare(52, 10, 1800, 90, 702), "order_id"))?.length, 36);
    await assert.rejects(db.query(prepare(53, 11, 1800, 90, 703)), /Accepted cash offer changed/,
      "No swap top-up can be converted to a purchase order");
    await assert.rejects(db.query(prepare(54, 12, 2000, 100, null, "254712345678", seller)), /Seller cannot purchase/);

    await db.query(`UPDATE public.system_settings SET value='7'::jsonb WHERE key='platform_fee_percent'`);
    await assert.rejects(db.query(prepare(54, 13)), /fee changed/,
      "A policy change between the page read and creation blocks the old fee");
    assert.equal(await one(`SELECT reserved_order_id FROM public.listings WHERE id='${id(54)}'`, "reserved_order_id"), null);
    await db.exec(`CREATE FUNCTION public.reject_test_escrow_insert() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'escrow insertion failed'; END $$;
      CREATE TRIGGER reject_test_escrow_insert BEFORE INSERT ON public.escrow_accounts
        FOR EACH ROW EXECUTE FUNCTION public.reject_test_escrow_insert();`);
    await assert.rejects(db.query(prepare(54, 14, 2000, 140)), /escrow insertion failed/);
    assert.equal(await one(`SELECT count(*)::int AS n FROM public.orders WHERE listing_id='${id(54)}'`, "n"), 0,
      "A failed escrow write rolls the pending order back too");
    assert.equal(await one(`SELECT reserved_order_id FROM public.listings WHERE id='${id(54)}'`, "reserved_order_id"), null);
  } finally {
    await db.close();
  }
});

test("escrow write-boundary rejects premature swap release and open-dispute release", async () => {
  const db = new PGlite();
  const swapOrder = id(1030);
  const fullLegacySwapOrder = id(1031);
  const purchaseOrder = id(1040);
  try {
    await db.exec(schema);
    // Two funded legacy swaps: one without a current vault, and one that was
    // already fully delivered/confirmed before this migration is installed.
    // The new trigger must not change old rows, but neither case may pay out.
    await db.exec(`INSERT INTO public.listings(id,seller_id,status) VALUES
        ('${id(30)}','${seller}','in_escrow'), ('${id(31)}','${buyer}','in_escrow'),
        ('${id(32)}','${seller}','in_escrow'), ('${id(33)}','${buyer}','in_escrow'),
        ('${id(40)}','${seller}','in_escrow');
      INSERT INTO public.orders(id,listing_id,swap_buyer_listing_id,buyer_id,seller_id,status,order_type)
        VALUES ('${swapOrder}','${id(30)}','${id(31)}','${buyer}','${seller}','seller_delivered','swap'),
               ('${fullLegacySwapOrder}','${id(32)}','${id(33)}','${buyer}','${seller}','seller_delivered','swap'),
               ('${purchaseOrder}','${id(40)}',NULL,'${buyer}','${seller}','seller_delivered','purchase');
      INSERT INTO public.escrow_accounts(order_id,buyer_id,seller_id,escrow_state,delivered_at)
        VALUES ('${swapOrder}','${buyer}','${seller}','seller_delivered',now()-interval '2 days'),
               ('${fullLegacySwapOrder}','${buyer}','${seller}','seller_delivered',now()-interval '2 days'),
               ('${purchaseOrder}','${buyer}','${seller}','seller_delivered',now()-interval '2 days');
      INSERT INTO public.account_deliveries(order_id,delivery_side) VALUES
        ('${fullLegacySwapOrder}','seller'), ('${fullLegacySwapOrder}','buyer');
      UPDATE public.escrow_accounts SET
        delivered_at=(SELECT delivered_at FROM public.account_deliveries WHERE order_id='${fullLegacySwapOrder}' AND delivery_side='seller'),
        swap_buyer_delivered_at=(SELECT delivered_at FROM public.account_deliveries WHERE order_id='${fullLegacySwapOrder}' AND delivery_side='buyer'),
        swap_seller_confirmed_at=now()+interval '1 second',
        swap_buyer_confirmed_at=now()+interval '1 second'
      WHERE order_id='${fullLegacySwapOrder}';`);
    await db.exec(fs.readFileSync(path.join(process.cwd(),
      "supabase/migrations/20261202114315_safe_scheduled_decisions.sql"), "utf8"));
    await db.exec(fs.readFileSync(path.join(process.cwd(),
      "supabase/migrations/20261204120000_reopen_guarded_money_flows.sql"), "utf8"));
    assert.equal(((await db.query("SELECT has_function_privilege('authenticated', 'public.guard_escrow_release_proof()', 'EXECUTE') AS allowed"))
      .rows[0] as Record<string, unknown>).allowed, false);
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");

    const setState = (order: string, status: string) => db.query(
      `UPDATE public.escrow_accounts SET escrow_state='${status}' WHERE order_id='${order}'`
    );
    await assert.rejects(setState(swapOrder, "recall_window"), /Swap payout is paused/,
      "No cash top-up releases while the second listing is not atomically settled");
    await assert.rejects(setState(swapOrder, "completed"), /Swap payout is paused/,
      "An operator's legacy full-release path has the same gate");
    await assert.rejects(db.query(`INSERT INTO public.account_deliveries(order_id,delivery_side)
      VALUES('${swapOrder}','seller')`), /vault replacement refused/,
      "No old app instance may add swap credentials after migration");
    await assert.rejects(db.query(`UPDATE public.account_deliveries SET delivered_at=now()
      WHERE order_id='${fullLegacySwapOrder}' AND delivery_side='buyer'`), /vault replacement refused/,
      "An existing swap vault is readable but cannot be replaced");
    await assert.rejects(setState(fullLegacySwapOrder, "recall_window"), /Swap payout is paused/,
      "Two prior vault deliveries and confirmations cannot substitute for a dual-listing settlement");
    await db.query(`INSERT INTO public.disputes(order_id,status) VALUES('${swapOrder}','open')`);
    await assert.rejects(setState(swapOrder, "recall_window"), /blocked by an open dispute/);
    await db.query(`UPDATE public.disputes SET status='resolved_seller_release' WHERE order_id='${swapOrder}'`);
    await assert.rejects(setState(swapOrder, "completed"), /Swap payout is paused/);
    await db.query(`UPDATE public.escrow_accounts SET escrow_state='disputed' WHERE order_id='${swapOrder}'`);
    await db.query(`UPDATE public.orders SET status='disputed' WHERE id='${swapOrder}'`);
    await assert.rejects(setState(swapOrder, "refund_pending"), /no protected purchase held reserve/,
      "Legacy swap top-ups cannot be labelled as a protected purchase refund");
    await assert.rejects(setState(purchaseOrder, "recall_window"), /Current seller delivery is required/,
      "A purchase order flag without a current vault handover must not credit the seller");
    await assert.rejects(setState(purchaseOrder, "completed"), /atomic recall-window release/,
      "The old full-release RPC must not bypass the 80/20 recall hold");
    await db.query(`INSERT INTO public.account_deliveries(order_id,delivery_side)
      VALUES('${purchaseOrder}','seller')`);
    await db.query(`UPDATE public.escrow_accounts SET delivered_at=
      (SELECT delivered_at FROM public.account_deliveries WHERE order_id='${purchaseOrder}' AND delivery_side='seller')
      WHERE order_id='${purchaseOrder}'`);
    await db.query(`INSERT INTO public.disputes(order_id,status) VALUES('${purchaseOrder}','open')`);
    await assert.rejects(setState(purchaseOrder, "recall_window"), /blocked by an open dispute/);
    await db.query(`UPDATE public.disputes SET status='resolved_seller_release' WHERE order_id='${purchaseOrder}'`);
    await db.query(`UPDATE public.orders SET status='buyer_reviewing' WHERE id='${purchaseOrder}'`);
    await assert.rejects(setState(purchaseOrder, "recall_window"), /Current seller delivery is required/,
      "A release must not treat mismatched order and escrow states as valid confirmation");
    await db.query(`UPDATE public.orders SET status='seller_delivered' WHERE id='${purchaseOrder}'`);
    await setState(purchaseOrder, "recall_window");
    assert.equal(((await db.query(`SELECT escrow_state FROM public.escrow_accounts
      WHERE order_id='${purchaseOrder}'`)).rows[0] as Record<string, unknown>).escrow_state, "recall_window",
      "Current seller delivery still allows an ordinary buyer confirmation");
    await db.query(`UPDATE public.orders SET status='recall_window' WHERE id='${purchaseOrder}'`);
    await db.query(`UPDATE public.escrow_accounts SET recall_deadline=now()+interval '7 days',
      held_amount=380, initial_release_amount=1520 WHERE order_id='${purchaseOrder}'`);
    await assert.rejects(setState(purchaseOrder, "completed"), /atomic recall-window release/,
      "An old scheduled/administrator remainder RPC must not release before the recall deadline");
    await db.query(`UPDATE public.escrow_accounts SET recall_deadline=now()-interval '1 day'
      WHERE order_id='${purchaseOrder}'`);
    await assert.rejects(setState(purchaseOrder, "completed"), /atomic recall-window release/,
      "Even an expired deadline alone does not prove a statement-checked final payout");
    await db.query(`UPDATE public.escrow_accounts SET escrow_state='disputed' WHERE order_id='${purchaseOrder}'`);
    await db.query(`UPDATE public.orders SET status='disputed' WHERE id='${purchaseOrder}'`);
    await assert.rejects(setState(purchaseOrder, "recall_window"), /Current seller delivery is required/,
      "A dispute dismissal cannot resume release by silently crediting the seller");
    await assert.rejects(setState(purchaseOrder, "completed"), /atomic recall-window release/,
      "A rejected recall claim cannot pay the seller through the legacy RPC");
    await db.query(`UPDATE public.escrow_accounts SET held_amount=0, initial_release_amount=1900,
      released_at=now(), completed_at=now() WHERE order_id='${purchaseOrder}'`);
    await assert.rejects(setState(purchaseOrder, "refund_pending"), /no protected purchase held reserve/,
      "A post-completion dispute cannot promise a refund out of already-released funds");
    await db.query(`UPDATE public.escrow_accounts SET held_amount=380, initial_release_amount=1520,
      released_at=NULL, completed_at=NULL WHERE order_id='${purchaseOrder}'`);
    await setState(purchaseOrder, "refund_pending");
    assert.equal(((await db.query(`SELECT escrow_state FROM public.escrow_accounts
      WHERE order_id='${purchaseOrder}'`)).rows[0] as Record<string, unknown>).escrow_state, "refund_pending",
      "A disputed purchase's positive 20% hold may still be parked for a verified manual refund");
    await assert.rejects(db.query(`UPDATE public.account_deliveries SET delivered_at=now()
      WHERE order_id='${purchaseOrder}' AND delivery_side='seller'`), /vault replacement refused/,
      "A late seller credential replacement cannot follow a purchase payout");
    await db.query(`UPDATE public.account_deliveries SET buyer_confirmed_at=now()
      WHERE order_id='${purchaseOrder}' AND delivery_side='seller'`);
    await db.query(`UPDATE public.orders SET status='completed' WHERE id='${fullLegacySwapOrder}'`);
    await assert.rejects(db.query(`UPDATE public.account_deliveries SET delivered_at=now()
      WHERE order_id='${fullLegacySwapOrder}' AND delivery_side='buyer'`), /vault replacement refused/,
      "A stale swap delivery must not change the vault after the order closes");

    // Reopened 2026-12-04: the atomic recall-window release is admitted once the
    // deadline has elapsed, the reserve is positive, no claim/dispute is open,
    // and the RPC's internal-ledger marker is set. A direct write without the
    // marker is still refused (asserted above).
    await db.exec(`INSERT INTO public.listings(id,seller_id,status) VALUES('${id(50)}','${seller}','in_escrow');
      INSERT INTO public.orders(id,order_number,listing_id,buyer_id,seller_id,status,order_type)
        VALUES('${id(60)}','EFM-60','${id(50)}','${buyer}','${seller}','recall_window','purchase');
      INSERT INTO public.escrow_accounts(order_id,buyer_id,seller_id,escrow_state,net_amount,held_amount,initial_release_amount,recall_deadline,delivered_at)
        VALUES('${id(60)}','${buyer}','${seller}','recall_window',1900,380,1520,now()-interval '1 day',now()-interval '3 days');`);
    await db.query("SELECT set_config('app.internal_ledger_op','true',false)");
    await setState(id(60), "completed");
    assert.equal(((await db.query(`SELECT escrow_state FROM public.escrow_accounts
      WHERE order_id='${id(60)}'`)).rows[0] as Record<string, unknown>).escrow_state, "completed",
      "The atomic remainder release completes a clean, expired recall window");
  } finally {
    await db.close();
  }
});

test("review claim is a once-only durable marker, including old duplicate logs", async () => {
  const db = new PGlite();
  const one = async (sql: string, key: string) => ((await db.query(sql)).rows[0] as Record<string, any>)[key];
  const claim = (n: number) => `SELECT public.claim_order_review_prompt('${id(n)}') AS claim_id`;
  try {
    await db.exec(schema);
    await db.exec(fs.readFileSync(path.join(process.cwd(),
      "supabase/migrations/20261202114315_safe_scheduled_decisions.sql"), "utf8"));
    await db.exec(`INSERT INTO public.listings(id,status) VALUES('${id(41)}','sold');
      INSERT INTO public.orders(id,listing_id,buyer_id,seller_id,status,updated_at) VALUES
      ('${id(42)}','${id(41)}','${buyer}','${seller}','completed',now()-interval '5 hours'),
      ('${id(43)}','${id(41)}','${buyer}','${seller}','recall_window',now()-interval '5 hours'),
      ('${id(44)}','${id(41)}','${buyer}','${seller}','completed',now()-interval '5 hours'),
      ('${id(45)}','${id(41)}','${buyer}','${seller}','seller_delivered',now()-interval '5 hours'),
      ('${id(46)}','${id(41)}','${buyer}','${seller}','completed',now());
      INSERT INTO public.reviews(order_id) VALUES('${id(43)}');
      INSERT INTO public.audit_logs(action,resource_type,resource_id)
        VALUES('ORDER_REVIEW_PROMPTED','orders','${id(44)}'),
              ('ORDER_REVIEW_PROMPTED','orders','${id(44)}');`);
    await db.query("SELECT set_config('request.jwt.claim.role','authenticated',false)");
    await assert.rejects(db.query(claim(42)), /Service role required/);
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    const marker = await one(claim(42), "claim_id");
    assert.match(marker, /^[0-9a-f-]{36}$/i);
    assert.equal(await one(claim(42), "claim_id"), null, "Overlapping cron runs cannot claim twice");
    assert.equal(await one(claim(43), "claim_id"), null, "Do not prompt an already rated buyer");
    assert.equal(await one(claim(44), "claim_id"), null, "Historical duplicate audit rows still suppress repeats");
    assert.equal(await one(claim(45), "claim_id"), null, "Do not prompt before confirmation");
    assert.equal(await one(claim(46), "claim_id"), null, "Do not prompt during the initial three hours");
    assert.equal(await one(`SELECT changes->>'state' AS state FROM public.audit_logs WHERE id='${marker}'`, "state"), "claimed");
    assert.equal(await one(`SELECT count(*)::int AS n FROM public.audit_logs WHERE resource_id='${id(42)}'`, "n"), 1);
  } finally {
    await db.close();
  }
});

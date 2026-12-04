import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const reserve = (user: number, friend: string, phone: string) => `SELECT public.prepare_tournament_mpesa_intent_v3('${id(1)}','${id(user)}','Player','${friend}','${phone}',500) AS result`;

test("v3 enables only atomic reservations and protects intents and seats from mutation", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth; CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.role', true) $$;
      CREATE TABLE tournaments(id uuid PRIMARY KEY, status text, entry_fee_kes numeric, max_players int, registered_count int DEFAULT 0, updated_at timestamptz DEFAULT now());
      CREATE TABLE profiles(id uuid PRIMARY KEY, is_suspended boolean DEFAULT false);
      CREATE TABLE tournament_participants(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tournament_id uuid, user_id uuid, gamer_tag text, friend_id text, phone_number text, payment_status text, payment_method text, amount_paid numeric, seed int, created_at timestamptz DEFAULT now());
      CREATE TABLE tournament_payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tournament_id uuid, user_id uuid, gamer_tag text, friend_id text, phone_number text, amount numeric, checkout_request_id text, merchant_request_id text, mpesa_receipt_number text, result_code int, result_desc text, status text DEFAULT 'pending', updated_at timestamptz DEFAULT now());
      CREATE TABLE tournament_runtime_state(record_type text, record_id text, tournament_id text, user_id text, phone_number text, payload jsonb, PRIMARY KEY(record_type,record_id));
      CREATE TABLE mpesa_settlement_receipts(receipt_number text PRIMARY KEY, source text, entity_id text, provider text, verification_method text, transaction_id text, amount numeric, verified_at timestamptz);
      INSERT INTO tournaments VALUES ('${id(1)}','registration_open',500,2,0,now());
      INSERT INTO profiles(id) VALUES ('${id(10)}'),('${id(11)}');`);
    for (const path of ["supabase/migrations/20261202114333_pause_ambiguous_tournament_payments.sql", "supabase/drafts/20261202212100_prepare_atomic_tournament_prompt.sql", "supabase/drafts/20261202212101_guarded_tournament_prompt_v3.sql"]) await db.exec(fs.readFileSync(path, "utf8"));
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    await assert.rejects(db.exec(`INSERT INTO tournament_payments(tournament_id,user_id,gamer_tag,friend_id,phone_number,amount,checkout_request_id,status) VALUES ('${id(1)}','${id(10)}','Player','A','254712345678',500,'${id(40)}','pending')`), /paused outside/);
    await assert.rejects(db.exec(`INSERT INTO tournament_runtime_state(record_type,record_id,tournament_id,payload) VALUES ('payment','old','${id(1)}','{}')`), /Shared tournament payment inserts are paused/);
    const result = (await db.query<{result:any}>(reserve(10,"A","254712345678"))).rows[0].result;
    const paymentId = result.payment.id;
    const participantId = result.participant_id;
    await assert.rejects(db.query(reserve(10,"B","254722345678")), /earlier entry or payment/);
    await assert.rejects(db.exec(`INSERT INTO tournament_participants(tournament_id,user_id,gamer_tag,friend_id,phone_number,payment_status,payment_method,amount_paid) VALUES ('${id(1)}','${id(11)}','Player','legacy','254722345678','pending','mpesa_till',0)`), /protected reservation/);
    await assert.rejects(db.exec(`INSERT INTO tournament_participants(tournament_id,user_id,gamer_tag,friend_id,phone_number,payment_status,payment_method,amount_paid) VALUES ('${id(1)}','${id(10)}','Player','different','254722345678','paid','wallet',500)`), /already registered/);
    await assert.rejects(db.exec(`UPDATE tournament_payments SET status='failed' WHERE id='${paymentId}'`), /require provider settlement/);
    await assert.rejects(db.exec(`UPDATE tournament_participants SET payment_status='paid' WHERE id='${participantId}'`), /requires provider settlement/);
    await assert.rejects(db.exec(`UPDATE tournament_payments SET amount=5 WHERE id='${paymentId}'`), /immutable/);
    await assert.rejects(db.exec(`DELETE FROM tournament_participants WHERE id='${participantId}'`), /cannot be deleted/);
    await db.exec(`UPDATE tournament_payments SET checkout_request_id='provider-1',merchant_request_id='merchant-1' WHERE id='${paymentId}'`);
    await assert.rejects(db.exec(`UPDATE tournament_payments SET checkout_request_id='provider-2' WHERE id='${paymentId}'`), /attached only once/);
    // Exercise the actual settlement function, with the later Paywave migration's
    // provider/evidence extension applied to its source, in this synthetic schema.
    const settlementSql = fs.readFileSync("supabase/migrations/20261110_p0_mpesa_settlement_guardrails.sql", "utf8");
    const start = settlementSql.indexOf("CREATE OR REPLACE FUNCTION public.settle_mpesa_tournament_payment(");
    const end = settlementSql.indexOf("\n$$;", start) + "\n$$;".length;
    assert.ok(start >= 0 && end > start);
    const actual = settlementSql.slice(start, end)
      .replace("p_provider NOT IN ('safaricom', 'unifiedpay')", "p_provider NOT IN ('safaricom', 'unifiedpay', 'paywave')")
      .replace("p_provider = 'unifiedpay' AND p_verification_method", "p_provider IN ('unifiedpay', 'paywave') AND p_verification_method");
    await db.exec(actual);
    const settle = `SELECT public.settle_mpesa_tournament_payment('${paymentId}','AB12345678',500,'paywave','provider_status_query','provider-1',now()) AS result`;
    const confirmed = (await db.query<{result:any}>(settle)).rows[0].result;
    assert.equal(confirmed.success, true);
    assert.equal(confirmed.participant.id, participantId);
    assert.equal(confirmed.participant.payment_status, "paid");
    assert.equal((await db.query<{status:string}>(`SELECT status FROM tournament_payments WHERE id='${paymentId}'`)).rows[0].status, "completed");
    assert.equal((await db.query<{result:any}>(settle)).rows[0].result.already_settled, true);
  } finally { await db.close(); }
});

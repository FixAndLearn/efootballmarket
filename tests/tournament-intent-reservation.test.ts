import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

// Synthetic PGlite only, NOT a production-schema rehearsal or provider test.
const pauseSql = fs.readFileSync("supabase/migrations/20261202114333_pause_ambiguous_tournament_payments.sql", "utf8");
const reservationSql = fs.readFileSync("supabase/drafts/20261202212100_prepare_atomic_tournament_prompt.sql", "utf8");
const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const prepare = (t: number, u: number, friend: string, phone = "254712345678", fee = 500) =>
  `SELECT public.prepare_tournament_mpesa_intent_v3('${id(t)}','${id(u)}','Player','${friend}','${phone}',${fee}) AS result`;

async function fixture() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.role', true) $$;
    CREATE TABLE tournaments (id uuid PRIMARY KEY, status text, entry_fee_kes numeric, max_players integer, registered_count integer DEFAULT 0, updated_at timestamptz DEFAULT now());
    CREATE TABLE profiles (id uuid PRIMARY KEY, is_suspended boolean DEFAULT false);
    CREATE TABLE tournament_participants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tournament_id uuid, user_id uuid, gamer_tag text, friend_id text, phone_number text, payment_status text, payment_method text, amount_paid numeric, seed int, created_at timestamptz DEFAULT now());
    CREATE TABLE tournament_payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tournament_id uuid, user_id uuid, gamer_tag text, friend_id text, phone_number text, amount numeric, checkout_request_id text, merchant_request_id text, status text DEFAULT 'pending', updated_at timestamptz DEFAULT now());
    CREATE TABLE tournament_runtime_state (record_type text, record_id text, tournament_id text, user_id text, phone_number text, payload jsonb, PRIMARY KEY(record_type,record_id));
    INSERT INTO tournaments VALUES ('${id(1)}','registration_open',500,2,0,now()), ('${id(2)}','registration_open',500,2,0,now()), ('${id(3)}','registration_open',500,1,0,now()), ('${id(4)}','registration_open',500,2,0,now());
    INSERT INTO profiles(id) VALUES ('${id(10)}'),('${id(11)}'),('${id(12)}'),('${id(13)}');
  `);
  await db.exec(pauseSql);
  await db.exec(reservationSql);
  return db;
}

test("atomic tournament reservation cannot bypass the existing production pause", async () => {
  const db = await fixture();
  try {
    await db.query("SELECT set_config('request.jwt.claim.role','authenticated',false)");
    await assert.rejects(db.query(prepare(1, 10, "One")), /Service role required/);
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    await assert.rejects(db.query(prepare(1, 10, "One")), /prompts are paused/);
    assert.equal((await db.query("SELECT * FROM tournament_participants")).rows.length, 0);
    assert.equal((await db.query("SELECT * FROM tournament_payments")).rows.length, 0);
    assert.equal((await db.query<{registered_count:number}>(`SELECT registered_count FROM tournaments WHERE id='${id(1)}'`)).rows[0].registered_count, 0);
    assert.equal((await db.query<{allowed:boolean}>("SELECT has_function_privilege('authenticated','public.prepare_tournament_mpesa_intent_v3(uuid,uuid,text,text,text,numeric)','execute') AS allowed")).rows[0].allowed, false);
  } finally { await db.close(); }
});

test("synthetic unpaused reservation holds the seat and refuses all repeat or conflicting attempts", async () => {
  const db = await fixture();
  try {
    // Only in this disposable fixture, to exercise the prepared function.
    // No application or production migration disables the actual pause.
    await db.exec("DROP TRIGGER trg_pause_new_tournament_mpesa_requests ON tournament_payments");
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    const res = await db.query<{result:any}>(prepare(1, 10, "FriendOne"));
    assert.match(res.rows[0].result.payment.checkout_request_id, /^[0-9a-f-]{36}$/);
    assert.equal(res.rows[0].result.payment.status, "pending");
    const seats = await db.query<{payment_status:string, amount_paid:string}>("SELECT payment_status, amount_paid FROM tournament_participants");
    assert.equal(seats.rows[0].payment_status, "pending");
    assert.equal(Number(seats.rows[0].amount_paid), 0);
    await assert.rejects(db.query(prepare(1, 10, "Another", "254722345678")), /earlier entry or payment/);
    await assert.rejects(db.query(prepare(1, 11, " friendone ", "254722345678")), /earlier entry or payment/);
    await assert.rejects(db.query(prepare(1, 11, "Other", "254712345678")), /earlier entry or payment/);
    await assert.rejects(db.exec(`INSERT INTO tournament_participants(tournament_id,user_id,gamer_tag,friend_id,phone_number,payment_status,payment_method,amount_paid) VALUES ('${id(1)}','${id(11)}','Other','OtherFriend','0712 345 678','paid','wallet',500)`), /prior tournament M-Pesa request/);

    assert.equal((await db.query("SELECT * FROM tournament_payments")).rows.length, 1);
    assert.equal((await db.query("SELECT * FROM tournament_participants")).rows.length, 1);
    await assert.rejects(db.query(`UPDATE tournaments SET status='closed' WHERE id='${id(1)}'`), /unresolved M-Pesa attempt/);
    await assert.rejects(db.query(`UPDATE tournaments SET entry_fee_kes=600 WHERE id='${id(1)}'`), /unresolved M-Pesa attempt/);
    await assert.rejects(db.query(`UPDATE tournaments SET max_players=1 WHERE id='${id(1)}'`), /unresolved M-Pesa attempt/);
    await db.query(prepare(3, 11, "Seat", "254722345678"));
    await assert.rejects(db.query(prepare(3, 12, "Seat2", "254733345678")), /Tournament is full/);
    await assert.rejects(db.query(prepare(2, 12, "WrongFee", "254733345678", 100)), /price or capacity changed/);
    // Model a pre-existing shared record; the live shared-insert pause remains enabled.
    await db.exec("DROP TRIGGER trg_pause_new_tournament_shared_payments ON tournament_runtime_state");
    await db.exec(`INSERT INTO tournament_runtime_state(record_type,record_id,tournament_id,user_id,payload) VALUES ('payment','legacy','${id(4)}','${id(13)}','{"friend_id":"legacy"}')`);
    await assert.rejects(db.query(prepare(4, 13, "Different", "254744345678")), /earlier entry or payment/);
    await assert.rejects(db.query(prepare(4, 12, "Different", "254733345678")), /payments without reserved seats/);
  } finally { await db.close(); }
});

test("incomplete or divergent shared tournament snapshots cannot free a seat", async () => {
  const db = await fixture();
  try {
    await db.exec("DROP TRIGGER trg_pause_new_tournament_mpesa_requests ON tournament_payments");
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    await db.exec(`INSERT INTO tournament_runtime_state(record_type,record_id,tournament_id,payload) VALUES ('tournament','${id(1)}','${id(1)}','{}')`);
    await assert.rejects(db.query(prepare(1, 10, "A")), /snapshot is incomplete/);
    await db.exec(`UPDATE tournament_runtime_state SET payload='{"participants":[{"id":"${id(99)}","friend_id":"ghost"}]}' WHERE record_type='tournament'`);
    await assert.rejects(db.query(prepare(1, 10, "A")), /snapshots disagree/);
    assert.equal((await db.query("SELECT * FROM tournament_payments")).rows.length, 0);
  } finally { await db.close(); }
});


test("competing synthetic reservation requests cannot both take the final seat", async () => {
  const db = await fixture();
  try {
    await db.exec("DROP TRIGGER trg_pause_new_tournament_mpesa_requests ON tournament_payments");
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    const results = await Promise.allSettled([
      db.query(prepare(3, 10, "FriendA", "254712345678")),
      db.query(prepare(3, 11, "FriendB", "254722345678")),
    ]);
    assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(results.filter(result => result.status === "rejected").length, 1);
    assert.equal((await db.query("SELECT * FROM tournament_payments WHERE tournament_id='" + id(3) + "'")).rows.length, 1);
    assert.equal((await db.query("SELECT * FROM tournament_participants WHERE tournament_id='" + id(3) + "'")).rows.length, 1);
    // PGlite serializes access to this connection; this is not a multi-session
    // PostgreSQL lock-contention test or production-schema rehearsal.
  } finally { await db.close(); }
});

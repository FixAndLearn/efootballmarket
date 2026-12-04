/* Optional integration test. Uses an explicitly supplied local Unix socket and
 * creates/drops a randomly named database. Never run against a real database. */
const { Client } = require('pg');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const socket = process.env.EFM_TEST_PG_SOCKET;
if (!socket || !socket.startsWith('/tmp/')) throw new Error('Set EFM_TEST_PG_SOCKET to a disposable local Unix socket under /tmp.');
const admin = new Client({ host: socket, database: 'postgres', user: process.env.EFM_TEST_PG_USER || process.env.USER });
const dbName = 'efm_financial_test_' + crypto.randomBytes(8).toString('hex');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const migration = n => { const path = `supabase/migrations/${n}.sql`; return fs.readFileSync(fs.existsSync(path) ? path : `supabase/drafts/${n}.sql`, 'utf8'); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const checkout = (listing, buyer, number) => `SELECT public.create_protected_purchase_order_v3('${id(listing)}','${id(buyer)}','EFM-TEST-${number}',2000,100,'254712345678',NULL,30) AS id`;
async function blocked(monitor, client) {
  const pid = client.processID;
  for (let i=0; i<100; i++) {
    const r = await monitor.query('SELECT cardinality(pg_blocking_pids($1)) > 0 AS blocked', [pid]);
    if (r.rows[0].blocked) return;
    await sleep(20);
  }
  throw new Error('Expected real lock contention did not occur');
}
async function main() {
  await admin.connect();
  const server = await admin.query('SELECT inet_server_addr() AS addr');
  assert.equal(server.rows[0].addr, null, 'Must connect over a local Unix socket');
  await admin.query(`CREATE DATABASE ${dbName}`);
  const clients = ['setup','one','two','monitor'].map(() => new Client({host: socket, database: dbName, user: process.env.EFM_TEST_PG_USER || process.env.USER}));
  try {
    await Promise.all(clients.map(c => c.connect()));
    const [db, one, two, monitor] = clients;
    let fixture = fs.readFileSync('tests/cron-safety-migration.test.ts','utf8').match(/const schema = `([\s\S]*?)`;/)[1];
    // Global roles are needed in the disposable test server only.
    for (const role of ['anon','authenticated','service_role']) {
      if (!(await db.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[role])).rowCount) await db.query(`CREATE ROLE ${role}`);
    }
    fixture = fixture.replace('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;', '');
    await db.query(fixture);
    await db.query(`INSERT INTO listings(id,seller_id,status) VALUES ('${id(1)}','${id(901)}','published'), ('${id(4)}','${id(901)}','published'), ('${id(5)}','${id(901)}','published');
      INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type) VALUES ('${id(2)}','${id(1)}','${id(900)}','${id(901)}','cancelled','purchase'), ('${id(6)}','${id(5)}','${id(900)}','${id(901)}','cancelled','purchase');
      INSERT INTO payments(id,order_id,status,amount,currency,checkout_request_id,merchant_request_id) VALUES ('${id(3)}','${id(2)}','pending',2000,'KES','provider-old','merchant-old');`);
    for (const n of ['20261202114315_safe_scheduled_decisions','20261202211954_record_listing_evidence','20261202212102_atomic_listing_clearance']) await db.query(migration(n));
    for (const c of [db,one,two]) await c.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    const observe = (source,outcome,payment,dates) => `SELECT public.record_listing_payment_observation('${id(1)}','${id(2)}',${payment ? `'${id(3)}'` : 'NULL'},'${id(902)}','${source}','${outcome}','case-12345',${dates ? "(now() AT TIME ZONE 'Africa/Nairobi')::date - 1,(now() AT TIME ZONE 'Africa/Nairobi')::date" : 'NULL,NULL'})`;
    await db.query(observe('customer_report','no_future_payment',false,false));
    await db.query(observe('merchant_statement','no_matching_credit',false,true));
    await db.query(observe('provider_record','final_cancellation_no_charge',true,false));
    await db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(1)}','${id(902)}')`);

    // A receipt commits while checkout waits for its payment lock. Checkout
    // must see the newly committed receipt rather than a stale SQL snapshot.
    await one.query('BEGIN');
    await one.query(`INSERT INTO mpesa_settlement_receipts(receipt_number,source,entity_id,provider,verification_method,transaction_id,amount,verified_at) VALUES ('FAKETEST01','marketplace','${id(3)}','legacy','legacy','testref',2000,now())`);
    const waitingCheckout = two.query(checkout(1,900,'1001'));
    await blocked(monitor,two);
    await one.query('COMMIT');
    const result = await waitingCheckout;
    assert.equal(result.rows[0].id,null,'new receipt must invalidate clearance after lock wait');
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM orders WHERE listing_id='${id(1)}'`)).rows[0].n,1);
    console.log('PASS: concurrent receipt invalidates waiting checkout');

    // Independent buyers race to create an order on a history-free listing.
    await one.query('BEGIN');
    const first = (await one.query(checkout(4,900,'2001'))).rows[0].id;
    assert.ok(first);
    const second = two.query(checkout(4,902,'2002'));
    await blocked(monitor,two);
    await one.query('COMMIT');
    assert.equal((await second).rows[0].id,null);
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM orders WHERE listing_id='${id(4)}'`)).rows[0].n,1);
    console.log('PASS: competing listing checkouts serialize');

    await db.query(`SELECT public.record_listing_payment_observation('${id(5)}','${id(6)}',NULL,'${id(902)}','customer_report','no_future_payment','case-12345',NULL,NULL)`);
    await db.query(`SELECT public.record_listing_payment_observation('${id(5)}','${id(6)}',NULL,'${id(902)}','merchant_statement','no_matching_credit','case-12345',(now() AT TIME ZONE 'Africa/Nairobi')::date - 1,(now() AT TIME ZONE 'Africa/Nairobi')::date)`);
    await db.query(`SELECT public.review_listing_checkout_clearance_v3('${id(5)}','${id(902)}')`);
    await one.query('BEGIN');
    await one.query(`SELECT public.record_listing_payment_observation('${id(5)}','${id(6)}',NULL,'${id(902)}','customer_report','unknown','case-12345',NULL,NULL)`);
    const waitingEvidence = two.query(checkout(5,900,'3001'));
    await blocked(monitor,two); await one.query('COMMIT');
    assert.equal((await waitingEvidence).rows[0].id,null);
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM orders WHERE listing_id='${id(5)}'`)).rows[0].n,1);
    console.log('PASS: new contradictory observation invalidates waiting checkout');

    // Tournament migrations use a separate synthetic fixture with the actual
    // v3 reservation/guards and two independent database sessions.
    await db.query(`CREATE TABLE tournaments (id uuid PRIMARY KEY, status text, entry_fee_kes numeric, max_players integer, registered_count integer DEFAULT 0, updated_at timestamptz DEFAULT now());
      CREATE TABLE tournament_participants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tournament_id uuid, user_id uuid, gamer_tag text, friend_id text, phone_number text, payment_status text, payment_method text, amount_paid numeric, seed int, created_at timestamptz DEFAULT now());
      CREATE TABLE tournament_payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tournament_id uuid, user_id uuid, gamer_tag text, friend_id text, phone_number text, amount numeric, checkout_request_id text, merchant_request_id text, status text DEFAULT 'pending', updated_at timestamptz DEFAULT now());
      CREATE TABLE tournament_runtime_state (record_type text, record_id text, tournament_id text, user_id text, phone_number text, payload jsonb, PRIMARY KEY(record_type,record_id));
      INSERT INTO tournaments VALUES ('${id(10)}','registration_open',500,1,0,now());
      INSERT INTO profiles(id) VALUES ('${id(20)}'),('${id(21)}');`);
    for (const n of ['20261202114333_pause_ambiguous_tournament_payments','20261202212100_prepare_atomic_tournament_prompt','20261202212101_guarded_tournament_prompt_v3']) await db.query(migration(n));
    const prepare = (u, friend, phone) => `SELECT public.prepare_tournament_mpesa_intent_v3('${id(10)}','${id(u)}','Player','${friend}','${phone}',500) AS result`;
    await one.query('BEGIN');
    assert.ok((await one.query(prepare(20,'FriendA','254712345678'))).rows[0].result.payment.id);
    const losingSeat = two.query(prepare(21,'FriendB','254722345678')).then(x => ({ok:true,x}), e => ({ok:false,e}));
    await blocked(monitor,two);
    await one.query('COMMIT');
    const seat = await losingSeat;
    assert.equal(seat.ok,false); assert.match(seat.e.message,/Tournament is full/);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM tournament_payments')).rows[0].n,1);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM tournament_participants')).rows[0].n,1);
    console.log('PASS: concurrent tournament final-seat requests serialize');

    // Simulate an overlapping old app inserting a paid wallet participant
    // while the v3 reservation holds the tournament parent row lock.
    await db.query(`INSERT INTO tournaments VALUES ('${id(11)}','registration_open',500,1,0,now());
      INSERT INTO profiles(id) VALUES ('${id(22)}'),('${id(23)}');`);
    await one.query('BEGIN');
    await one.query(`SELECT public.prepare_tournament_mpesa_intent_v3('${id(11)}','${id(22)}','Player','FriendC','254733345678',500)`);
    const legacy = two.query(`INSERT INTO tournament_participants(tournament_id,user_id,gamer_tag,friend_id,phone_number,payment_status,payment_method,amount_paid)
      VALUES ('${id(11)}','${id(23)}','Player','FriendD','254744345678','paid','wallet',500)`).then(x => ({ok:true,x}), e => ({ok:false,e}));
    await blocked(monitor,two); await one.query('COMMIT');
    const legacyResult = await legacy;
    assert.equal(legacyResult.ok,false); assert.match(legacyResult.e.message,/Tournament is full/);
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM tournament_participants WHERE tournament_id='${id(11)}'`)).rows[0].n,1);
    console.log('PASS: overlapping legacy seat insert cannot oversell');

    await db.query(migration('20261202212019_unlinked_callback_inbox'));
    const paymentId = (await db.query(`SELECT id FROM tournament_payments WHERE tournament_id='${id(10)}'`)).rows[0].id;
    await one.query('BEGIN');
    await one.query(`UPDATE tournament_payments SET checkout_request_id='CHK-RACE',merchant_request_id='MER-RACE' WHERE id='${paymentId}'`);
    const event = (await two.query("SELECT public.record_unlinked_mpesa_callback('paywave','CHK-RACE','MER-RACE',true) AS id")).rows[0].id;
    assert.ok(event);
    // An early event is durable even before the provider-reference link commits.
    assert.notEqual((await db.query(`SELECT checkout_request_id FROM tournament_payments WHERE id='${paymentId}'`)).rows[0].checkout_request_id,'CHK-RACE');
    await one.query('COMMIT');
    assert.equal((await db.query(`SELECT checkout_request_id FROM tournament_payments WHERE id='${paymentId}'`)).rows[0].checkout_request_id,'CHK-RACE');
    assert.equal((await db.query('SELECT count(*)::int AS n FROM unlinked_mpesa_callback_inbox')).rows[0].n,1);
    await one.query('BEGIN');
    const firstEvent = (await one.query("SELECT public.record_unlinked_mpesa_callback('paywave','CHK-DUP','MER-DUP',true) AS id")).rows[0].id;
    const duplicate = two.query("SELECT public.record_unlinked_mpesa_callback('paywave','CHK-DUP','MER-DUP',true) AS id");
    await blocked(monitor,two);
    await one.query('COMMIT');
    assert.equal((await duplicate).rows[0].id, firstEvent);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM unlinked_mpesa_callback_inbox WHERE checkout_request_id='CHK-DUP'")).rows[0].n,1);
    console.log('PASS: early callback references persist and concurrent duplicates deduplicate');
  } finally {
    await Promise.allSettled(clients.map(c => c.end()));
    await admin.query(`DROP DATABASE ${dbName} WITH (FORCE)`);
    await admin.end();
  }
}
main().catch(error => { console.error(error); process.exitCode=1; });

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

// A proven pre-provider failure (failed, no provider IDs, the exact not-started
// description, empty callback) must not block a fresh STK intent. Before the fix
// the insert guard refused ANY second row, so a buyer whose first attempt failed
// before reaching M-Pesa could never get another prompt. The settlement guard
// already used this exact predicate; the insert guard now matches it.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const seller = id(901), buyer = id(900);
const schema = fs.readFileSync("tests/cron-safety-migration.test.ts", "utf8").match(/const schema = `([\s\S]*?)`;/)?.[1];

async function seed(db: PGlite, withFix: boolean) {
  assert.ok(schema);
  await db.exec(schema);
  await db.exec(fs.readFileSync("supabase/migrations/20261202114315_safe_scheduled_decisions.sql", "utf8"));
  await db.exec(fs.readFileSync("supabase/migrations/20261204150000_reopen_resolved_listing_checkout.sql", "utf8"));
  if (withFix) {
    await db.exec(fs.readFileSync("supabase/migrations/20261205080000_retry_after_proven_pre_provider_failure.sql", "utf8"));
  }
  await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
}

const newListing = (db: PGlite, n: number) =>
  db.query(`INSERT INTO listings(id,seller_id,status,price,currency) VALUES ('${id(n)}','${seller}','published',2000,'KES')`);

const createOrder = async (db: PGlite, n: number) => {
  const res = await db.query<{ id: string | null }>(
    `SELECT public.create_protected_purchase_order_v2('${id(n)}','${buyer}','EFM-TEST-${1000 + n}',2000,100,'254712345678',NULL,30) AS id`
  );
  const orderId = res.rows[0].id;
  assert.ok(orderId, "protected order must be created");
  return orderId as string;
};

// Mimic the service's durable intent insert (the guard is what we exercise).
const insertIntent = (db: PGlite, orderId: string, cols: Record<string, string> = {}) => {
  const base: Record<string, string> = {
    order_id: `'${orderId}'`, status: "'pending'", payment_method: "'mpesa'",
    amount: "2000", currency: "'KES'",
  };
  const merged = { ...base, ...cols };
  const keys = Object.keys(merged).join(",");
  const vals = Object.values(merged).join(",");
  return db.query(`INSERT INTO payments(${keys}) VALUES (${vals})`);
};

const markProvenPreProviderFailure = (db: PGlite, orderId: string) =>
  db.query(`UPDATE payments SET status='failed', result_desc='Provider request was not started.', checkout_request_id=NULL, merchant_request_id=NULL, raw_callback=NULL WHERE order_id='${orderId}'`);

test("a proven pre-provider failure no longer deadlocks the next STK intent", async () => {
  const db = new PGlite();
  try {
    await seed(db, true);
    await newListing(db, 1);
    const order = await createOrder(db, 1);

    // First intent is admitted with zero history.
    await insertIntent(db, order);
    // It fails before any provider request: a proven pre-provider failure.
    await markProvenPreProviderFailure(db, order);
    // The retry must now be admitted (this raised before the fix).
    await insertIntent(db, order);
    const rows = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM payments WHERE order_id='${order}'`);
    assert.equal(rows.rows[0].n, 2, "a fresh intent must persist after a proven pre-provider failure");
  } finally {
    await db.close();
  }
});

test("without the fix the same retry is refused (documents the deadlock)", async () => {
  const db = new PGlite();
  try {
    await seed(db, false);
    await newListing(db, 1);
    const order = await createOrder(db, 1);
    await insertIntent(db, order);
    await markProvenPreProviderFailure(db, order);
    await assert.rejects(
      () => insertIntent(db, order),
      /earlier payment attempt may still settle/,
      "the old guard refused every second intent, even a proven pre-provider failure"
    );
  } finally {
    await db.close();
  }
});

test("any attempt that could still settle keeps blocking a second intent", async () => {
  const db = new PGlite();
  try {
    await seed(db, true);
    await newListing(db, 1);
    const order = await createOrder(db, 1);

    // A live pending attempt blocks.
    await insertIntent(db, order);
    await assert.rejects(() => insertIntent(db, order), /earlier payment attempt may still settle/);
    await db.query(`DELETE FROM payments WHERE order_id='${order}'`);

    // A failed attempt that carries a provider identifier may still settle late.
    await insertIntent(db, order, { status: "'failed'", checkout_request_id: "'CHK-1'", merchant_request_id: "'MER-1'", result_desc: "'Request Cancelled by user.'" });
    await assert.rejects(() => insertIntent(db, order), /earlier payment attempt may still settle/);
    await db.query(`DELETE FROM payments WHERE order_id='${order}'`);

    // A failed attempt with a buyer-claimed receipt is not a proven pre-provider failure.
    await insertIntent(db, order, { status: "'failed'", result_desc: "'Provider request was not started.'", raw_callback: `'{\"buyer_submitted_receipt\":\"UYYFFHIIK\"}'::jsonb` });
    await assert.rejects(() => insertIntent(db, order), /earlier payment attempt may still settle/);
    await db.query(`DELETE FROM payments WHERE order_id='${order}'`);

    // A wrong description with otherwise-empty evidence is still not proven.
    await insertIntent(db, order, { status: "'failed'", result_desc: "'Some other failure.'" });
    await assert.rejects(() => insertIntent(db, order), /earlier payment attempt may still settle/);
  } finally {
    await db.close();
  }
});

test("a resumed v2 order with resolved cancelled history reserves and admits its first intent", async () => {
  const db = new PGlite();
  try {
    await seed(db, true);
    await newListing(db, 2);
    // Historical cancelled purchases with cleanly failed payments (no receipt,
    // no claim) must not block the new checkout — the fac5d523 production shape.
    await db.exec("ALTER TABLE public.payments DISABLE TRIGGER USER;");
    for (const n of [21, 22]) {
      await db.query(`INSERT INTO orders(id,listing_id,buyer_id,seller_id,status,order_type) VALUES ('${id(n)}','${id(2)}','${buyer}','${seller}','cancelled','purchase')`);
      await db.query(`INSERT INTO escrow_accounts(order_id,buyer_id,seller_id,escrow_state,held_amount,initial_release_amount) VALUES ('${id(n)}','${buyer}','${seller}','cancelled',0,0)`);
      await db.query(`INSERT INTO payments(id,order_id,status,amount,currency,checkout_request_id,merchant_request_id,result_desc) VALUES ('${id(n + 100)}','${id(n)}','failed',2000,'KES','FL-OLD-${n}','FL-OLD-${n}','Request Cancelled by user.')`);
    }
    await db.exec("ALTER TABLE public.payments ENABLE TRIGGER USER;");

    const order = await createOrder(db, 2);
    // Simulate an expired hold, then re-acquire it for the same order.
    await db.query(`UPDATE listings SET reserved_until=now() - interval '1 hour' WHERE id='${id(2)}'`);
    const reserved = await db.query<{ r: boolean }>(`SELECT public.reserve_protected_purchase_checkout_v2('${id(2)}','${order}',30) AS r`);
    assert.equal(reserved.rows[0].r, true, "the expired hold must re-extend for its own order");
    await insertIntent(db, order);
    const rows = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM payments WHERE order_id='${order}'`);
    assert.equal(rows.rows[0].n, 1, "the resumed order's first intent must persist");
  } finally {
    await db.close();
  }
});

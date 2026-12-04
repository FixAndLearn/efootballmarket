// PGlite dry-run for 20261204120000_reopen_guarded_money_flows.sql.
// Rehearses the precise withdrawal + final-escrow-release guards against the
// REAL atomic RPCs extracted from the already-applied migrations. Synthetic,
// isolated engine — not a live/staging DB. Run: node supabase/ops/20261204/verify-reopen-dry-run.mjs
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const root = process.cwd();
const mig = (f) => fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8");

function extract(sql, name) {
  const re = new RegExp(`create or replace function public\\.${name}\\s*\\(`, "i");
  const m = re.exec(sql);
  if (!m) throw new Error(`${name} not found`);
  const start = m.index;
  const after = sql.slice(start);
  const dm = after.match(/\bas\s+(\$function\$|\$\$)/i);
  if (!dm) throw new Error(`${name} body delimiter not found`);
  const delim = dm[1];
  const bodyStart = start + dm.index + dm[0].length;
  const endIdx = sql.indexOf(delim + ";", bodyStart);
  if (endIdx < 0) throw new Error(`${name} end delimiter not found`);
  return sql.slice(start, endIdx + delim.length + 1);
}

const schema = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.role', true) $$;
CREATE FUNCTION public.refresh_seller_tier(uuid) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, available_balance numeric NOT NULL DEFAULT 0,
  escrow_balance numeric NOT NULL DEFAULT 0, completed_sales_count int NOT NULL DEFAULT 0,
  role text DEFAULT 'buyer', is_suspended boolean DEFAULT false, phone_number text, updated_at timestamptz DEFAULT now());
CREATE TABLE public.user_roles (user_id uuid, role_id text);
CREATE TABLE public.system_settings (key text PRIMARY KEY, value jsonb);
CREATE TABLE public.seller_withdrawals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid REFERENCES public.profiles(id), amount numeric NOT NULL, phone_number text NOT NULL,
  payout_method text NOT NULL DEFAULT 'mpesa', status text NOT NULL DEFAULT 'pending',
  b2c_conversation_id text, b2c_originator_conversation_id text, b2c_transaction_id text,
  reviewed_by uuid, failure_reason text, request_key text,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.listings (id uuid PRIMARY KEY, seller_id uuid, status text, updated_at timestamptz DEFAULT now());
CREATE TABLE public.orders (id uuid PRIMARY KEY, order_number text, listing_id uuid, buyer_id uuid, seller_id uuid,
  status text, order_type text DEFAULT 'purchase', total_amount numeric, updated_at timestamptz DEFAULT now());
CREATE TABLE public.escrow_accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, buyer_id uuid, seller_id uuid,
  escrow_state text, net_amount numeric DEFAULT 0, held_amount numeric DEFAULT 0, initial_release_amount numeric DEFAULT 0,
  recall_deadline timestamptz, delivered_at timestamptz, released_at timestamptz, completed_at timestamptz,
  swap_buyer_delivered_at timestamptz, swap_seller_confirmed_at timestamptz, swap_buyer_confirmed_at timestamptz,
  updated_at timestamptz DEFAULT now());
CREATE TABLE public.account_recall_claims (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text, claimed_amount numeric);
CREATE TABLE public.disputes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text);
CREATE TABLE public.account_deliveries (order_id uuid, delivery_side text, delivered_at timestamptz DEFAULT now());
CREATE TABLE public.escrow_transactions (escrow_id uuid, action_type text, amount numeric, balance_after numeric, performed_by uuid, notes text);
CREATE TABLE public.audit_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid, action varchar(100),
  resource_type varchar(100), resource_id varchar(100), changes jsonb DEFAULT '{}', created_at timestamptz DEFAULT now());
CREATE TABLE public.notifications (recipient_id uuid, type text, title text, message text, action_url text, is_read boolean);
`;

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const seller = id(901), buyer = id(900), admin = id(902);
let pass = 0, fail = 0;
const ok = (cond, label) => { if (cond) { pass++; console.log("  PASS", label); } else { fail++; console.log("  FAIL", label); } };
const rejects = async (db, sql, re, label) => {
  try { await db.query(sql); ok(false, label + " (expected rejection)"); }
  catch (e) { ok(re.test(String(e.message || e)), label); }
};

const db = new PGlite();
const one = async (sql, key) => (await db.query(sql)).rows[0][key];
const role = (r) => db.query(`SELECT set_config('request.jwt.claim.role','${r}',false)`);

try {
  await db.exec(schema);
  // Baseline: the live blanket guards from the pause migration.
  const pause = mig("20261202114315_safe_scheduled_decisions.sql");
  await db.exec(extract(pause, "guard_ambiguous_seller_payout"));
  await db.exec(extract(pause, "guard_escrow_release_proof"));
  await db.exec(`CREATE TRIGGER trg_guard_ambiguous_seller_payout BEFORE INSERT OR UPDATE ON public.seller_withdrawals FOR EACH ROW EXECUTE FUNCTION public.guard_ambiguous_seller_payout();
    CREATE TRIGGER trg_escrow_release_proof BEFORE UPDATE OF escrow_state ON public.escrow_accounts FOR EACH ROW EXECUTE FUNCTION public.guard_escrow_release_proof();`);
  // Real atomic RPCs.
  const money = mig("20261130180000_audit_security_and_integrity_fixes.sql");
  const secure = mig("20261114184512_secure_money_action_rpcs.sql");
  const b2c = mig("20261117_b2c_payout_reconciliation.sql");
  const trust = mig("20261117180100_trust_and_safety_rpcs.sql");
  await db.exec(extract(money, "request_seller_withdrawal"));
  await db.exec(extract(secure, "review_seller_withdrawal"));
  await db.exec(extract(b2c, "finalize_b2c_payout"));
  await db.exec(extract(b2c, "attach_b2c_conversation_id"));
  await db.exec(extract(trust, "release_escrow_remainder"));
  await db.exec(`INSERT INTO public.profiles(id,available_balance,escrow_balance) VALUES('${seller}',4000,0);
    INSERT INTO public.user_roles(user_id,role_id) VALUES('${admin}','admin');
    INSERT INTO public.system_settings(key,value) VALUES('min_withdrawal_amount','200');`);
  await role("service_role");

  console.log("== Baseline blanket guard still blocks (pre-migration) ==");
  await rejects(db, `SELECT public.request_seller_withdrawal('${seller}',1000,'254712345678','k0')`, /paused/, "old guard blocks new request");

  // Apply the reopening migration.
  await db.exec(mig("20261204120000_reopen_guarded_money_flows.sql"));
  console.log("== Withdrawals reopened via atomic RPCs ==");

  const req = await one(`SELECT public.request_seller_withdrawal('${seller}',1000,'254712345678','k1') AS r`, "r");
  ok(req.status === "pending" && Number(req.available_balance_after) === 3000, "request reserves balance atomically");
  const wid = req.id;
  ok(Number(await one(`SELECT available_balance FROM public.profiles WHERE id='${seller}'`, "available_balance")) === 3000, "balance debited");
  await rejects(db, `INSERT INTO public.seller_withdrawals(seller_id,amount,phone_number,status,request_key) VALUES('${seller}',50,'254712345678','pending','raw')`, /atomically reserved/, "direct INSERT without ledger marker refused");
  const req2 = await one(`SELECT public.request_seller_withdrawal('${seller}',1000,'254712345678','k1') AS r`, "r");
  ok(req2.idempotent === true && req2.id === wid, "idempotent request key reuses row");

  // Reject a never-dispatched pending request restores balance.
  const rej = await one(`SELECT public.review_seller_withdrawal('${wid}','rejected','${admin}','buyer changed mind') AS r`, "r");
  ok(rej.changed === true && rej.balance_restored === true, "pending->rejected restores reserve");
  ok(Number(await one(`SELECT available_balance FROM public.profiles WHERE id='${seller}'`, "available_balance")) === 4000, "balance restored to 4000");
  await rejects(db, `SELECT public.review_seller_withdrawal('${wid}','processing','${admin}',NULL)`, /terminal withdrawal status|Terminal payout states/i, "terminal rejected cannot reopen");

  // Fresh request -> manual completion with a real reference.
  const req3 = await one(`SELECT public.request_seller_withdrawal('${seller}',1500,'254712345678','k2') AS r`, "r");
  const wid3 = req3.id;
  await rejects(db, `SELECT public.complete_seller_withdrawal_manual('${wid3}','${admin}','AB','note')`, /4-64 characters/, "manual completion needs a valid reference");
  const man = await one(`SELECT public.complete_seller_withdrawal_manual('${wid3}','${admin}','tke7st0001','sent via till') AS r`, "r");
  ok(man.changed === true && man.status === "completed" && man.reference === "TKE7ST0001", "manual completion atomic + normalized reference");
  ok(await one(`SELECT b2c_transaction_id FROM public.seller_withdrawals WHERE id='${wid3}'`, "b2c_transaction_id") === "TKE7ST0001", "reference stored on completed row");
  ok(Number(await one(`SELECT count(*)::int FROM public.audit_logs WHERE action='WITHDRAWAL_MANUAL_COMPLETED'`, "count")) === 1, "manual completion audited");
  const manAgain = await one(`SELECT public.complete_seller_withdrawal_manual('${wid3}','${admin}','TKE7ST0001',NULL) AS r`, "r");
  ok(manAgain.changed === false, "manual completion idempotent");

  // Dispatch + callback settlement path.
  const req4 = await one(`SELECT public.request_seller_withdrawal('${seller}',800,'254712345678','k3') AS r`, "r");
  const wid4 = req4.id;
  const proc = await one(`SELECT public.review_seller_withdrawal('${wid4}','processing','${admin}',NULL) AS r`, "r");
  ok(proc.changed === true, "pending->processing dispatch admitted");
  await db.exec(`SELECT public.attach_b2c_conversation_id('${wid4}','CONV-4','ORIGIN-4')`);
  await rejects(db, `SELECT public.review_seller_withdrawal('${wid4}','rejected','${admin}','timeout')`, /never-dispatched pending/, "in-flight processing cannot be rejected");
  await rejects(db, `SELECT public.review_seller_withdrawal('${wid4}','pending','${admin}',NULL)`, /Invalid withdrawal status transition|Unsupported withdrawal status transition/i, "processing->pending revert blocked");
  await rejects(db, `SELECT public.finalize_b2c_payout('${wid4}','failed','CONV-4','ORIGIN-4',NULL,'queue error')`, /never-dispatched pending/, "ambiguous failure cannot restore reserve");
  await rejects(db, `SELECT public.finalize_b2c_payout('${wid4}','success','CONV-4','ORIGIN-4',NULL,NULL)`, /real M-Pesa transaction id/, "success without receipt refused");
  const fin = await one(`SELECT public.finalize_b2c_payout('${wid4}','success','CONV-4','ORIGIN-4','TKE7ST0004',NULL) AS r`, "r");
  ok(fin.status === "completed" && fin.changed === true, "correlated provider success completes in-flight payout");
  await rejects(db, `UPDATE public.seller_withdrawals SET b2c_conversation_id='OTHER' WHERE id='${wid4}'`, /identifiers cannot be replaced/, "provider identifiers immutable");

  // Non-service-role cannot manually complete.
  const req5 = await one(`SELECT public.request_seller_withdrawal('${seller}',300,'254712345678','k4') AS r`, "r");
  await role("authenticated");
  await rejects(db, `SELECT public.complete_seller_withdrawal_manual('${req5.id}','${admin}','TKE7ST0005',NULL)`, /Service role required/, "manual completion is service-only");
  await role("service_role");

  console.log("== Final escrow remainder release reopened (atomic, deadline-gated) ==");
  // Build a purchase order in recall_window with an elapsed deadline and a held reserve.
  await db.exec(`INSERT INTO public.listings(id,seller_id,status) VALUES('${id(1)}','${seller}','in_escrow');
    INSERT INTO public.orders(id,order_number,listing_id,buyer_id,seller_id,status,order_type,total_amount)
      VALUES('${id(10)}','EFM-10','${id(1)}','${buyer}','${seller}','recall_window','purchase',2000);
    INSERT INTO public.escrow_accounts(order_id,buyer_id,seller_id,escrow_state,net_amount,held_amount,initial_release_amount,recall_deadline,delivered_at)
      VALUES('${id(10)}','${buyer}','${seller}','recall_window',2000,400,1600,now()-interval '1 day',now()-interval '3 days');
    INSERT INTO public.account_deliveries(order_id,delivery_side,delivered_at)
      VALUES('${id(10)}','seller',now()-interval '3 days');
    UPDATE public.profiles SET escrow_balance=400 WHERE id='${seller}';`);
  // Direct completed without the ledger marker is refused.
  await rejects(db, `UPDATE public.escrow_accounts SET escrow_state='completed' WHERE order_id='${id(10)}'`, /atomic recall-window release/, "direct completed without marker refused");
  // Atomic RPC release after deadline succeeds.
  await db.exec(`SELECT public.release_escrow_remainder('${id(10)}','${admin}')`);
  ok(await one(`SELECT escrow_state FROM public.escrow_accounts WHERE order_id='${id(10)}'`, "escrow_state") === "completed", "remainder released to completed");
  ok(await one(`SELECT status FROM public.orders WHERE id='${id(10)}'`, "status") === "completed", "order completed");
  ok(Number(await one(`SELECT escrow_balance FROM public.profiles WHERE id='${seller}'`, "escrow_balance")) === 0, "seller escrow debited");
  ok(Number(await one(`SELECT available_balance FROM public.profiles WHERE id='${seller}'`, "available_balance")) === 4000 - 1500 - 800 - 300 + 400, "seller available credited the held remainder");

  // Before-deadline release is refused even for an admin.
  await db.exec(`INSERT INTO public.listings(id,seller_id,status) VALUES('${id(2)}','${seller}','in_escrow');
    INSERT INTO public.orders(id,order_number,listing_id,buyer_id,seller_id,status,order_type,total_amount)
      VALUES('${id(11)}','EFM-11','${id(2)}','${buyer}','${seller}','recall_window','purchase',2000);
    INSERT INTO public.escrow_accounts(order_id,buyer_id,seller_id,escrow_state,net_amount,held_amount,initial_release_amount,recall_deadline,delivered_at)
      VALUES('${id(11)}','${buyer}','${seller}','recall_window',2000,400,1600,now()+interval '2 days',now()-interval '1 day');
    UPDATE public.profiles SET escrow_balance=400 WHERE id='${seller}';`);
  await rejects(db, `SELECT public.release_escrow_remainder('${id(11)}','${admin}')`, /atomic recall-window release/, "admin cannot release before the recall deadline");
  ok(await one(`SELECT escrow_state FROM public.escrow_accounts WHERE order_id='${id(11)}'`, "escrow_state") === "recall_window", "pre-deadline order stays held");

  // Open claim freezes release.
  await db.exec(`UPDATE public.escrow_accounts SET recall_deadline=now()-interval '1 day' WHERE order_id='${id(11)}';
    INSERT INTO public.account_recall_claims(order_id,status,claimed_amount) VALUES('${id(11)}','open',400);`);
  await rejects(db, `SELECT public.release_escrow_remainder('${id(11)}','${admin}')`, /claim is open/, "open recall claim freezes release");

  // Swap gate unchanged.
  await db.exec(`INSERT INTO public.listings(id,seller_id,status) VALUES('${id(3)}','${seller}','in_escrow');
    INSERT INTO public.orders(id,order_number,listing_id,buyer_id,seller_id,status,order_type,total_amount)
      VALUES('${id(12)}','EFM-12','${id(3)}','${buyer}','${seller}','seller_delivered','swap',2000);
    INSERT INTO public.escrow_accounts(order_id,buyer_id,seller_id,escrow_state,net_amount,held_amount,delivered_at)
      VALUES('${id(12)}','${buyer}','${seller}','seller_delivered',2000,400,now()-interval '2 days');`);
  await rejects(db, `UPDATE public.escrow_accounts SET escrow_state='completed' WHERE order_id='${id(12)}'`, /Swap payout is paused/, "swap final payout still paused");
  await rejects(db, `UPDATE public.escrow_accounts SET escrow_state='recall_window' WHERE order_id='${id(12)}'`, /Swap payout is paused/, "swap top-up release still paused");

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exitCode = 1;
} finally {
  await db.close();
}

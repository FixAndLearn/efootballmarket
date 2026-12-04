/**
 * Offline verification for the 2026-12-04 money-reconciliation scripts.
 *
 * Runs every script against a disposable in-memory PGlite database whose
 * tables, check constraints and trigger functions replicate the production
 * definitions read from the live catalog on 2026-12-04. It NEVER connects to
 * production or any network service, and every script ends in ROLLBACK.
 *
 * Usage:  npm i --no-save @electric-sql/pglite@0.6.1
 *         node supabase/ops/20261204/verify-dry-run.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const here = dirname(fileURLToPath(import.meta.url));
const db = new PGlite();

const schema = `
create schema auth;
create function auth.role() returns text language sql stable as
$$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;

create table public.listings (
  id uuid primary key, title text, status text not null, price numeric,
  seller_id uuid, reserved_order_id uuid, reserved_until timestamptz,
  deleted_at timestamptz, updated_at timestamptz default now()
);
create table public.orders (
  id uuid primary key, order_number text, listing_id uuid, buyer_id uuid, seller_id uuid,
  total_amount numeric, platform_fee numeric, seller_net_amount numeric, currency text default 'KES',
  status text not null check (status in ('payment_pending','escrow_locked','seller_delivered','buyer_reviewing','recall_window','completed','disputed','cancelled','refunded','refund_requested')),
  order_type text default 'purchase', swap_buyer_listing_id uuid, swap_offer_id uuid,
  checkout_protocol_version integer default 1,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create table public.escrow_accounts (
  id uuid primary key, order_id uuid, buyer_id uuid, seller_id uuid,
  gross_amount numeric, fee_amount numeric, net_amount numeric, currency text default 'KES',
  escrow_state text not null check (escrow_state in ('pending','payment_initiated','payment_received','waiting_for_seller','seller_delivered','buyer_reviewing','recall_window','completed','refund_pending','refunded','disputed','cancelled','expired')),
  held_amount numeric, initial_release_amount numeric,
  released_at timestamptz, refunded_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create table public.payments (
  id uuid primary key, order_id uuid, payment_method varchar, phone_number text,
  amount numeric, currency text default 'KES',
  merchant_request_id text, checkout_request_id text, mpesa_receipt_number text,
  result_code integer, result_desc text,
  status varchar not null check (status in ('pending','processing','completed','failed','cancelled')),
  raw_callback jsonb, created_at timestamptz default now(), completed_at timestamptz
);
create table public.mpesa_settlement_receipts (
  receipt_number text primary key, source text, entity_id text, provider text,
  verification_method text, transaction_id text, amount numeric,
  verified_at timestamptz, created_at timestamptz default now()
);
create table public.listing_payment_review_observations (
  id uuid primary key default gen_random_uuid(), listing_id uuid, order_id uuid, payment_id uuid,
  actor_id uuid, evidence_source text, reported_outcome text, evidence_reference text,
  coverage_start timestamptz, coverage_end timestamptz, order_state text, payment_state text,
  created_at timestamptz default now()
);
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(), actor_id uuid, action varchar,
  resource_type varchar, resource_id varchar, ip_address inet, changes jsonb,
  created_at timestamptz default now(), admin_id uuid, admin_email text
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(), recipient_id uuid, type text, title text,
  message text, action_url text, is_read boolean default false, created_at timestamptz default now()
);

-- Production trigger functions (verbatim logic from pg_get_functiondef, 2026-12-04).
CREATE OR REPLACE FUNCTION public.guard_mpesa_payment_completion()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','auth','pg_temp'
AS $function$
BEGIN
  IF coalesce(auth.role(), '') = 'service_role'
     AND coalesce(current_setting('app.mpesa_settlement', true), '') = 'true' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF lower(btrim(coalesce(NEW.payment_method, ''))) LIKE 'mpesa%' AND NEW.status = 'completed' THEN
      RAISE EXCEPTION 'M-Pesa payments must be settled through the provider-confirmed settlement function.';
    END IF;
    RETURN NEW;
  END IF;
  IF lower(btrim(coalesce(OLD.payment_method, ''))) LIKE 'mpesa%'
     AND NEW.payment_method IS DISTINCT FROM OLD.payment_method THEN
    RAISE EXCEPTION 'M-Pesa payment method cannot be changed outside the settlement function.';
  END IF;
  IF NEW.status = 'completed' AND lower(btrim(coalesce(NEW.payment_method, ''))) LIKE 'mpesa%'
     AND (OLD.status IS DISTINCT FROM 'completed' OR OLD.payment_method IS DISTINCT FROM NEW.payment_method) THEN
    RAISE EXCEPTION 'M-Pesa payments must be settled through the provider-confirmed settlement function.';
  END IF;
  IF OLD.status = 'completed' AND lower(btrim(coalesce(OLD.payment_method, ''))) LIKE 'mpesa%'
     AND (NEW.status IS DISTINCT FROM OLD.status
          OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
          OR NEW.mpesa_receipt_number IS DISTINCT FROM OLD.mpesa_receipt_number
          OR NEW.amount IS DISTINCT FROM OLD.amount
          OR NEW.currency IS DISTINCT FROM OLD.currency
          OR NEW.checkout_request_id IS DISTINCT FROM OLD.checkout_request_id
          OR NEW.merchant_request_id IS DISTINCT FROM OLD.merchant_request_id
          OR NEW.order_id IS DISTINCT FROM OLD.order_id) THEN
    RAISE EXCEPTION 'Completed M-Pesa settlement ledger fields are immutable.';
  END IF;
  RETURN NEW;
END;
$function$;
create trigger trg_guard_mpesa_payment_completion before insert or update on public.payments
for each row execute function public.guard_mpesa_payment_completion();

CREATE OR REPLACE FUNCTION public.guard_new_payment_order_status()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','auth','pg_temp'
AS $function$
DECLARE v_order public.orders%ROWTYPE; v_is_legacy_claim boolean;
BEGIN
  IF NEW.order_id IS NULL THEN RAISE EXCEPTION 'Payment order is required.'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = NEW.order_id FOR UPDATE;
  IF NOT FOUND OR v_order.status IS DISTINCT FROM 'payment_pending' THEN RAISE EXCEPTION 'Payment intent requires an order still awaiting payment.'; END IF;
  IF v_order.order_type IS DISTINCT FROM 'purchase' OR v_order.swap_buyer_listing_id IS NOT NULL THEN RAISE EXCEPTION 'Swap top-up payment intents are paused.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.listings l WHERE l.id = v_order.listing_id AND l.status = 'published' AND l.deleted_at IS NULL AND l.reserved_order_id = v_order.id AND l.seller_id = v_order.seller_id) THEN RAISE EXCEPTION 'Purchase payment intent requires its own active listing reservation.'; END IF;
  IF EXISTS (SELECT 1 FROM public.payments p WHERE p.order_id = NEW.order_id) THEN RAISE EXCEPTION 'An earlier payment attempt may still settle; no second payment intent is allowed.'; END IF;
  v_is_legacy_claim := NEW.status = 'pending' AND NEW.payment_method = 'mpesa' AND NEW.checkout_request_id = 'MANUAL-CLAIM-' || v_order.order_number AND NEW.merchant_request_id = NEW.checkout_request_id AND NEW.raw_callback->>'verification_state' = 'awaiting_statement_reconciliation' AND (NEW.raw_callback->>'buyer_submitted_receipt') ~ '^[A-Z0-9]{10}$' AND (NEW.raw_callback->>'buyer_submitted_receipt') ~ '[A-Z]' AND (NEW.raw_callback->>'buyer_submitted_receipt') ~ '[0-9]' AND NEW.raw_callback->>'submitted_by' = v_order.buyer_id::text AND NEW.amount = v_order.total_amount AND upper(btrim(NEW.currency)) = 'KES';
  IF v_order.checkout_protocol_version IS DISTINCT FROM 2 AND coalesce(v_is_legacy_claim, false) IS NOT TRUE THEN RAISE EXCEPTION 'Legacy checkout cannot start a new provider payment; submit an existing receipt claim or contact the Escrow Desk.'; END IF;
  RETURN NEW;
END;
$function$;
create trigger trg_guard_new_payment_order_status before insert on public.payments
for each row execute function public.guard_new_payment_order_status();

CREATE OR REPLACE FUNCTION public.guard_order_escrow_lock()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','auth','pg_temp'
AS $function$
BEGIN
  IF NOT (coalesce(auth.role(), '') = 'service_role'
          AND coalesce(current_setting('app.mpesa_settlement', true), '') = 'true')
     AND OLD.status = 'payment_pending' AND NEW.status = 'escrow_locked' THEN
    RAISE EXCEPTION 'Orders may enter escrow only through a provider-confirmed settlement.';
  END IF;
  RETURN NEW;
END;
$function$;
create trigger trg_guard_order_escrow_lock before update on public.orders
for each row execute function public.guard_order_escrow_lock();

CREATE OR REPLACE FUNCTION public.guard_checkout_protocol_version()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
BEGIN
  IF NEW.checkout_protocol_version IS DISTINCT FROM OLD.checkout_protocol_version THEN
    RAISE EXCEPTION 'Checkout protocol marker is immutable; an older order cannot be upgraded after Till instructions were shown.';
  END IF;
  RETURN NEW;
END;
$function$;
create trigger trg_guard_checkout_protocol_version before update on public.orders
for each row execute function public.guard_checkout_protocol_version();

CREATE OR REPLACE FUNCTION public.guard_purchase_settlement_reservation()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE v_possible_attempts integer;
BEGIN
  IF OLD.status = 'payment_pending' AND NEW.status = 'escrow_locked' THEN
    IF OLD.order_type IS DISTINCT FROM 'purchase' OR NEW.order_type IS DISTINCT FROM 'purchase' OR NEW.swap_buyer_listing_id IS NOT NULL THEN
      RAISE EXCEPTION 'Swap top-up needs an atomic dual-listing settlement; reconcile the provider transfer.';
    END IF;
    IF OLD.checkout_protocol_version IS DISTINCT FROM 2 OR NEW.checkout_protocol_version IS DISTINCT FROM 2 THEN
      RAISE EXCEPTION 'Legacy checkout may have an unrecorded Till transfer; automatic settlement is paused.';
    END IF;
    SELECT count(*) INTO v_possible_attempts FROM public.payments p
    WHERE p.order_id = NEW.id AND (
      p.status = 'failed' AND p.checkout_request_id IS NULL AND p.merchant_request_id IS NULL
      AND p.result_desc = 'Provider request was not started.'
      AND (p.raw_callback IS NULL OR p.raw_callback = '{}'::jsonb)
    ) IS NOT TRUE;
    IF v_possible_attempts <> 1 THEN
      RAISE EXCEPTION 'Multiple or missing payment attempts require statement-backed reconciliation before settlement.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.listings l WHERE l.id = NEW.listing_id AND l.reserved_order_id = NEW.id AND l.status = 'published' AND l.deleted_at IS NULL AND l.seller_id = NEW.seller_id) THEN
      RAISE EXCEPTION 'Checkout reservation no longer belongs to this payment order; reconcile the provider transfer.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
create trigger trg_guard_purchase_settlement_reservation before update on public.orders
for each row execute function public.guard_purchase_settlement_reservation();

CREATE OR REPLACE FUNCTION public.sync_listing_reservation()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status IN ('escrow_locked','seller_delivered','buyer_reviewing','recall_window','completed','disputed','cancelled','refunded') THEN
      UPDATE public.listings SET reserved_order_id = NULL, reserved_until = NULL, updated_at = now()
       WHERE id = NEW.listing_id AND reserved_order_id = NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
create trigger trg_sync_listing_reservation after update on public.orders
for each row execute function public.sync_listing_reservation();

CREATE OR REPLACE FUNCTION public.guard_escrow_funding()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','auth','pg_temp'
AS $function$
BEGIN
  IF NOT (coalesce(auth.role(), '') = 'service_role'
          AND coalesce(current_setting('app.mpesa_settlement', true), '') = 'true')
     AND OLD.escrow_state IS DISTINCT FROM 'waiting_for_seller' AND NEW.escrow_state = 'waiting_for_seller' THEN
    RAISE EXCEPTION 'Escrow may be funded only through a provider-confirmed settlement.';
  END IF;
  RETURN NEW;
END;
$function$;
create trigger trg_guard_escrow_funding before update on public.escrow_accounts
for each row execute function public.guard_escrow_funding();

-- Seed: exact production state as reviewed 2026-12-04.
insert into public.listings (id, title, status, price, seller_id, reserved_order_id) values
 ('c4991de1-212d-435b-9c9f-db6cdc905462','3221 OVR 8-Epic Android Squad','published',1400,'3632117c-da55-4717-b3c1-00af785c751b',null),
 ('ea667c18-b873-4eba-8141-bbdcb95195e8','3206 OVR 38-Epic Android Squad','published',1100,'40ab3a09-4dd5-4cef-b387-43eb9fb39c18',null);
insert into public.orders (id, order_number, listing_id, buyer_id, seller_id, total_amount, platform_fee, seller_net_amount, status, order_type, checkout_protocol_version, created_at, updated_at) values
 ('613f9deb-d5c8-49ad-a980-976747f6022e','EFM-MWZKQL81-713','c4991de1-212d-435b-9c9f-db6cdc905462','6e80aefa-895f-408e-9dcc-882891a8a88e','3632117c-da55-4717-b3c1-00af785c751b',1400,70,1330,'cancelled','purchase',1,'2026-11-27 22:49:53+00','2026-12-01 02:50:06+00'),
 ('00fb9005-e8f5-4fd7-923a-64c12a6bab35','EFM-MX4WP1U1-299','ea667c18-b873-4eba-8141-bbdcb95195e8','703a311e-7526-48e7-b2c8-606000a1c916','40ab3a09-4dd5-4cef-b387-43eb9fb39c18',1100,55,1045,'payment_pending','purchase',1,'2026-12-01 16:23:28+00','2026-12-01 16:23:28+00');
insert into public.escrow_accounts (id, order_id, escrow_state, gross_amount, fee_amount, net_amount, held_amount, initial_release_amount) values
 ('33b4486a-b732-4df7-831d-bc018b0863c7','613f9deb-d5c8-49ad-a980-976747f6022e','cancelled',1400,70,1330,null,null),
 ('ee812cca-9752-45e7-8ddd-55a16a068eb6','00fb9005-e8f5-4fd7-923a-64c12a6bab35','pending',1100,55,1045,null,null);
-- The insert guard was deployed AFTER this payment existed in production;
-- disable it for state seeding only, then re-enable before any script runs.
alter table public.payments disable trigger trg_guard_new_payment_order_status;
insert into public.payments (id, order_id, payment_method, phone_number, amount, currency, merchant_request_id, checkout_request_id, status, raw_callback, created_at) values
 ('751ec525-8f03-4820-8899-04e3e005ddbd','613f9deb-d5c8-49ad-a980-976747f6022e','mpesa','254794400365',1400,'KES',
  '5e29-4954-b922-38c736437d4c73396647','FCID2811202601503125251','pending',
  '{"submitted_at":"2026-11-27T22:51:28.822Z","submitted_by":"6e80aefa-895f-408e-9dcc-882891a8a88e","verification_state":"awaiting_statement_reconciliation","buyer_submitted_receipt":"UYYFFHIIK"}'::jsonb,
  '2026-11-27 22:50:29+00');
alter table public.payments enable trigger trg_guard_new_payment_order_status;
`;

await db.exec(schema);

const read = (f) => readFileSync(join(here, f), "utf8");
const fill = (sql, pairs) => {
  let out = sql;
  for (const [from, to] of pairs) {
    if (!out.includes(from)) throw new Error("placeholder not found: " + from);
    out = out.replace(from, to);
  }
  return out;
};

async function snapshot() {
  const q = async (s) => (await db.query(s)).rows;
  return JSON.stringify({
    payments: await q("select id,status,result_desc,raw_callback from payments order by id"),
    orders: await q("select id,status from orders order by id"),
    escrows: await q("select id,escrow_state from escrow_accounts order by id"),
    listings: await q("select id,status,reserved_order_id from listings order by id"),
    audits: await q("select count(*)::int n from audit_logs"),
    notifs: await q("select count(*)::int n from notifications"),
  });
}

let pass = 0, fail = 0;
async function run(name, sql, { expectError }) {
  const before = await snapshot();
  let err = null;
  try { await db.exec(sql); } catch (e) { err = e; }
  try { await db.exec("ROLLBACK;"); } catch {}
  const after = await snapshot();
  const unchanged = before === after;
  const ok = (expectError ? !!err : !err) && unchanged;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${err ? `  [${String(err.message).slice(0, 110)}]` : ""}${unchanged ? "" : "  !! STATE CHANGED"}`);
  ok ? pass++ : fail++;
}

const s02 = read("02_case1400_verified_paid.sql");
const s03 = read("03_case1400_no_transfer.sql");
const s04 = read("04_case1100_cancel_abandoned.sql");

// 1. Placeholder guards must refuse to run.
await run("02 refuses unfilled placeholders", s02, { expectError: true });
await run("03 refuses unfilled placeholders", s03, { expectError: true });
await run("04 refuses unfilled placeholders", s04, { expectError: true });

// 2. Filled happy paths execute fully (updates + audit + notification) then roll back.
await run("02 verified-paid / refund path executes + rolls back", fill(s02, [
  ["REPLACE_WITH_TILL_STATEMENT_REFERENCE", "TILL-TEST-REF-001"],
  ["REPLACE_refund_or_owner_test_retained", "refund"],
  ["REPLACE_WITH_REFUND_RECEIPT", "TESTREFUND1"],
]), { expectError: false });
await run("02 verified-paid / owner-retained path executes + rolls back", fill(s02, [
  ["REPLACE_WITH_TILL_STATEMENT_REFERENCE", "TILL-TEST-REF-001"],
  ["REPLACE_refund_or_owner_test_retained", "owner_test_retained"],
]), { expectError: false });
await run("02 refund path refuses missing refund receipt", fill(s02, [
  ["REPLACE_WITH_TILL_STATEMENT_REFERENCE", "TILL-TEST-REF-001"],
  ["REPLACE_refund_or_owner_test_retained", "refund"],
]), { expectError: true });
await run("03 no-transfer path executes + rolls back", fill(s03, [
  ["REPLACE_WITH_STATEMENT_CHECK_SUMMARY", "Synthetic verification: statement window checked, no credit found."],
]), { expectError: false });
await run("04 cancel-abandoned executes + rolls back", fill(s04, [
  ["REPLACE_WITH_STATEMENT_CHECK_SUMMARY", "Synthetic verification: statement window checked, no transfer, owner-confirmed test."],
]), { expectError: false });

// 3. Fail-closed on changed state: a legacy receipt-claim payment appears for
// case 2 (inserted in the exact shape the live insert guard permits).
await db.exec(`
  update public.listings set reserved_order_id='00fb9005-e8f5-4fd7-923a-64c12a6bab35' where id='ea667c18-b873-4eba-8141-bbdcb95195e8';
  insert into public.payments (id, order_id, payment_method, phone_number, amount, currency, checkout_request_id, merchant_request_id, status, raw_callback)
  values (gen_random_uuid(),'00fb9005-e8f5-4fd7-923a-64c12a6bab35','mpesa','254794400365',1100,'KES',
          'MANUAL-CLAIM-EFM-MX4WP1U1-299','MANUAL-CLAIM-EFM-MX4WP1U1-299','pending',
          '{"verification_state":"awaiting_statement_reconciliation","buyer_submitted_receipt":"TESTCLAIM1","submitted_by":"703a311e-7526-48e7-b2c8-606000a1c916"}'::jsonb);
`);
await run("04 aborts when a payment attempt exists", fill(s04, [
  ["REPLACE_WITH_STATEMENT_CHECK_SUMMARY", "Synthetic verification: statement window checked, no transfer, owner-confirmed test."],
]), { expectError: true });
await db.exec(`
  delete from public.payments where order_id='00fb9005-e8f5-4fd7-923a-64c12a6bab35';
  update public.listings set reserved_order_id=null where id='ea667c18-b873-4eba-8141-bbdcb95195e8';
`);

// 4. Fail-closed on changed state: case 1 payment already actioned.
await db.exec("update public.payments set status='failed' where id='751ec525-8f03-4820-8899-04e3e005ddbd';");
await run("02 aborts when payment no longer pending", fill(s02, [
  ["REPLACE_WITH_TILL_STATEMENT_REFERENCE", "TILL-TEST-REF-001"],
  ["REPLACE_refund_or_owner_test_retained", "owner_test_retained"],
]), { expectError: true });
await run("03 aborts when payment no longer pending", fill(s03, [
  ["REPLACE_WITH_STATEMENT_CHECK_SUMMARY", "Synthetic verification: statement window checked, no credit found."],
]), { expectError: true });
await db.exec("update public.payments set status='pending' where id='751ec525-8f03-4820-8899-04e3e005ddbd';");

// 5. Settlement receipt appears -> both case-1 scripts must refuse.
await db.exec("insert into public.mpesa_settlement_receipts (receipt_number, entity_id, amount) values ('UYYFFHIIK','751ec525-8f03-4820-8899-04e3e005ddbd',1400);");
await run("02 aborts when a settlement receipt exists", fill(s02, [
  ["REPLACE_WITH_TILL_STATEMENT_REFERENCE", "TILL-TEST-REF-001"],
  ["REPLACE_refund_or_owner_test_retained", "owner_test_retained"],
]), { expectError: true });
await run("03 aborts when a settlement receipt exists", fill(s03, [
  ["REPLACE_WITH_STATEMENT_CHECK_SUMMARY", "Synthetic verification: statement window checked, no credit found."],
]), { expectError: true });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

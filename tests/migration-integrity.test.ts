import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

/** A synthetic, isolated PostgreSQL-compatible fixture, not a live/staging DB.
 * This exercises migration DDL, transactional triggers and service-only RPCs;
 * a real schema/data rehearsal is still required before production rollout.
 */
const baseSchema = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.role', true) $$;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz);
CREATE TABLE public.profiles (id uuid PRIMARY KEY, email text, role text DEFAULT 'buyer',
  is_suspended boolean DEFAULT false, is_efm_trust_verified boolean DEFAULT false,
  escrow_balance numeric NOT NULL DEFAULT 0 CHECK (escrow_balance >= 0),
  efm_trust_verified_at timestamptz, updated_at timestamptz DEFAULT now());
CREATE TABLE public.user_roles (user_id uuid, role_id text);
CREATE TABLE public.audit_logs (actor_id uuid, action varchar NOT NULL,
  resource_type varchar NOT NULL, resource_id varchar, changes jsonb DEFAULT '{}');
CREATE TABLE public.notifications (recipient_id uuid, type text, title text,
  message text, action_url text, is_read boolean);
CREATE TABLE public.scammer_reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_number varchar, username_alias varchar, platform_source varchar,
  incident_summary text, amount_scammed_kes numeric, evidence_notes text,
  reporter_contact text, verified_status varchar DEFAULT 'pending',
  reviewed_by uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
-- Prior migrations granted some raw columns and a public RLS policy.
ALTER TABLE public.scammer_reports ENABLE ROW LEVEL SECURITY;
GRANT SELECT (id, phone_number, incident_summary, evidence_notes) ON public.scammer_reports TO anon, authenticated;
CREATE POLICY "Public read verified scammer reports" ON public.scammer_reports
  FOR SELECT TO anon, authenticated USING (verified_status='verified');
CREATE TABLE public.seller_verification_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid, status text NOT NULL DEFAULT 'pending', admin_note text, reviewed_by uuid,
  reviewed_at timestamptz, created_at timestamptz DEFAULT now());
CREATE UNIQUE INDEX seller_verification_requests_one_open_per_seller_idx
  ON public.seller_verification_requests (seller_id) WHERE status IN ('pending','under_review');
CREATE TABLE public.seller_withdrawals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status varchar, amount numeric);
CREATE TABLE public.orders (id uuid PRIMARY KEY, order_number text NOT NULL,
  buyer_id uuid NOT NULL, seller_id uuid NOT NULL, seller_net_amount numeric NOT NULL, status text NOT NULL);
CREATE TABLE public.escrow_accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid, buyer_id uuid, seller_id uuid, net_amount numeric,
  initial_release_amount numeric, held_amount numeric, escrow_state text,
  refunded_at timestamptz, recall_deadline timestamptz,
  updated_at timestamptz DEFAULT now());
CREATE TABLE public.escrow_transactions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  escrow_id uuid, action_type text, amount numeric CHECK (amount > 0),
  balance_after numeric, performed_by uuid, notes text);
CREATE FUNCTION public.escrow_matches_order(net numeric, initial numeric, held numeric, seller_net numeric)
  RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(initial,0)+coalesce(held,net)=seller_net
  $$;
CREATE TABLE public.account_recall_claims (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid, claimant_id uuid, claimed_amount numeric,
  status text, created_at timestamptz DEFAULT now());
-- Stubs for the EXISTING service-only functions, not copies of the live money
-- RPC bodies. The new wrappers must retain locks and reject unsafe states
-- before calling these functions; full real-schema rehearsal remains required.
CREATE FUNCTION public.open_account_recall_claim(p_order_id uuid, p_claimant_id uuid,
  p_description text, p_evidence_urls text[] DEFAULT '{}'::text[], p_konami_notice_reference text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.account_recall_claims(order_id, claimant_id, claimed_amount, status)
    SELECT p_order_id, p_claimant_id, held_amount, 'open' FROM public.escrow_accounts WHERE order_id=p_order_id
    RETURNING id INTO v_id;
  UPDATE public.orders SET status='disputed' WHERE id=p_order_id;
  UPDATE public.escrow_accounts SET escrow_state='disputed' WHERE order_id=p_order_id;
  RETURN v_id;
END $$;
CREATE FUNCTION public.resolve_account_recall_claim(p_claim_id uuid, p_admin_id uuid, p_outcome text,
  p_notes text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
  UPDATE public.account_recall_claims SET status=p_outcome WHERE id=p_claim_id
$$;
GRANT EXECUTE ON FUNCTION public.open_account_recall_claim(uuid,uuid,text,text[],text) TO service_role;
GRANT EXECUTE ON FUNCTION public.resolve_account_recall_claim(uuid,uuid,text,text) TO service_role;
CREATE TABLE public.user_invitations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inviter_id uuid, invitee_email varchar, code varchar UNIQUE NOT NULL,
  status varchar DEFAULT 'sent', joined_user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.news_articles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  is_published boolean NOT NULL DEFAULT false, views_count int NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now());
`;

const admin = "11111111-1111-4111-8111-111111111111";
const seller = "22222222-2222-4222-8222-222222222222";
const joined = "33333333-3333-4333-8333-333333333333";
const report = "44444444-4444-4444-8444-444444444444";
const article = "55555555-5555-4555-8555-555555555555";
const sqlFiles = [
  "20261201175554_trust_safety_operator_integrity.sql",
  "20261201175609_verified_referral_attribution.sql",
  "20261201175618_news_view_count_integrity.sql",
];

test("draft migrations execute atomically in an isolated PostgreSQL engine and preserve safety invariants", async () => {
  const db = new PGlite();
  const rows = async (sql: string): Promise<Record<string, any>[]> => (await db.query(sql)).rows as Record<string, any>[];
  const one = async (sql: string, field: string) => (await rows(sql))[0][field];
  try {
    await db.exec(baseSchema);
    for (const filename of sqlFiles) {
      await db.exec(fs.readFileSync(path.join(process.cwd(), "supabase/migrations", filename), "utf8"));
    }

    assert.equal(await one("SELECT has_column_privilege('anon','public.scammer_reports','phone_number','SELECT') AS granted", "granted"), false);
    assert.equal(await one("SELECT has_column_privilege('authenticated','public.scammer_reports','evidence_notes','SELECT') AS granted", "granted"), false);
    assert.equal(await one("SELECT count(*)::int AS n FROM pg_policies WHERE tablename='scammer_reports'", "n"), 0);

    await db.exec(`INSERT INTO public.profiles (id,email,role) VALUES
      ('${admin}','admin@example.com','admin'),
      ('${seller}','seller@example.com','buyer'),
      ('${joined}','new@example.com','buyer');
      INSERT INTO auth.users (id,email,email_confirmed_at,created_at)
        VALUES ('${joined}','new@example.com',now(),now());
      INSERT INTO public.scammer_reports (id) VALUES ('${report}');
      INSERT INTO public.seller_verification_requests (id,seller_id) VALUES ('${report}','${seller}');`);

    await assert.rejects(db.query(`UPDATE public.scammer_reports SET verified_status='verified',
      reviewed_by='${admin}', evidence_notes='Checked independent transaction evidence',
      public_summary='too short' WHERE id='${report}'`), /public summary|summary_length_check/i);
    assert.equal(await one(`SELECT verified_status FROM public.scammer_reports WHERE id='${report}'`, "verified_status"), "pending");
    await db.query(`UPDATE public.scammer_reports SET verified_status='verified',
      reviewed_by='${admin}', evidence_notes='Checked independent transaction evidence',
      public_summary='Moderators verified payment evidence for the reported incident.' WHERE id='${report}'`);
    assert.equal(await one("SELECT count(*)::int AS n FROM public.audit_logs WHERE resource_type='scammer_reports'", "n"), 1);
    await assert.rejects(db.query(`UPDATE public.scammer_reports SET verified_status='pending' WHERE id='${report}'`), /Invalid incident review transition/);
    await db.query(`UPDATE public.scammer_reports SET verified_status='appealed_removed',
      reviewed_by='${admin}', review_reason='Appeal reviewed with new evidence' WHERE id='${report}'`);
    assert.equal(await one("SELECT count(*)::int AS n FROM public.audit_logs WHERE resource_type='scammer_reports'", "n"), 2);

    await assert.rejects(db.query(`UPDATE public.seller_verification_requests SET status='approved',
      reviewed_by='${admin}',admin_note='short' WHERE id='${report}'`), /Approval requires/);
    assert.equal(await one(`SELECT is_efm_trust_verified FROM public.profiles WHERE id='${seller}'`, "is_efm_trust_verified"), false);
    await db.query(`UPDATE public.seller_verification_requests SET status='approved',
      reviewed_by='${admin}',admin_note='Confirmed contact and watched live in-game profile proof' WHERE id='${report}'`);
    assert.equal(await one(`SELECT is_efm_trust_verified FROM public.profiles WHERE id='${seller}'`, "is_efm_trust_verified"), true);
    assert.equal(await one(`SELECT count(*)::int AS n FROM public.notifications WHERE recipient_id='${seller}'`, "n"), 1);
    await db.query(`UPDATE public.seller_verification_requests SET status='revoked',
      reviewed_by='${admin}',admin_note='Confirmed ownership appeal and revoked' WHERE id='${report}'`);
    assert.equal(await one(`SELECT is_efm_trust_verified FROM public.profiles WHERE id='${seller}'`, "is_efm_trust_verified"), false);
    assert.equal(await one(`SELECT count(*)::int AS n FROM public.notifications WHERE recipient_id='${seller}'`, "n"), 2);
    const followup = "66666666-6666-4666-8666-666666666666";
    await db.query(`INSERT INTO public.seller_verification_requests(id,seller_id) VALUES('${followup}','${seller}')`);
    await db.query(`UPDATE public.seller_verification_requests SET status='needs_info',
      reviewed_by='${admin}',admin_note='Please send a live in-game check' WHERE id='${followup}'`);
    await assert.rejects(db.query(`INSERT INTO public.seller_verification_requests(seller_id)
      VALUES('${seller}')`), /unique|duplicate/i, "A needs-info request still blocks a second active request");
    await db.query(`UPDATE public.seller_verification_requests SET status='pending' WHERE id='${followup}'`);
    assert.equal(await one(`SELECT count(*)::int AS n FROM public.notifications WHERE recipient_id='${seller}'`, "n"), 3,
      "Seller resubmission is audited without duplicating the review notice");

    await db.exec(`INSERT INTO public.seller_withdrawals(amount,status) VALUES
      (10,'pending'),(20,'processing'),(99,'completed');
      INSERT INTO public.escrow_accounts(escrow_state) VALUES('refund_pending');`);
    const totals = (await rows("SELECT * FROM public.admin_queue_financial_totals()"))[0];
    assert.equal(Number(totals.pending_withdrawals), 2);
    assert.equal(Number(totals.pending_withdrawals_sum), 30);
    assert.equal(Number(totals.refund_pending), 1);
    assert.equal(Number(totals.refund_reserve_sum), 0);

    const firstRefund = "99999999-9999-4999-8999-999999999999";
    const secondRefund = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    await db.exec(`UPDATE public.profiles SET escrow_balance=60 WHERE id='${seller}';
      INSERT INTO public.orders(id,order_number,buyer_id,seller_id,seller_net_amount,status)
        VALUES('${firstRefund}','EFM-001','${joined}','${seller}',80,'refunded');
      INSERT INTO public.escrow_accounts(order_id,buyer_id,seller_id,net_amount,initial_release_amount,held_amount,escrow_state)
        VALUES('${firstRefund}','${joined}','${seller}',80,20,60,'refund_pending');`);
    await db.query("SELECT set_config('request.jwt.claim.role','authenticated',false)");
    await assert.rejects(db.query(`SELECT public.complete_manual_buyer_refund('${firstRefund}','${admin}','TKL8A7P2M1')`), /Service role required/);
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    await assert.rejects(db.query(`SELECT public.complete_manual_buyer_refund('${firstRefund}','${seller}','TKL8A7P2M1')`), /active administrator/);
    assert.equal(Number(await one(`SELECT public.complete_manual_buyer_refund('${firstRefund}','${admin}','TKL8A7P2M1') AS amount`, "amount")), 60);
    assert.equal(Number(await one(`SELECT escrow_balance FROM public.profiles WHERE id='${seller}'`, "escrow_balance")), 0);
    assert.equal(await one(`SELECT escrow_state FROM public.escrow_accounts WHERE order_id='${firstRefund}'`, "escrow_state"), "refunded");
    assert.equal(Number(await one(`SELECT count(*) AS n FROM public.escrow_transactions WHERE action_type='refund_to_buyer'`, "n")), 1);
    assert.equal(Number(await one(`SELECT count(*) AS n FROM public.notifications WHERE recipient_id='${joined}'`, "n")), 1);
    assert.equal(Number(await one(`SELECT count(*) AS n FROM public.audit_logs WHERE action='ESCROW_MANUAL_REFUND_COMPLETED'`, "n")), 1);
    await assert.rejects(db.query(`SELECT public.complete_manual_buyer_refund('${firstRefund}','${admin}','TKL8A7P2M1')`), /Refund state changed/);

    await db.exec(`INSERT INTO public.orders(id,order_number,buyer_id,seller_id,seller_net_amount,status)
        VALUES('${secondRefund}','EFM-002','${joined}','${seller}',10,'refunded');
      INSERT INTO public.escrow_accounts(order_id,buyer_id,seller_id,net_amount,initial_release_amount,held_amount,escrow_state)
        VALUES('${secondRefund}','${joined}','${seller}',10,0,10,'refund_pending');`);
    await assert.rejects(db.query(`SELECT public.complete_manual_buyer_refund('${secondRefund}','${admin}','REF2SAFE')`), /reserve is insufficient/);
    assert.equal(await one(`SELECT escrow_state FROM public.escrow_accounts WHERE order_id='${secondRefund}'`, "escrow_state"), "refund_pending");
    await db.query(`UPDATE public.profiles SET escrow_balance=10 WHERE id='${seller}'`);
    await assert.rejects(db.query(`SELECT public.complete_manual_buyer_refund('${secondRefund}','${admin}','TKL8A7P2M1')`), /duplicate|unique/i,
      "A duplicate receipt must roll back the reserve debit, escrow status, transaction and notice");
    assert.equal(Number(await one(`SELECT escrow_balance FROM public.profiles WHERE id='${seller}'`, "escrow_balance")), 10);
    assert.equal(await one(`SELECT escrow_state FROM public.escrow_accounts WHERE order_id='${secondRefund}'`, "escrow_state"), "refund_pending");
    assert.equal(Number(await one(`SELECT count(*) AS n FROM public.escrow_transactions WHERE action_type='refund_to_buyer'`, "n")), 1);
    assert.equal(Number(await one(`SELECT count(*) AS n FROM public.notifications WHERE recipient_id='${joined}'`, "n")), 1);
    assert.equal(Number(await one(`SELECT count(*) AS n FROM public.audit_logs WHERE action='ESCROW_MANUAL_REFUND_COMPLETED'`, "n")), 1);
    // A post-release case with no remaining hold must not debit the already
    // released seller portion or pretend the platform sent a buyer refund.
    const noReserveOrder = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    await db.exec(`INSERT INTO public.orders(id,order_number,buyer_id,seller_id,seller_net_amount,status)
        VALUES('${noReserveOrder}','EFM-003','${joined}','${seller}',30,'refunded');
      INSERT INTO public.escrow_accounts(order_id,buyer_id,seller_id,net_amount,initial_release_amount,held_amount,escrow_state)
        VALUES('${noReserveOrder}','${joined}','${seller}',30,30,0,'refund_pending');`);
    await assert.rejects(db.query(`SELECT public.complete_manual_buyer_refund('${noReserveOrder}','${admin}','REF3SAFE')`), /No valid held reserve/);
    assert.equal(Number(await one(`SELECT escrow_balance FROM public.profiles WHERE id='${seller}'`, "escrow_balance")), 10);
    assert.equal(await one(`SELECT escrow_state FROM public.escrow_accounts WHERE order_id='${noReserveOrder}'`, "escrow_state"), "refund_pending");
    const remainingReserves = (await rows("SELECT * FROM public.admin_queue_financial_totals()"))[0];
    assert.equal(Number(remainingReserves.refund_pending), 3);
    assert.equal(Number(remainingReserves.refund_reserve_sum), 10,
      "Refund sums include held seller reserves, not already released portions or buyer gross");

    // The production RPCs allow some completed/zero-held claims. Its *new*
    // service-only wrappers lock the same rows before delegating and refuse
    // those states, including at resolution. These are stubbed underlying RPCs;
    // a real-schema, real-money-trigger rehearsal is still required.
    assert.equal(await one(`SELECT has_function_privilege('service_role',
      'public.open_account_recall_claim(uuid,uuid,text,text[],text)', 'EXECUTE') AS allowed`, "allowed"), false);
    assert.equal(await one(`SELECT has_function_privilege('service_role',
      'public.resolve_account_recall_claim(uuid,uuid,text,text)', 'EXECUTE') AS allowed`, "allowed"), false);
    assert.equal(await one(`SELECT has_function_privilege('service_role',
      'public.open_reserved_account_recall_claim(uuid,uuid,text,text[],text)', 'EXECUTE') AS allowed`, "allowed"), true);
    const recallOrder = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    await db.exec(`INSERT INTO public.orders(id,order_number,buyer_id,seller_id,seller_net_amount,status)
        VALUES('${recallOrder}','EFM-RC','${joined}','${seller}',100,'completed');
      INSERT INTO public.escrow_accounts(order_id,buyer_id,seller_id,net_amount,initial_release_amount,
        held_amount,escrow_state,recall_deadline)
        VALUES('${recallOrder}','${joined}','${seller}',20,80,20,'completed',now()+interval '1 day');`);
    const openRecall = `SELECT public.open_reserved_account_recall_claim('${recallOrder}',
      '${joined}','A test-only buyer reported this account was recovered.') AS claim_id`;
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    await assert.rejects(db.query(openRecall), /active recovery window/);
    await db.exec(`UPDATE public.orders SET status='recall_window' WHERE id='${recallOrder}';
      UPDATE public.escrow_accounts SET escrow_state='recall_window', held_amount=0,
        initial_release_amount=100 WHERE order_id='${recallOrder}';`);
    await assert.rejects(db.query(openRecall), /positive held reserve/);
    await db.query(`UPDATE public.escrow_accounts SET held_amount=20, initial_release_amount=80,
      recall_deadline=now()-interval '1 hour' WHERE order_id='${recallOrder}'`);
    await assert.rejects(db.query(openRecall), /active recovery window/);
    await db.query(`UPDATE public.escrow_accounts SET recall_deadline=now()+interval '1 day'
      WHERE order_id='${recallOrder}'`);
    await db.query("SELECT set_config('request.jwt.claim.role','authenticated',false)");
    await assert.rejects(db.query(openRecall), /Service role required/);
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    const claimId = await one(openRecall, "claim_id");
    assert.ok(claimId);
    assert.equal(await one(`SELECT status FROM public.orders WHERE id='${recallOrder}'`, "status"), "disputed");
    assert.equal(await one(`SELECT count(*)::int AS n FROM public.account_recall_claims WHERE order_id='${recallOrder}'`, "n"), 1);
    await db.query(`UPDATE public.account_recall_claims SET claimed_amount=0 WHERE id='${claimId}'`);
    await assert.rejects(db.query(`SELECT public.resolve_reserved_account_recall_claim('${claimId}',
      '${admin}','upheld','Independent check confirms account loss after transfer')`), /No matching held reserve/);
    assert.equal(await one(`SELECT status FROM public.account_recall_claims WHERE id='${claimId}'`, "status"), "open");
    await db.query(`UPDATE public.account_recall_claims SET claimed_amount=20 WHERE id='${claimId}'`);
    await db.query(`SELECT public.resolve_reserved_account_recall_claim('${claimId}',
      '${admin}','rejected','Independent review found no account recovery evidence')`);
    assert.equal(await one(`SELECT status FROM public.account_recall_claims WHERE id='${claimId}'`, "status"), "rejected");

    const mailInvite = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    await db.query(`INSERT INTO public.user_invitations(id,inviter_id,invitee_email,code,status)
      VALUES('${mailInvite}','${admin}','friend@example.com','inv_mail','sent')`);
    const confirmedMailCount = `SELECT count(*)::int AS n FROM public.user_invitations
      WHERE status='sent' AND provider_accepted_at IS NOT NULL`;
    assert.equal(await one(confirmedMailCount, "n"), 0, "A queued/unconfirmed email is not a sent invitation");
    await assert.rejects(db.query(`UPDATE public.user_invitations SET provider_accepted_at=now() WHERE id='${mailInvite}'`),
      /user_invitations_receipt_requires_provider_id/);
    await db.query(`UPDATE public.user_invitations SET provider_accepted_at=now(), provider_message_id='provider-test-id-1'
      WHERE id='${mailInvite}'`);
    assert.equal(await one(confirmedMailCount, "n"), 1);
    await db.query(`UPDATE public.user_invitations SET status='delivery_failed' WHERE id='${mailInvite}'`);
    assert.equal(await one(confirmedMailCount, "n"), 0);

    await db.query(`INSERT INTO public.user_invitations(id,inviter_id,invitee_email,code,status)
      VALUES('${report}','${admin}','new@example.com','inv_test','sent')`);
    await db.query("SELECT set_config('request.jwt.claim.role','service_role',false)");
    assert.equal(await one(`SELECT public.record_verified_referral('${joined}','${admin}',
      now()-interval '1 minute','${report}') AS outcome`, "outcome"), "recorded");
    assert.equal(await one(`SELECT public.record_verified_referral('${joined}','${admin}',
      now()-interval '1 minute','${report}') AS outcome`, "outcome"), "already_recorded");
    assert.equal(await one(`SELECT status FROM public.user_invitations WHERE joined_user_id='${joined}'`, "status"), "joined");
    await db.query("SELECT set_config('request.jwt.claim.role','authenticated',false)");
    await assert.rejects(db.query(`SELECT public.record_verified_referral('${joined}','${admin}',now())`), /Service role required/);

    await db.exec(`INSERT INTO public.news_articles(id,is_published,created_at) VALUES
      ('${article}',true,now()-interval '1 day'),
      ('77777777-7777-4777-8777-777777777777',false,now()-interval '1 day'),
      ('88888888-8888-4888-8888-888888888888',true,now()+interval '1 day');`);
    await db.query(`SELECT public.record_news_article_view('${article}')`);
    await db.query(`SELECT public.record_news_article_view('${article}')`);
    await db.query("SELECT public.record_news_article_view('77777777-7777-4777-8777-777777777777')");
    await db.query("SELECT public.record_news_article_view('88888888-8888-4888-8888-888888888888')");
    assert.equal(await one(`SELECT views_count FROM public.news_articles WHERE id='${article}'`, "views_count"), 2);
    assert.equal(await one("SELECT sum(views_count)::int AS n FROM public.news_articles", "n"), 2);
  } finally {
    await db.close();
  }
});

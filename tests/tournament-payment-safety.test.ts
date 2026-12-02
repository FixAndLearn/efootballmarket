import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";

// Synthetic fixture only: neither a live schema rehearsal nor a provider test.
const migration = fs.readFileSync(path.join(process.cwd(), "supabase/migrations/20261201175800_pause_ambiguous_tournament_payments.sql"), "utf8");
const moneySql = fs.readFileSync(path.join(process.cwd(), "supabase/migrations/20261114184512_secure_money_action_rpcs.sql"), "utf8");
const rpcStart = moneySql.indexOf("CREATE OR REPLACE FUNCTION public.register_tournament_participant_atomic(");
const rpcEnd = moneySql.indexOf("REVOKE ALL PRIVILEGES ON FUNCTION public.register_tournament_participant_atomic", rpcStart);
const registrationRpc = moneySql.slice(rpcStart, rpcEnd);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("tournament payment guards stop both stores and roll back wallet debit on prior attempts", async () => {
  const db = new PGlite();
  try {
    assert.ok(rpcStart >= 0 && rpcEnd > rpcStart);
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE TABLE tournaments(id uuid PRIMARY KEY, entry_fee_kes numeric, status text, max_players int, registered_count int DEFAULT 0, updated_at timestamptz DEFAULT now());
      CREATE TABLE profiles(id uuid PRIMARY KEY, available_balance numeric, is_suspended boolean DEFAULT false, updated_at timestamptz DEFAULT now());
      CREATE TABLE tournament_participants(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tournament_id uuid, user_id uuid, gamer_tag text, friend_id text, phone_number text, payment_status text, payment_method text, amount_paid numeric, seed int, created_at timestamptz DEFAULT now());
      CREATE TABLE tournament_payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tournament_id uuid, user_id uuid, friend_id text, status text);
      CREATE TABLE tournament_runtime_state(record_type text, record_id text, tournament_id text, user_id text, payload jsonb, PRIMARY KEY(record_type, record_id));
      INSERT INTO tournaments(id, entry_fee_kes, status, max_players) VALUES ('${id(1)}', 500, 'registration_open', 20), ('${id(2)}', 0, 'registration_open', 20);
      INSERT INTO profiles(id,available_balance) VALUES ('${id(10)}',1000), ('${id(11)}',1000), ('${id(12)}',1000), ('${id(13)}',1000), ('${id(14)}',1000);
      INSERT INTO tournament_payments(tournament_id,user_id,friend_id,status) VALUES ('${id(1)}','${id(10)}','Earlier-ID','failed');
      INSERT INTO tournament_runtime_state(record_type,record_id,tournament_id,user_id,payload) VALUES ('payment','old','${id(1)}','${id(11)}','{"friend_id":"Shared-ID"}');
    `);
    await db.exec(registrationRpc);
    await db.exec(migration);
    await assert.rejects(db.exec(`INSERT INTO tournament_payments(tournament_id,user_id,friend_id,status) VALUES ('${id(1)}','${id(12)}','new','pending')`), /prompts are paused/);
    await assert.rejects(db.exec(`INSERT INTO tournament_runtime_state(record_type,record_id,tournament_id,payload) VALUES ('payment','new','${id(1)}','{}')`), /prompts are paused/);
    // Unrelated runtime data and existing attempt updates still work.
    await db.exec(`INSERT INTO tournament_runtime_state(record_type,record_id,tournament_id,payload) VALUES ('tournament','snapshot','${id(1)}','{}'); UPDATE tournament_payments SET status='completed' WHERE user_id='${id(10)}'`);
    const register = (t: number, user: number, friend: string, method: string) =>
      `SELECT register_tournament_participant_atomic('${id(t)}','${id(user)}','Player','${friend}','254712345678','${method}')`;
    await assert.rejects(db.query(register(1, 10, "different-id", "wallet")), /prior tournament M-Pesa request/);
    await assert.rejects(db.query(register(1, 12, "  earlier-id  ", "wallet")), /prior tournament M-Pesa request/);
    await assert.rejects(db.query(register(1, 11, "other-id", "wallet")), /prior tournament M-Pesa request/);
    await assert.rejects(db.query(register(1, 13, " shared-id ", "wallet")), /prior tournament M-Pesa request/);
    const balances = await db.query<{ available_balance: string }>(`SELECT available_balance FROM profiles WHERE id IN ('${id(10)}','${id(11)}','${id(12)}','${id(13)}')`);
    assert.ok(balances.rows.every(r => Number(r.available_balance) === 1000), "A rejected registration rolls back the debit");
    assert.equal((await db.query(`SELECT * FROM tournament_participants`)).rows.length, 0);
    await db.query(register(1, 14, "new-id", "wallet"));
    assert.equal(Number((await db.query<{ available_balance: string }>(`SELECT available_balance FROM profiles WHERE id='${id(14)}'`)).rows[0].available_balance), 500);
    await db.query(register(2, 10, "free-id", "free"));
    // Existing verified M-Pesa settlement can insert/update participants.
    await db.exec(`INSERT INTO tournament_participants(tournament_id,user_id,friend_id,payment_status,payment_method,amount_paid) VALUES ('${id(1)}','${id(10)}','Earlier-ID','paid','mpesa_stk',500); UPDATE tournament_participants SET gamer_tag='Updated' WHERE user_id='${id(14)}' AND tournament_id='${id(1)}'`);
    await assert.rejects(db.exec(`UPDATE tournament_participants SET payment_method='wallet' WHERE user_id='${id(10)}'`), /prior tournament M-Pesa request/);
  } finally { await db.close(); }
});

const service = require("@/services/tournamentService") as { TournamentService: any };
const limiter = require("@/lib/security/rateLimiter") as { checkRateLimit: any };
const server = require("@/lib/supabase/server") as { createServerSupabaseClient: any };
const provider = require("@/lib/mpesa/client") as { mpesaClient: any };
const statusRoute: typeof import("@/app/api/tournaments/payment-status/route") = require("@/app/api/tournaments/payment-status/route");
const pausedRoute: typeof import("@/app/api/tournaments/stkpush/route") = require("@/app/api/tournaments/stkpush/route");
const callback: typeof import("@/app/api/payments/mpesa/callback/route") = require("@/app/api/payments/mpesa/callback/route");

test("paused tournament initiation and ambiguous status/callback never mark failure or send a new prompt", async () => {
  const mpesa = provider.mpesaClient;
  const original = {
    rate: limiter.checkRateLimit, server: server.createServerSupabaseClient,
    payment: service.TournamentService.getTournamentPayment, tournament: service.TournamentService.getTournamentById,
    supports: mpesa.supportsIncomingStatusChecks, status: mpesa.checkIncomingPaymentStatus,
    callbackProvider: mpesa.getCallbackProvider, parse: mpesa.parseCallback,
    secret: process.env.MPESA_WEBHOOK_SECRET,
  };
  let providerChecks = 0;
  const payment = { id: id(30), tournament_id: id(1), user_id: id(10), friend_id: "friend", status: "pending", amount: 500, checkout_request_id: "CHK-123", merchant_request_id: "MER-123" };
  try {
    limiter.checkRateLimit = async () => ({ success: true });
    server.createServerSupabaseClient = async () => ({ auth: { getUser: async () => ({ data: { user: { id: id(10) } } }) } });
    service.TournamentService.getTournamentPayment = async () => payment;
    service.TournamentService.getTournamentById = async () => ({ id: id(1), entry_fee_kes: 500 });
    mpesa.supportsIncomingStatusChecks = () => true;
    mpesa.checkIncomingPaymentStatus = async () => { providerChecks++; return { isSuccess: false, resultCode: 1037, resultDesc: "Timeout" }; };
    const paused = await pausedRoute.POST();
    assert.equal(paused.status, 409);
    assert.equal((await paused.json()).code, "TOURNAMENT_STK_PAUSED");
    assert.equal(providerChecks, 0);
    const response = await statusRoute.GET(new NextRequest("https://example.test/api/tournaments/payment-status?checkoutRequestId=CHK-123&forceCheck=true"));
    const data = await response.json();
    assert.equal(data.status, "pending");
    assert.equal(data.needsReconciliation, true);
    assert.equal(data.hasPriorAttempt, true);
    assert.equal(data.checkoutRequestId, "CHK-123");
    assert.equal(payment.status, "pending");
    payment.status = "failed"; // A historical local failure is not proof of non-payment.
    const earlierFailed = await statusRoute.GET(new NextRequest("https://example.test/api/tournaments/payment-status?checkoutRequestId=CHK-123"));
    const earlierData = await earlierFailed.json();
    assert.equal(earlierData.status, "pending");
    assert.equal(earlierData.needsReconciliation, true);
    assert.equal(payment.status, "failed", "A status check must not rewrite historical evidence");
    payment.status = "pending";
    process.env.MPESA_WEBHOOK_SECRET = "synthetic-secret";
    mpesa.getCallbackProvider = () => "safaricom";
    mpesa.parseCallback = () => ({ checkoutRequestId: "CHK-123", merchantRequestId: "MER-123", isSuccess: false, resultCode: 1037 });
    const callbackResponse = await callback.POST(new NextRequest("https://example.test/api/payments/mpesa/callback?secret=synthetic-secret", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
    assert.equal(callbackResponse.status, 503);
    assert.match((await callbackResponse.json()).ResultDesc, /reconciliation/);
    assert.equal(payment.status, "pending");
  } finally {
    limiter.checkRateLimit = original.rate; server.createServerSupabaseClient = original.server;
    service.TournamentService.getTournamentPayment = original.payment; service.TournamentService.getTournamentById = original.tournament;
    mpesa.supportsIncomingStatusChecks = original.supports; mpesa.checkIncomingPaymentStatus = original.status;
    mpesa.getCallbackProvider = original.callbackProvider; mpesa.parseCallback = original.parse;
    if (original.secret === undefined) delete process.env.MPESA_WEBHOOK_SECRET; else process.env.MPESA_WEBHOOK_SECRET = original.secret;
  }
});

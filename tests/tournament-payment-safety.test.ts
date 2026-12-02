import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";

// Synthetic fixture only: neither a live schema rehearsal nor a provider test.
const migration = fs.readFileSync(path.join(process.cwd(), "supabase/migrations/20261202114333_pause_ambiguous_tournament_payments.sql"), "utf8");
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
    payment: service.TournamentService.getTournamentPayment, tournament: service.TournamentService.getAuthoritativeTournamentForPayment,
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
    service.TournamentService.getAuthoritativeTournamentForPayment = async () => ({ id: id(1), entry_fee_kes: 500 });
    mpesa.supportsIncomingStatusChecks = () => true;
    mpesa.checkIncomingPaymentStatus = async () => { providerChecks++; return { isSuccess: false, resultCode: 1037, resultDesc: "Timeout" }; };
    const paused = await pausedRoute.POST(new NextRequest("https://example.test/api/tournaments/stkpush", { method: "POST" }));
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
    service.TournamentService.getTournamentPayment = original.payment; service.TournamentService.getAuthoritativeTournamentForPayment = original.tournament;
    mpesa.supportsIncomingStatusChecks = original.supports; mpesa.checkIncomingPaymentStatus = original.status;
    mpesa.getCallbackProvider = original.callbackProvider; mpesa.parseCallback = original.parse;
    if (original.secret === undefined) delete process.env.MPESA_WEBHOOK_SECRET; else process.env.MPESA_WEBHOOK_SECRET = original.secret;
  }
});

test("tournament provider references require the authoritative intent and cannot be overwritten", async () => {
  const admin = require("@/lib/supabase/admin") as { createAdminClient: any; hasServiceRoleKey: any };
  const runtime = require("@/lib/tournaments/runtimeState") as { updateSharedTournamentPayment: any };
  const original = { client: admin.createAdminClient, hasKey: admin.hasServiceRoleKey, shared: runtime.updateSharedTournamentPayment };
  const intent = { id: id(40), tournament_id: id(1), user_id: id(10),
    gamer_tag: "Player", friend_id: "friend", phone_number: "254712345678", amount: 500,
    checkout_request_id: id(41), merchant_request_id: null, status: "pending" };
  let mode: "fail" | "stale" | "success" = "fail";
  let writes = 0;
  let sharedWrites = 0;
  let sharedFails = false;
  let sharedCurrent: any = { ...intent };
  let sharedOptions: any;
  let recordedPredicates: unknown[][] = [];
  try {
    admin.hasServiceRoleKey = () => true;
    admin.createAdminClient = () => ({ from: (table: string) => {
      assert.equal(table, "tournament_payments");
      return { update: (update: any) => {
        writes++;
        recordedPredicates = [];
        const query: any = {
          eq: (name: string, value: unknown) => { recordedPredicates.push(["eq", name, value]); return query; },
          is: (name: string, value: unknown) => { recordedPredicates.push(["is", name, value]); return query; },
          select: () => query,
          maybeSingle: async () => mode === "fail" ? { data: null, error: { message: "synthetic failure" } }
            : mode === "stale" ? { data: null, error: null }
            : { data: { ...intent, ...update }, error: null },
        };
        return query;
      } };
    } });
    runtime.updateSharedTournamentPayment = async (_seed: any, update: (v: any) => any, options: any) => {
      sharedWrites++;
      sharedOptions = options;
      if (sharedFails) throw new Error("synthetic snapshot failure");
      sharedCurrent = update(sharedCurrent);
      return sharedCurrent;
    };

    await assert.rejects(service.TournamentService.attachTournamentPaymentRequestIds(intent, "provider-id", "merchant-id"), /may have been sent.*could not be saved/);
    assert.equal(sharedWrites, 0, "A writable shared snapshot cannot make a failed authoritative write look successful");
    mode = "stale";
    await assert.rejects(service.TournamentService.attachTournamentPaymentRequestIds(intent, "provider-id", "merchant-id"), /could not be saved/);
    assert.equal(sharedWrites, 0, "A lost compare-and-set must not update the snapshot");
    assert.deepEqual(recordedPredicates, [["eq", "id", id(40)], ["eq", "status", "pending"],
      ["eq", "checkout_request_id", id(41)], ["is", "merchant_request_id", null]]);
    mode = "success";
    const saved = await service.TournamentService.attachTournamentPaymentRequestIds(intent, "provider-id", "merchant-id");
    assert.equal(saved.checkout_request_id, "provider-id");
    assert.equal(saved.merchant_request_id, "merchant-id");
    assert.equal(sharedWrites, 1);
    assert.equal(sharedCurrent.checkout_request_id, "provider-id");
    assert.deepEqual(sharedOptions, { insertIfMissing: false });
    sharedCurrent = { ...intent, status: "completed", checkout_request_id: "settled-id" };
    await service.TournamentService.attachTournamentPaymentRequestIds(intent, "provider-3", "merchant-3");
    assert.equal(sharedCurrent.status, "completed", "A settled snapshot cannot be rewound by an attachment");
    assert.equal(sharedCurrent.checkout_request_id, "settled-id");
    await assert.rejects(service.TournamentService.attachTournamentPaymentRequestIds(saved, "replacement-id", "replacement-merchant"), /already linked/);
    sharedFails = true;
    const authoritative = await service.TournamentService.attachTournamentPaymentRequestIds(intent, "provider-2", "merchant-2");
    assert.equal(authoritative.checkout_request_id, "provider-2", "A failed secondary snapshot does not erase a confirmed authoritative write");
    const previousWrites = writes;
    await assert.rejects(service.TournamentService.attachTournamentPaymentRequestIds(intent, "bad reference", "merchant-id"), /reference is invalid/);
    await assert.rejects(service.TournamentService.attachTournamentPaymentRequestIds(intent, "x".repeat(81), "merchant-id"), /reference is invalid/);
    await assert.rejects(service.TournamentService.attachTournamentPaymentRequestIds(intent, "provider-id", "invalid/id"), /reference is invalid/);
    assert.equal(writes, previousWrites, "Invalid provider IDs cannot be silently truncated or rewritten");
    admin.hasServiceRoleKey = () => false;
    await assert.rejects(service.TournamentService.attachTournamentPaymentRequestIds(intent, "provider-id", "merchant-id"), /secure payment storage is unavailable/);
  } finally {
    admin.createAdminClient = original.client; admin.hasServiceRoleKey = original.hasKey;
    runtime.updateSharedTournamentPayment = original.shared;
  }
});

test("prepared tournament intent requires a matching durable reservation and never calls a provider", async () => {
  const admin = require("@/lib/supabase/admin") as { createAdminClient: any; hasServiceRoleKey: any };
  const original = { client: admin.createAdminClient, hasKey: admin.hasServiceRoleKey };
  const input = { tournamentId: id(1), userId: id(10), gamerTag: " Player ", friendId: " Friend ", phoneNumber: "254712345678", expectedFee: 500 };
  const payment = { id: id(40), tournament_id: id(1), user_id: id(10), gamer_tag: "Player", friend_id: "Friend", phone_number: input.phoneNumber, amount: 500, checkout_request_id: id(41), merchant_request_id: null, status: "pending" };
  let result: any = { data: { payment, participant_id: id(42) }, error: null };
  let calls = 0;
  try {
    admin.hasServiceRoleKey = () => true;
    admin.createAdminClient = () => ({ rpc: async (name: string, args: any) => {
      calls++;
      assert.equal(name, "prepare_tournament_mpesa_intent_v3");
      assert.equal(args.p_user_id, input.userId);
      return result;
    } });
    const saved = await service.TournamentService.prepareTournamentMpesaIntent(input);
    assert.equal(saved.payment.checkout_request_id, id(41));
    assert.equal(saved.participantId, id(42));
    result = { data: { payment: { ...payment, user_id: id(11) }, participant_id: id(42) }, error: null };
    await assert.rejects(service.TournamentService.prepareTournamentMpesaIntent(input), /contact support before retrying/);
    result = { data: null, error: { message: "unavailable" } };
    await assert.rejects(service.TournamentService.prepareTournamentMpesaIntent(input), /contact support before retrying/);
    assert.equal(calls, 3);
    admin.hasServiceRoleKey = () => false;
    await assert.rejects(service.TournamentService.prepareTournamentMpesaIntent(input), /unavailable/);
    assert.equal(calls, 3);
  } finally { admin.createAdminClient = original.client; admin.hasServiceRoleKey = original.hasKey; }
});

test("an early callback without linked provider IDs remains unresolved rather than acknowledged", async () => {
  const admin = require("@/lib/supabase/admin") as { createAdminClient: any };
  const mpesa = provider.mpesaClient;
  const original = { rate: limiter.checkRateLimit, admin: admin.createAdminClient,
    payment: service.TournamentService.getTournamentPayment, callbackProvider: mpesa.getCallbackProvider,
    parse: mpesa.parseCallback, secret: process.env.MPESA_WEBHOOK_SECRET };
  let checks = 0;
  try {
    limiter.checkRateLimit = async () => ({ success: true });
    service.TournamentService.getTournamentPayment = async () => null;
    admin.createAdminClient = () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => { checks++; return { data: null, error: null }; } }) }) }) });
    mpesa.getCallbackProvider = () => "safaricom";
    mpesa.parseCallback = () => ({ checkoutRequestId: "CHK-early", merchantRequestId: "MER-early", isSuccess: true, resultCode: 0 });
    process.env.MPESA_WEBHOOK_SECRET = "synthetic-secret";
    const response = await callback.POST(new NextRequest("https://example.test/api/payments/mpesa/callback?secret=synthetic-secret", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
    assert.equal(response.status, 503);
    assert.match((await response.json()).ResultDesc, /not linked yet/);
    assert.equal(checks, 2);
  } finally {
    limiter.checkRateLimit = original.rate; admin.createAdminClient = original.admin;
    service.TournamentService.getTournamentPayment = original.payment;
    mpesa.getCallbackProvider = original.callbackProvider; mpesa.parseCallback = original.parse;
    if (original.secret === undefined) delete process.env.MPESA_WEBHOOK_SECRET; else process.env.MPESA_WEBHOOK_SECRET = original.secret;
  }
});

test("an unlinked internal tournament intent is never queried as a provider transaction", async () => {
  const mpesa = provider.mpesaClient;
  const original = { rate: limiter.checkRateLimit, server: server.createServerSupabaseClient,
    payment: service.TournamentService.getTournamentPayment, supports: mpesa.supportsIncomingStatusChecks,
    status: mpesa.checkIncomingPaymentStatus };
  let checks = 0;
  try {
    limiter.checkRateLimit = async () => ({ success: true });
    server.createServerSupabaseClient = async () => ({ auth: { getUser: async () => ({ data: { user: { id: id(10) } } }) } });
    service.TournamentService.getTournamentPayment = async () => ({ id: id(30), tournament_id: id(1), user_id: id(10), status: "pending", amount: 500, checkout_request_id: id(41), merchant_request_id: null });
    mpesa.supportsIncomingStatusChecks = () => true;
    mpesa.checkIncomingPaymentStatus = async () => { checks++; throw new Error("must not query internal ID"); };
    const response = await statusRoute.GET(new NextRequest(`https://example.test/api/tournaments/payment-status?checkoutRequestId=${id(41)}&forceCheck=true`));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).needsReconciliation, true);
    assert.equal(checks, 0);
  } finally { limiter.checkRateLimit = original.rate; server.createServerSupabaseClient = original.server;
    service.TournamentService.getTournamentPayment = original.payment; mpesa.supportsIncomingStatusChecks = original.supports; mpesa.checkIncomingPaymentStatus = original.status; }
});

test("tournament settlement verification reads the normalized tournament only", async () => {
  const admin = require("@/lib/supabase/admin") as { createAdminClient: any; hasServiceRoleKey: any };
  const runtime = require("@/lib/tournaments/runtimeState") as { getSharedTournamentState: any };
  const original = { client: admin.createAdminClient, key: admin.hasServiceRoleKey, shared: runtime.getSharedTournamentState };
  let sharedReads = 0;
  let failed = false;
  try {
    admin.hasServiceRoleKey = () => true;
    runtime.getSharedTournamentState = async () => { sharedReads++; throw new Error("shared state must not be used"); };
    admin.createAdminClient = () => ({ from: (table: string) => {
      assert.equal(table, "tournaments");
      return { select: () => ({ eq: () => ({ maybeSingle: async () => failed
        ? { data: null, error: { message: "offline" } }
        : { data: { id: id(1), entry_fee_kes: 500, participants: [] }, error: null } }) }) };
    } });
    assert.equal((await service.TournamentService.getAuthoritativeTournamentForPayment(id(1))).id, id(1));
    failed = true;
    assert.equal(await service.TournamentService.getAuthoritativeTournamentForPayment(id(1)), null);
    assert.equal(sharedReads, 0);
  } finally { admin.createAdminClient = original.client; admin.hasServiceRoleKey = original.key; runtime.getSharedTournamentState = original.shared; }
});

test("authenticated early callbacks persist minimal references and remain unacknowledged", async () => {
  const admin = require("@/lib/supabase/admin") as { createAdminClient: any };
  const mpesa = provider.mpesaClient;
  const original = { rate: limiter.checkRateLimit, admin: admin.createAdminClient,
    payment: service.TournamentService.getTournamentPayment, callbackProvider: mpesa.getCallbackProvider,
    parse: mpesa.parseCallback, secret: process.env.PAYWAVE_WEBHOOK_SECRET, inbox: process.env.MPESA_CALLBACK_INBOX_ENABLED };
  let calls = 0; let dbError = false;
  const req = (secret: string) => new NextRequest(`https://example.test/api/payments/mpesa/callback?secret=${secret}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sensitive: "must-not-persist" }) });
  try {
    process.env.MPESA_CALLBACK_INBOX_ENABLED = "true"; process.env.PAYWAVE_WEBHOOK_SECRET = "synthetic-secret";
    limiter.checkRateLimit = async () => ({ success: true });
    service.TournamentService.getTournamentPayment = async () => null;
    admin.createAdminClient = () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
      rpc: async (name: string, args: any) => { calls++; assert.equal(name, "record_unlinked_mpesa_callback"); assert.deepEqual(args, { p_provider: "paywave", p_checkout_id: "CHK-early", p_merchant_id: "MER-early", p_reported_success: true }); return dbError ? { data: null, error: {} } : { data: "00000000-0000-4000-8000-000000000099", error: null }; } });
    mpesa.getCallbackProvider = () => "paywave";
    mpesa.parseCallback = () => ({ checkoutRequestId: "CHK-early", merchantRequestId: "MER-early", isSuccess: true, resultCode: 0, phoneNumber: "private", receiptNumber: "private" });
    assert.equal((await callback.POST(req("wrong"))).status, 401); assert.equal(calls,0);
    assert.equal((await callback.POST(req("synthetic-secret"))).status, 503); assert.equal(calls,1);
    dbError = true;
    const unavailable = await callback.POST(req("synthetic-secret"));
    assert.equal(unavailable.status, 503); assert.match((await unavailable.json()).ResultDesc, /could not be saved/); assert.equal(calls,2);
    delete process.env.MPESA_CALLBACK_INBOX_ENABLED;
    assert.equal((await callback.POST(req("synthetic-secret"))).status,503); assert.equal(calls,2);
  } finally {
    limiter.checkRateLimit = original.rate; admin.createAdminClient = original.admin;
    service.TournamentService.getTournamentPayment = original.payment; mpesa.getCallbackProvider = original.callbackProvider; mpesa.parseCallback = original.parse;
    if (original.secret === undefined) delete process.env.PAYWAVE_WEBHOOK_SECRET; else process.env.PAYWAVE_WEBHOOK_SECRET = original.secret;
    if (original.inbox === undefined) delete process.env.MPESA_CALLBACK_INBOX_ENABLED; else process.env.MPESA_CALLBACK_INBOX_ENABLED = original.inbox;
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const server = require("@/lib/supabase/server") as { createServerSupabaseClient: any };
const admin = require("@/lib/supabase/admin") as { createAdminClient: any; hasServiceRoleKey: any };
const limiter = require("@/lib/security/rateLimiter") as { checkRateLimit: any };
const mpesa = (require("@/lib/mpesa/client") as { mpesaClient: any }).mpesaClient;
const service = (require("@/services/tournamentService") as { TournamentService: any }).TournamentService;
const route: typeof import("@/app/api/tournaments/stkpush/route") = require("@/app/api/tournaments/stkpush/route");
const request = () => new NextRequest("https://example.test/api/tournaments/stkpush", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tournament_id: id(1), gamer_tag: "Player", friend_id: "Friend", phone_number: "0712345678" }) });

test("v3 sends at most one request after an atomic reservation and retains ambiguous outcomes", async () => {
  const original = { server: server.createServerSupabaseClient, client: admin.createAdminClient, key: admin.hasServiceRoleKey, rate: limiter.checkRateLimit,
    provider: mpesa.getIncomingPaymentProvider, configured: mpesa.isIncomingProviderConfigured, supports: mpesa.supportsIncomingStatusChecks,
    send: mpesa.initiateStkPush, reserve: service.prepareTournamentMpesaIntent, attach: service.attachTournamentPaymentRequestIds,
    flag: process.env.TOURNAMENT_MPESA_V3_ENABLED, inbox: process.env.MPESA_CALLBACK_INBOX_ENABLED, secret: process.env.PAYWAVE_WEBHOOK_SECRET };
  let calls = 0; let reserves = 0; let links = 0; let fail: "none" | "inbox" | "reserve" | "send" | "attach" = "none";
  const payment = { id: id(40), tournament_id: id(1), user_id: id(10), checkout_request_id: id(41), status: "pending", amount: 500 };
  try {
    delete process.env.TOURNAMENT_MPESA_V3_ENABLED;
    assert.equal((await route.POST(request())).status, 409);
    process.env.TOURNAMENT_MPESA_V3_ENABLED = "true";
    delete process.env.MPESA_CALLBACK_INBOX_ENABLED;
    assert.equal((await route.POST(request())).status, 409);
    process.env.MPESA_CALLBACK_INBOX_ENABLED = "true"; process.env.PAYWAVE_WEBHOOK_SECRET = "test-secret";
    limiter.checkRateLimit = async () => ({ success: true });
    server.createServerSupabaseClient = async () => ({ auth: { getUser: async () => ({ data: { user: { id: id(10) } }, error: null }) } });
    admin.hasServiceRoleKey = () => true;
    admin.createAdminClient = () => ({ rpc: async () => fail === "inbox" ? { data: null, error: {} } : { data: true, error: null }, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: id(1), entry_fee_kes: 500 }, error: null }) }) }) }) });
    mpesa.getIncomingPaymentProvider = () => "paywave"; mpesa.isIncomingProviderConfigured = () => true; mpesa.supportsIncomingStatusChecks = () => true;
    service.prepareTournamentMpesaIntent = async (params: any) => { reserves++; assert.equal(params.userId, id(10)); assert.equal(params.phoneNumber, "254712345678"); if (fail === "reserve") throw new Error("ambiguous db failure"); return { payment, participantId: id(42) }; };
    mpesa.initiateStkPush = async (params: any) => { calls++; assert.equal(params.orderNumber, id(41)); if (fail === "send") throw new Error("provider timeout"); return { ResponseCode: "0", CheckoutRequestID: "provider-id", MerchantRequestID: "merchant-id" }; };
    service.attachTournamentPaymentRequestIds = async () => { links++; if (fail === "attach") throw new Error("write failure"); return { ...payment, checkout_request_id: "provider-id" }; };
    fail = "inbox";
    assert.equal((await route.POST(request())).status, 503); assert.equal(calls, 0); assert.equal(reserves, 0);
    fail = "reserve";
    assert.equal((await route.POST(request())).status, 409); assert.equal(calls, 0);
    fail = "send";
    const timeout = await route.POST(request()); assert.equal(timeout.status, 202); assert.equal((await timeout.json()).needsReconciliation, true); assert.equal(calls, 1); assert.equal(links, 0);
    fail = "attach";
    const attach = await route.POST(request()); assert.equal(attach.status, 202); assert.equal((await attach.json()).reference, id(41)); assert.equal(calls, 2); assert.equal(links, 1);
    fail = "none";
    const ok = await route.POST(request()); assert.equal(ok.status, 200); assert.equal((await ok.json()).checkoutRequestId, "provider-id"); assert.equal(calls, 3); assert.equal(reserves, 4);
    // This mock exercises one call per invocation. The SQL tests separately
    // enforce that another invocation cannot obtain a second reservation.
  } finally {
    server.createServerSupabaseClient = original.server; admin.createAdminClient = original.client; admin.hasServiceRoleKey = original.key; limiter.checkRateLimit = original.rate;
    mpesa.getIncomingPaymentProvider = original.provider; mpesa.isIncomingProviderConfigured = original.configured; mpesa.supportsIncomingStatusChecks = original.supports; mpesa.initiateStkPush = original.send;
    service.prepareTournamentMpesaIntent = original.reserve; service.attachTournamentPaymentRequestIds = original.attach;
    if (original.flag === undefined) delete process.env.TOURNAMENT_MPESA_V3_ENABLED; else process.env.TOURNAMENT_MPESA_V3_ENABLED = original.flag;
    if (original.inbox === undefined) delete process.env.MPESA_CALLBACK_INBOX_ENABLED; else process.env.MPESA_CALLBACK_INBOX_ENABLED = original.inbox;
    if (original.secret === undefined) delete process.env.PAYWAVE_WEBHOOK_SECRET; else process.env.PAYWAVE_WEBHOOK_SECRET = original.secret;
  }
});

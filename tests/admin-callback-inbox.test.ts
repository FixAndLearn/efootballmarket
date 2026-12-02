import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
const getRequest = () => new NextRequest("https://example.test/api/admin/payments/callback-inbox");
const auth = require("@/lib/security/adminApi") as { requireAdminContext:any };
const route: typeof import("@/app/api/admin/payments/callback-inbox/route") = require("@/app/api/admin/payments/callback-inbox/route");

test("callback inbox is admin-only, flag-gated and reports truncation and errors", async () => {
  const original = auth.requireAdminContext; const flag = process.env.MPESA_CALLBACK_INBOX_ENABLED;
  let error = false; let count = 101;
  try {
    auth.requireAdminContext = async () => ({ error: new Response("Forbidden", {status: 403}) });
    assert.equal((await route.GET(getRequest())).status,403);
    auth.requireAdminContext = async () => ({ admin: { from: () => ({ select: () => ({ order: () => ({ order: () => ({ range: async () => ({ data: error ? null : [{ id: "event" }], count, error: error ? {} : null }) }) }) }) }) } });
    delete process.env.MPESA_CALLBACK_INBOX_ENABLED;
    assert.equal((await route.GET(getRequest())).status,404);
    process.env.MPESA_CALLBACK_INBOX_ENABLED = "true";
    const response = await route.GET(getRequest()); assert.equal(response.status,200); assert.equal((await response.json()).hasMore,true);
    error = true; assert.equal((await route.GET(getRequest())).status,503);
    error = false; count = -1; assert.equal((await route.GET(getRequest())).status,503);
  } finally { auth.requireAdminContext = original; if (flag === undefined) delete process.env.MPESA_CALLBACK_INBOX_ENABLED; else process.env.MPESA_CALLBACK_INBOX_ENABLED = flag; }
});

test("recovery requires super-admin, audit, exact IDs, provider amount and receipt before settlement", async () => {
  const mpesa = (require("@/lib/mpesa/client") as { mpesaClient:any }).mpesaClient;
  const service = (require("@/services/tournamentService") as { TournamentService:any }).TournamentService;
  const original = { auth: auth.requireAdminContext, flag: process.env.MPESA_CALLBACK_INBOX_ENABLED,
    provider: mpesa.getIncomingPaymentProvider, supports: mpesa.supportsIncomingStatusChecks, status: mpesa.checkIncomingPaymentStatus,
    tournament: service.getAuthoritativeTournamentForPayment, confirm: service.confirmTournamentPayment };
  const eventId = "00000000-0000-4000-8000-000000000001";
  const actorId = "00000000-0000-4000-8000-000000000002";
  const req = () => new Request("https://example.test/api/admin/payments/callback-inbox", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: eventId }) });
  let admin = false, auditFails = false, checkCalls = 0, settlements = 0, audits = 0;
  let event:any = { id: eventId, provider: "paywave", checkout_request_id: "CHK-1", merchant_request_id: "MER-1" };
  let payment:any = { id: "payment", tournament_id: "tournament", status: "pending", checkout_request_id: "CHK-1", merchant_request_id: "MER-1", amount: 500 };
  let result:any = { isSuccess: true, amount: 500, receiptNumber: "AB12345678" };
  try {
    process.env.MPESA_CALLBACK_INBOX_ENABLED = "true";
    auth.requireAdminContext = async () => ({ user: { id: actorId }, isSuperAdmin: admin, admin: {
      from: (table:string) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === "unlinked_mpesa_callback_inbox" ? event : payment, error: null }) }) }) }),
      rpc: async (name:string, args:any) => { audits++; assert.equal(name, "record_unlinked_callback_review"); assert.deepEqual(args, { p_callback_id: eventId, p_actor_id: actorId }); return auditFails ? { data: null, error: {} } : { data: "audit-id", error: null }; },
    } });
    mpesa.getIncomingPaymentProvider = () => "paywave"; mpesa.supportsIncomingStatusChecks = () => true;
    mpesa.checkIncomingPaymentStatus = async (checkout:string, merchant:string) => { checkCalls++; assert.equal(checkout,"CHK-1"); assert.equal(merchant,"MER-1"); return result; };
    service.getAuthoritativeTournamentForPayment = async () => ({ entry_fee_kes: 500 });
    service.confirmTournamentPayment = async (transaction:string, proof:any) => { settlements++; assert.equal(transaction,"CHK-1"); assert.equal(proof.receiptNumber,"AB12345678"); return { success: true }; };
    assert.equal((await route.POST(req())).status,403); assert.equal(audits,0);
    admin = true; auditFails = true;
    assert.equal((await route.POST(req())).status,503); assert.equal(checkCalls,0);
    auditFails = false; payment = { ...payment, merchant_request_id: "OTHER" };
    assert.equal((await route.POST(req())).status,409); assert.equal(checkCalls,0);
    payment = { ...payment, merchant_request_id: "MER-1" }; result = { ...result, amount: 400 };
    assert.equal((await route.POST(req())).status,409); assert.equal(settlements,0);
    result = { ...result, amount: 500, receiptNumber: "invalid" };
    assert.equal((await route.POST(req())).status,409); assert.equal(settlements,0);
    result = { ...result, receiptNumber: "AB12345678" };
    assert.equal((await route.POST(req())).status,200); assert.equal(settlements,1);
    event = { ...event, provider: "safaricom" };
    assert.equal((await route.POST(req())).status,409); assert.equal(settlements,1);
  } finally {
    auth.requireAdminContext = original.auth; mpesa.getIncomingPaymentProvider = original.provider; mpesa.supportsIncomingStatusChecks = original.supports;
    mpesa.checkIncomingPaymentStatus = original.status; service.getAuthoritativeTournamentForPayment = original.tournament; service.confirmTournamentPayment = original.confirm;
    if (original.flag === undefined) delete process.env.MPESA_CALLBACK_INBOX_ENABLED; else process.env.MPESA_CALLBACK_INBOX_ENABLED = original.flag;
  }
});

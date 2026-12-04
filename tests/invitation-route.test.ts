import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

const sender = "11111111-1111-4111-8111-111111111111";
type Invite = { id: string; inviter_id: string; status: string; provider_accepted_at: string | null;
  provider_message_id: string | null; code: string };
class FakeInvitesDb {
  rows: Invite[] = [];
  failReceipt = false;
  from(table: string) {
    const db = this;
    if (table === "profiles") {
      const query = {
        select() { return query; }, eq() { return query; },
        async maybeSingle() { return { data: { id: sender, username: "trusted_seller", first_name: "Safe", last_name: "Seller", is_suspended: false }, error: null }; },
      };
      return query;
    }
    assert.equal(table, "user_invitations");
    let mode: "select" | "insert" | "update" = "select";
    let rowToInsert: Record<string, any> = {};
    let updatePayload: Record<string, any> = {};
    const filters: Array<(row: Invite) => boolean> = [];
    let countExact = false;
    const query = {
      select(_columns: string, options?: { count?: string }) { countExact = options?.count === "exact"; return query; },
      eq(key: keyof Invite, value: unknown) { filters.push((row) => row[key] === value); return query; },
      not(key: keyof Invite, operator: string, value: unknown) {
        assert.equal(key, "provider_accepted_at", "Do not count a queued email as dispatched");
        assert.equal(operator, "is"); assert.equal(value, null);
        filters.push((row) => row[key] !== null);
        return query;
      },
      insert(payload: Record<string, any>) { mode = "insert"; rowToInsert = payload; return query; },
      update(payload: Record<string, any>) { mode = "update"; updatePayload = payload; return query; },
      async single() {
        assert.equal(mode, "insert");
        const row = { id: `00000000-0000-4000-8000-${String(db.rows.length + 1).padStart(12, "0")}`,
          provider_accepted_at: null, provider_message_id: null, ...rowToInsert } as Invite;
        db.rows.push(row);
        return { data: row, error: null };
      },
      async maybeSingle() {
        assert.equal(mode, "update");
        if (db.failReceipt && updatePayload.provider_accepted_at) return { data: null, error: { code: "DB_DOWN" } };
        const row = db.rows.find((item) => filters.every((predicate) => predicate(item)));
        if (row) Object.assign(row, updatePayload);
        return { data: row ? { id: row.id } : null, error: null };
      },
      then(resolve: (value: { data: null; count: number | null; error: null }) => unknown,
        reject?: (reason: unknown) => unknown) {
        if (mode === "update") {
          const row = db.rows.find((item) => filters.every((predicate) => predicate(item)));
          if (row) Object.assign(row, updatePayload);
          return Promise.resolve({ data: null, count: null, error: null }).then(resolve, reject);
        }
        const matches = db.rows.filter((row) => filters.every((predicate) => predicate(row)));
        return Promise.resolve({ data: null, count: countExact ? matches.length : null, error: null }).then(resolve, reject);
      },
    };
    return query;
  }
}

const serverModule = require("@/lib/supabase/server") as { createServerSupabaseClient: () => Promise<unknown> };
const adminModule = require("@/lib/supabase/admin") as { hasServiceRoleKey: () => boolean; createAdminClient: () => unknown };
const rateModule = require("@/lib/security/rateLimiter") as { checkRateLimit: () => Promise<unknown> };
const emailModule = require("@/lib/notifications/emailAlert") as { sendUserInvitationEmail: () => Promise<unknown> };
const original = { server: serverModule.createServerSupabaseClient, admin: adminModule.createAdminClient,
  role: adminModule.hasServiceRoleKey, rate: rateModule.checkRateLimit, email: emailModule.sendUserInvitationEmail };
type Route = typeof import("@/app/api/invite/route");
const route: Route = require("@/app/api/invite/route");
async function withMock(run: (db: FakeInvitesDb, setProvider: (state: "failed" | "accepted" | "missing_id") => void) => Promise<void>) {
  const db = new FakeInvitesDb();
  let provider: "failed" | "accepted" | "missing_id" = "failed";
  serverModule.createServerSupabaseClient = async () => ({ auth: { getUser: async () => ({
    data: { user: { id: sender, email: "sender@example.com" } }, error: null,
  }) } });
  adminModule.hasServiceRoleKey = () => true;
  adminModule.createAdminClient = () => db;
  rateModule.checkRateLimit = async () => ({ success: true });
  emailModule.sendUserInvitationEmail = async () => ({ success: provider !== "failed",
    id: provider === "accepted" ? "provider-accepted-test-01" : undefined });
  try { await run(db, (state) => { provider = state; }); }
  finally {
    serverModule.createServerSupabaseClient = original.server;
    adminModule.hasServiceRoleKey = original.role;
    adminModule.createAdminClient = original.admin;
    rateModule.checkRateLimit = original.rate;
    emailModule.sendUserInvitationEmail = original.email;
  }
}
function send(toEmail: string) {
  return new NextRequest("https://www.efootballmarket.co.ke/api/invite", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ toEmail }),
  });
}
async function count() { const response = await route.GET(); assert.ok(response); return response; }
async function postInvite(toEmail: string) { const response = await route.POST(send(toEmail)); assert.ok(response); return response; }

test("invitation count only includes provider-accepted, database-confirmed dispatches", async () => {
  await withMock(async (db, setProvider) => {
    assert.equal((await (await count()).json()).sent, 0);
    const failed = await postInvite("first@example.com");
    assert.equal(failed.status, 503);
    assert.equal((await failed.json()).delivery, "unavailable");
    assert.equal(db.rows[0].status, "delivery_failed");
    assert.equal((await (await count()).json()).sent, 0);

    setProvider("missing_id");
    const noProviderReceipt = await postInvite("second@example.com");
    assert.equal(noProviderReceipt.status, 503);
    assert.equal((await noProviderReceipt.json()).delivery, "unconfirmed");
    assert.equal(db.rows[1].status, "sent", "An uncertain provider reply leaves a shareable link");
    assert.equal(db.rows[1].provider_accepted_at, null);
    assert.equal((await (await count()).json()).sent, 0);

    setProvider("accepted");
    const confirmed = await postInvite("third@example.com");
    assert.equal(confirmed.status, 200);
    assert.equal((await confirmed.json()).delivery, "email");
    assert.ok(db.rows[2].provider_accepted_at);
    assert.equal(db.rows[2].provider_message_id, "provider-accepted-test-01");
    assert.equal((await (await count()).json()).sent, 1);

    db.failReceipt = true;
    const uncertain = await postInvite("fourth@example.com");
    assert.equal(uncertain.status, 503);
    assert.equal((await uncertain.json()).delivery, "unconfirmed");
    assert.equal(db.rows[3].status, "sent", "A delivered link remains resolvable even if the receipt update fails");
    assert.equal(db.rows[3].provider_accepted_at, null, "But the sent counter cannot include it");
    assert.equal(db.rows[3].provider_message_id, null);
    assert.equal((await (await count()).json()).sent, 1);
  });
});

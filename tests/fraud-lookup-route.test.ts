import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

const summary = "Moderators reviewed the submitted payment evidence and confirmed this incident.";
type Report = {
  id: string; verified_status: string; phone_number: string | null;
  username_alias: string | null; platform_source: string; public_summary: string | null;
  amount_scammed_kes: number; created_at: string;
};
const sample = (i: number): Report => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  verified_status: "verified", phone_number: "+254712345678",
  username_alias: "handle_test", platform_source: "WhatsApp Group +254712345678",
  public_summary: summary, amount_scammed_kes: 900,
  created_at: new Date(Date.UTC(2026, 9, 1, 0, 0, i)).toISOString(),
});

class FakeReportsDb {
  rows: Report[] = [];
  fail = false;
  from(table: string) {
    assert.equal(table, "scammer_reports");
    const db = this;
    const filters: Array<(row: Report) => boolean> = [];
    let countExact = false;
    let limit = 100;
    const query = {
      select(columns: string, options: { count?: string }) {
        assert.equal(columns.includes("incident_summary"), false, "Raw incident narratives must not be selected");
        assert.equal(columns.includes("reporter_contact"), false);
        assert.equal(columns.includes("evidence_notes"), false);
        countExact = options?.count === "exact";
        return query;
      },
      eq(column: keyof Report, value: unknown) {
        filters.push((row) => row[column] === value);
        return query;
      },
      ilike(column: keyof Report, escapedLiteral: string) {
        const literal = escapedLiteral.replace(/\\([%_\\])/g, "$1").toLowerCase();
        filters.push((row) => String(row[column] || "").toLowerCase() === literal);
        return query;
      },
      order() { return query; },
      limit(size: number) { limit = size; return query; },
      then(resolve: (value: { data: Report[] | null; count: number | null; error: { code: string } | null }) => unknown,
        reject?: (reason: unknown) => unknown) {
        const matches = db.rows.filter((row) => filters.every((filter) => filter(row)));
        return Promise.resolve(db.fail
          ? { data: null, count: null, error: { code: "DB_DOWN" } }
          : { data: matches.slice(0, limit), count: countExact ? matches.length : null, error: null }
        ).then(resolve, reject);
      },
    };
    return query;
  }
}

type Route = typeof import("@/app/api/scammers/route");
const adminModule = require("@/lib/supabase/admin") as {
  hasServiceRoleKey: () => boolean; createAdminClient: () => unknown;
};
const rateModule = require("@/lib/security/rateLimiter") as {
  checkRateLimit: () => Promise<unknown>;
};
const originalAdmin = adminModule.createAdminClient;
const originalRole = adminModule.hasServiceRoleKey;
const originalRate = rateModule.checkRateLimit;
const route: Route = require("@/app/api/scammers/route");

async function withMockRoute(run: (db: FakeReportsDb) => Promise<void>) {
  const db = new FakeReportsDb();
  adminModule.hasServiceRoleKey = () => true;
  adminModule.createAdminClient = () => db;
  rateModule.checkRateLimit = async () => ({ success: true });
  try { await run(db); }
  finally {
    adminModule.createAdminClient = originalAdmin;
    adminModule.hasServiceRoleKey = originalRole;
    rateModule.checkRateLimit = originalRate;
  }
}
function req(q: string) {
  return new NextRequest(`https://www.efootballmarket.co.ke/api/scammers?q=${encodeURIComponent(q)}`);
}

test("public incident lookup is exact and paginated, without raw identifiers or private narratives", async () => {
  await withMockRoute(async (db) => {
    const empty = await route.GET(req("0712 345 678"));
    assert.equal(empty.status, 200);
    assert.deepEqual(await empty.json(), { total: 0, limited: false, scammers: [] });
    assert.equal(empty.headers.get("cache-control"), "no-store");

    db.rows = Array.from({ length: 12 }, (_, i) => sample(i + 1));
    db.rows.push({ ...sample(13), verified_status: "pending", phone_number: "+254712345678" });
    const matches = await route.GET(req("@HANDLE_test"));
    assert.equal(matches.status, 200);
    const body = await matches.json();
    assert.equal(body.total, 12);
    assert.equal(body.limited, true);
    assert.equal(body.scammers.length, 10);
    assert.equal(body.scammers[0].username_alias, "handle_test");
    assert.equal(body.scammers[0].platform_source, "WhatsApp");
    assert.equal(body.scammers[0].incident_summary, summary);
    assert.notEqual(body.scammers[0].phone_number, "+254712345678");
    assert.equal(JSON.stringify(body).includes("evidence_notes"), false);
    assert.equal(JSON.stringify(body).includes("reporter_contact"), false);
    assert.equal(JSON.stringify(body).includes("Group +254"), false);
    assert.equal((await route.GET(req("+254799000000"))).status, 200);
    assert.equal((await (await route.GET(req("+254799000000"))).json()).total, 0);
    assert.equal((await route.GET(req("handle_tes"))).status, 200);
    assert.equal((await (await route.GET(req("handle_tes"))).json()).total, 0);
    assert.equal((await route.GET(req("0712"))).status, 400);
  });
});

test("unsafe verified reports and failed counts never become a clean result", async () => {
  await withMockRoute(async (db) => {
    db.rows = [{ ...sample(1), public_summary: null }];
    assert.equal((await route.GET(req("0712345678"))).status, 503,
      "A legacy verified row with no public-safe summary must not disappear from lookup results");
    db.rows[0].public_summary = "Email me at name@example.org about this incident!";
    assert.equal((await route.GET(req("0712345678"))).status, 503);
    db.fail = true;
    assert.equal((await route.GET(req("0712345678"))).status, 503);
    db.fail = false;
    adminModule.hasServiceRoleKey = () => false;
    assert.equal((await route.GET(req("0712345678"))).status, 503);
  });
});

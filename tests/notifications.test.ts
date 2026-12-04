import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import type { Notification } from "@/types/database";
import {
  isNotificationId, notificationActionLabel, notificationActionPath,
  notificationCategory, parseNotificationListQuery, NOTIFICATION_PAGE_SIZE,
} from "@/lib/notifications/center";

const ownId = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const notificationId = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const sample = (i: number, recipient_id = ownId): Notification => ({
  id: notificationId(i), recipient_id, type: i === 60 ? "support_update" : "order_update",
  title: `Order alert ${i}`, message: `Order EFM-${i} changed`,
  action_url: i === 60 ? "/contact#my-support-cases" : `/orders/${notificationId(i)}`,
  is_read: i < 50, created_at: new Date(Date.UTC(2026, 9, 1, 0, 0, i)).toISOString(),
});

test("notification query, category and navigation guards accept useful paths without open redirects", () => {
  assert.equal(NOTIFICATION_PAGE_SIZE, 20);
  assert.deepEqual(parseNotificationListQuery(new URLSearchParams("page=2&filter=unread&q=EFM-42")),
    { kind: "list", page: 2, filter: "unread", search: "EFM-42" });
  assert.deepEqual(parseNotificationListQuery(new URLSearchParams("view=preview")), { kind: "preview" });
  assert.deepEqual(parseNotificationListQuery(new URLSearchParams(`id=${notificationId(1)}`)),
    { kind: "single", id: notificationId(1) });
  for (const bad of ["page=-1", "page=1001", "filter=missing", "q=hello,or(type.eq.admin)",
    "q=%25", "q=%5C", "id=bad", "view=preview&page=1", "unknown=1", "page=1&page=2"]) {
    assert.equal(parseNotificationListQuery(new URLSearchParams(bad)), null, bad);
  }
  assert.equal(isNotificationId(notificationId(1)), true);
  assert.equal(isNotificationId("not-a-uuid"), false);
  assert.equal(notificationCategory("support_update"), "messages");
  assert.equal(notificationCategory("order_update"), "orders");
  assert.equal(notificationCategory("new_offer"), "marketplace");
  assert.equal(notificationCategory("new_future_type"), "updates");
  assert.equal(notificationActionPath("/seller/orders/123?tab=chat"), "/orders/123?tab=chat");
  assert.equal(notificationActionPath("/contact#my-support-cases"), "/contact#my-support-cases");
  assert.equal(notificationActionLabel(sample(60)), "Open support");
  for (const bad of [
    "https://outside.example/path", "//outside.example/path", "/\\outside.example", "/%2foutside.example",
    "/%5coutside.example", "/../api/users", "/%2e%2e/api/users", "/api/auth/logout",
    "/auth/callback?code=secret", "/ok\nno", "/%0d%0aevil", "javascript:alert(1)", "/%zz",
  ]) {
    assert.equal(notificationActionPath(bad), null, bad);
  }
});

type QueryResult = { data: Notification[] | Notification | null; count: number | null; error: { code: string } | null };
class FakeNotificationsDb {
  rows: Notification[] = [...Array.from({ length: 61 }, (_, i) => sample(61 - i)), sample(200, otherId)];
  failRead = false;
  failWrite = false;
  from(table: string) {
    assert.equal(table, "notifications");
    const db = this;
    let mode: "read" | "update" | "delete" = "read";
    let payload: Partial<Notification> = {};
    let filters: Array<(item: Notification) => boolean> = [];
    let countRequested = false;
    let head = false;
    let from = 0;
    let to = Infinity;
    const builder = {
      select(_cols: string, opts?: { count?: string; head?: boolean }) {
        countRequested = opts?.count === "exact";
        head = opts?.head === true;
        return builder;
      },
      eq(column: keyof Notification, value: unknown) {
        filters.push((item) => item[column] === value);
        return builder;
      },
      in(column: keyof Notification, values: string[]) {
        filters.push((item) => values.includes(String(item[column])));
        return builder;
      },
      not(column: keyof Notification, operator: string, values: string) {
        assert.equal(operator, "in");
        const options = values.slice(1, -1).split(",");
        filters.push((item) => !options.includes(String(item[column])));
        return builder;
      },
      or(expression: string) {
        const match = expression.match(/^title\.ilike\.%(.*)%,message\.ilike\.%.*%,type\.ilike\.%.*%$/);
        assert.ok(match, "Only parsed query text may enter PostgREST's OR expression");
        const q = match[1].toLowerCase();
        filters.push((item) => [item.title, item.message, item.type].some((value) => value.toLowerCase().includes(q)));
        return builder;
      },
      order() { return builder; },
      limit(n: number) { to = n - 1; return builder; },
      range(start: number, end: number) { from = start; to = end; return builder; },
      update(value: Partial<Notification>) { mode = "update"; payload = value; return builder; },
      delete() { mode = "delete"; return builder; },
      execute(): QueryResult {
        if (mode === "read" && db.failRead || mode !== "read" && db.failWrite) {
          return { data: null, count: null, error: { code: "DB_DOWN" } };
        }
        const matches = db.rows.filter((item) => filters.every((matches) => matches(item)));
        const count = countRequested ? matches.length : null;
        if (mode === "delete") db.rows = db.rows.filter((item) => !matches.includes(item));
        if (mode === "update") matches.forEach((item) => Object.assign(item, payload));
        return { data: head ? null : matches.slice(from, to + 1), count, error: null };
      },
      async maybeSingle() {
        const result = builder.execute();
        return { ...result, data: Array.isArray(result.data) ? result.data[0] || null : null };
      },
      then(resolve: (result: QueryResult) => unknown, reject?: (reason: unknown) => unknown) {
        return Promise.resolve(builder.execute()).then(resolve, reject);
      },
    };
    return builder;
  }
}

type Route = typeof import("@/app/api/notifications/route");
const authModule = require("@/lib/supabase/server") as { createServerSupabaseClient: () => Promise<unknown> };
const adminModule = require("@/lib/supabase/admin") as { hasServiceRoleKey: () => boolean; createAdminClient: () => unknown };
const originalAuth = authModule.createServerSupabaseClient;
const originalRole = adminModule.hasServiceRoleKey;
const originalAdmin = adminModule.createAdminClient;
const route: Route = require("@/app/api/notifications/route");

function req(method: string, params = "", body?: unknown) {
  return new NextRequest(`https://www.efootballmarket.co.ke/api/notifications${params}`, {
    method,
    ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
}

async function withMockRoute(run: (route: Route, db: FakeNotificationsDb, setUser: (id: string | null) => void) => Promise<void>) {
  const db = new FakeNotificationsDb();
  let userId: string | null = ownId;
  authModule.createServerSupabaseClient = async () => ({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null }, error: null }) },
    from: db.from.bind(db),
  });
  adminModule.hasServiceRoleKey = () => true;
  adminModule.createAdminClient = () => db;
  try { await run(route, db, (id) => { userId = id; }); }
  finally {
    authModule.createServerSupabaseClient = originalAuth;
    adminModule.hasServiceRoleKey = originalRole;
    adminModule.createAdminClient = originalAdmin;
  }
}

test("private notification API pages all history, counts globally, and scopes each read", async () => {
  await withMockRoute(async (api, db, setUser) => {
    setUser(null);
    for (const res of [await api.GET(req("GET")), await api.PATCH(req("PATCH", "", { markAll: true })),
      await api.DELETE(req("DELETE", `?id=${notificationId(1)}`))]) {
      assert.equal(res.status, 401);
      assert.match(res.headers.get("cache-control") || "", /no-store/);
    }
    setUser(ownId);
    const preview = await api.GET(req("GET", "?view=preview"));
    assert.equal(preview.status, 200);
    const p = await preview.json();
    assert.equal(p.notifications.length, 5);
    assert.equal(p.inboxTotal, 61);
    assert.equal(p.unreadCount, 12, "Unread beyond the first 50 still counts");
    assert.equal(p.notifications[0].id, notificationId(61));
    const page3 = await api.GET(req("GET", "?page=3"));
    const page3Data = await page3.json();
    assert.equal(page3Data.total, 61);
    assert.equal(page3Data.notifications.length, 1);
    assert.equal(page3Data.notifications[0].id, notificationId(1));
    const unread = await (await api.GET(req("GET", "?filter=unread"))).json();
    assert.equal(unread.total, 12);
    assert.equal(unread.notifications.length, 12);
    const search = await (await api.GET(req("GET", "?q=EFM-60"))).json();
    assert.equal(search.total, 1);
    const notOwned = await api.GET(req("GET", `?id=${notificationId(200)}`));
    assert.equal(notOwned.status, 404);
    assert.equal((await api.GET(req("GET", "?q=abc,or(type.eq.admin)"))).status, 400);
    assert.equal(db.rows.length, 62);
  });
});

test("without a service key, reads and read-status writes use the member client; deletes fail closed", async () => {
  await withMockRoute(async (api, db) => {
    adminModule.hasServiceRoleKey = () => false;
    adminModule.createAdminClient = () => { throw new Error("Never use an admin client without a service key"); };
    const list = await api.GET(req("GET", "?filter=unread"));
    assert.equal(list.status, 200);
    assert.equal((await list.json()).unreadCount, 12);
    const mark = await api.PATCH(req("PATCH", "", { id: notificationId(61) }));
    assert.equal(mark.status, 200);
    assert.equal((await mark.json()).changed, true);
    assert.equal(db.rows.find((row) => row.id === notificationId(61))?.is_read, true);
    assert.equal((await api.DELETE(req("DELETE", `?id=${notificationId(61)}`))).status, 503);
    assert.equal(db.rows.length, 62);
  });
});

test("private notification API rejects malformed writes, false success and cross-account mutation", async () => {
  await withMockRoute(async (api, db) => {
    assert.equal((await api.PATCH(req("PATCH", "", { markAll: "false" }))).status, 400);
    assert.equal((await api.PATCH(req("PATCH", "", { markAll: true, id: notificationId(1) }))).status, 400);
    assert.equal((await api.PATCH(req("PATCH", "", { id: "bad" }))).status, 400);
    assert.equal((await api.DELETE(req("DELETE", "?clearRead=true&id=bad"))).status, 400);
    assert.equal((await api.DELETE(req("DELETE", "?clearRead=false"))).status, 400);
    assert.equal((await api.PATCH(req("PATCH", "", { id: notificationId(200) }))).status, 404);
    assert.equal((await api.DELETE(req("DELETE", `?id=${notificationId(200)}`))).status, 404);
    db.failRead = true;
    const broken = await api.GET(req("GET"));
    assert.equal(broken.status, 503, "A failed DB read is not an empty/all-clear inbox");
    assert.equal((await broken.text()).includes("DB_DOWN"), false);
    db.failRead = false;
    db.failWrite = true;
    assert.equal((await api.PATCH(req("PATCH", "", { id: notificationId(61) }))).status, 503);
    assert.equal(db.rows.find((n) => n.id === notificationId(61))?.is_read, false);
    assert.equal((await api.DELETE(req("DELETE", "?clearRead=true"))).status, 503);
    db.failWrite = false;
    const firstMark = await api.PATCH(req("PATCH", "", { id: notificationId(61) }));
    assert.equal(firstMark.status, 200);
    assert.equal((await firstMark.json()).changed, true);
    assert.equal(db.rows.find((n) => n.id === notificationId(61))?.is_read, true);
    const repeatMark = await api.PATCH(req("PATCH", "", { id: notificationId(61) }));
    assert.equal(repeatMark.status, 200);
    assert.equal((await repeatMark.json()).changed, false, "Repeated marks cannot subtract unread twice");
    assert.equal((await api.DELETE(req("DELETE", `?id=${notificationId(200)}`))).status, 404);
    assert.equal((await api.PATCH(req("PATCH", "", { markAll: true }))).status, 200);
    assert.equal(db.rows.filter((n) => n.recipient_id === ownId && !n.is_read).length, 0);
    assert.equal(db.rows.find((n) => n.recipient_id === otherId)?.is_read, false); // unaffected
    assert.equal((await api.DELETE(req("DELETE", "?clearRead=true"))).status, 200);
    assert.equal(db.rows.filter((n) => n.recipient_id === ownId).length, 0);
    assert.equal(db.rows.filter((n) => n.recipient_id === otherId).length, 1);
  });
});

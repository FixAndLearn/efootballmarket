import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { readBoundedRequestText } from "@/lib/security/boundedRequestBody";
import {
  isNotificationId,
  KNOWN_CATEGORIZED_TYPES,
  NOTIFICATION_PAGE_SIZE,
  NOTIFICATION_PREVIEW_SIZE,
  NOTIFICATION_TYPES,
  notificationActionPath,
  parseNotificationListQuery,
} from "@/lib/notifications/center";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers });
const COLUMNS = "id, recipient_id, type, title, message, action_url, is_read, created_at";

async function getCaller() {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { ok: false as const, response: respond({ error: "Sign in to view your notifications." }, 401) };
  // When the service key is absent, member SELECT/UPDATE still use RLS. A
  // member cannot INSERT/DELETE notifications or edit content columns.
  return { ok: true as const, user, client: hasServiceRoleKey() ? createAdminClient() : supabase };
}

const safeRow = <T extends { action_url?: string | null }>(row: T) => ({
  ...row,
  action_url: notificationActionPath(row.action_url),
});

export async function GET(req: NextRequest) {
  try {
    const caller = await getCaller();
    if (!caller.ok) return caller.response;
    const query = parseNotificationListQuery(req.nextUrl.searchParams);
    if (!query) return respond({ error: "Invalid notification page, filter or search." }, 400);
    const { client, user } = caller;

    if (query.kind === "single") {
      const { data, error } = await client.from("notifications")
        .select(COLUMNS).eq("recipient_id", user.id).eq("id", query.id).maybeSingle();
      if (error) {
        console.warn("Could not load a notification:", error.code);
        return respond({ error: "Notifications are temporarily unavailable. Please retry." }, 503);
      }
      if (!data) return respond({ error: "Notification not found." }, 404);
      return respond({ notification: safeRow(data) });
    }

    // These are separate exact counts: the first page can be all read even
    // when older pages contain unread alerts. Never infer an account-wide
    // unread badge or a cleared inbox from the first 50 records.
    const unreadQuery = client.from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", user.id).eq("is_read", false);
    const inboxQuery = client.from("notifications")
      .select("id", { count: "exact", head: true }).eq("recipient_id", user.id);
    let listQuery = client.from("notifications")
      .select(COLUMNS, query.kind === "preview" ? undefined : { count: "exact" })
      .eq("recipient_id", user.id);

    if (query.kind === "list") {
      if (query.filter === "unread") listQuery = listQuery.eq("is_read", false);
      else if (query.filter === "updates") {
        // Also include future notification types not yet in our category map.
        listQuery = listQuery.not("type", "in", `(${KNOWN_CATEGORIZED_TYPES.join(",")})`);
      } else if (query.filter === "messages" || query.filter === "orders" || query.filter === "marketplace") {
        listQuery = listQuery.in("type", [...NOTIFICATION_TYPES[query.filter]]);
      }
      if (query.search) {
        // The parser accepts only safe words/reference punctuation; it rules
        // out PostgREST OR control characters before this trusted expression.
        listQuery = listQuery.or(
          `title.ilike.%${query.search}%,message.ilike.%${query.search}%,type.ilike.%${query.search}%`
        );
      }
    }
    listQuery = listQuery.order("created_at", { ascending: false }).order("id", { ascending: false });

    const [unread, inbox, list] = await Promise.all([
      unreadQuery,
      inboxQuery,
      query.kind === "preview"
        ? listQuery.limit(NOTIFICATION_PREVIEW_SIZE)
        : listQuery.range(query.page * NOTIFICATION_PAGE_SIZE, (query.page + 1) * NOTIFICATION_PAGE_SIZE - 1),
    ]);
    if (unread.error || inbox.error || list.error || unread.count === null || inbox.count === null ||
        (query.kind === "list" && list.count === null)) {
      console.warn("Could not load private notification history:", unread.error?.code || inbox.error?.code || list.error?.code);
      return respond({ error: "Notifications are temporarily unavailable. Please retry." }, 503);
    }

    return respond({
      notifications: (list.data || []).map(safeRow),
      unreadCount: unread.count,
      inboxTotal: inbox.count,
      ...(query.kind === "list" ? { total: list.count, page: query.page, pageSize: NOTIFICATION_PAGE_SIZE } : {}),
    });
  } catch {
    return respond({ error: "Notifications are temporarily unavailable. Please retry." }, 503);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const caller = await getCaller();
    if (!caller.ok) return caller.response;
    if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      return respond({ error: "Send JSON notification details." }, 415);
    }
    if (Number(req.headers.get("content-length") || 0) > 512) return respond({ error: "Notification request is too large." }, 413);
    const text = await readBoundedRequestText(req, 512);
    if (text === null) return respond({ error: "Notification request is too large." }, 413);
    let body: unknown;
    try { body = JSON.parse(text); } catch { return respond({ error: "Invalid notification request." }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 1) {
      return respond({ error: "Specify one notification ID or markAll: true." }, 400);
    }
    const { client, user } = caller;
    if ("markAll" in body && body.markAll === true) {
      const { error } = await client.from("notifications")
        .update({ is_read: true }).eq("recipient_id", user.id).eq("is_read", false);
      if (error) {
        console.warn("Could not mark notifications read:", error.code);
        return respond({ error: "Could not mark your notifications read. Please retry." }, 503);
      }
      return respond({ success: true });
    }
    if ("id" in body && isNotificationId(body.id)) {
      // Update only unread alerts. A repeat request (or a second tab marking
      // the same alert) must not decrement the inbox's unread count twice.
      const { data, error } = await client.from("notifications")
        .update({ is_read: true }).eq("recipient_id", user.id).eq("id", body.id)
        .eq("is_read", false).select("id").maybeSingle();
      if (error) {
        console.warn("Could not mark a notification read:", error.code);
        return respond({ error: "Could not mark this notification read. Please retry." }, 503);
      }
      if (data) return respond({ success: true, changed: true });
      const { data: existing, error: lookupError } = await client.from("notifications")
        .select("id").eq("recipient_id", user.id).eq("id", body.id).maybeSingle();
      if (lookupError) return respond({ error: "Could not verify this notification. Please retry." }, 503);
      if (!existing) return respond({ error: "Notification not found." }, 404);
      return respond({ success: true, changed: false });
    }
    return respond({ error: "Specify one notification ID or markAll: true." }, 400);
  } catch {
    return respond({ error: "Could not update notifications right now." }, 503);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const caller = await getCaller();
    if (!caller.ok) return caller.response;
    const params = req.nextUrl.searchParams;
    const id = params.get("id");
    const clearRead = params.get("clearRead");
    if (params.size !== 1 || !(isNotificationId(id) || clearRead === "true")) {
      return respond({ error: "Specify one notification ID or clearRead=true." }, 400);
    }
    // Deletion uses a service-only client; RLS member grants allow changing
    // is_read, not destroying the audit trail or other users' records.
    if (!hasServiceRoleKey()) return respond({ error: "Deleting notifications is temporarily unavailable." }, 503);
    const client = createAdminClient();
    if (clearRead === "true") {
      const { error } = await client.from("notifications")
        .delete().eq("recipient_id", caller.user.id).eq("is_read", true);
      if (error) {
        console.warn("Could not clear read notifications:", error.code);
        return respond({ error: "Could not clear read notifications. Please retry." }, 503);
      }
      return respond({ success: true });
    }
    const { data, error } = await client.from("notifications")
      .delete().eq("recipient_id", caller.user.id).eq("id", id!).select("id").maybeSingle();
    if (error) {
      console.warn("Could not remove a notification:", error.code);
      return respond({ error: "Could not remove this notification. Please retry." }, 503);
    }
    if (!data) return respond({ error: "Notification not found." }, 404);
    return respond({ success: true });
  } catch {
    return respond({ error: "Could not delete notifications right now." }, 503);
  }
}

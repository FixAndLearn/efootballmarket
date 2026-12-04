import { NextRequest, NextResponse } from "next/server";
import { requireAdminContext } from "@/lib/security/adminApi";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { admin } = ctx;

    const actionFilter = req.nextUrl.searchParams.get("action") || "all";
    const resourceFilter = req.nextUrl.searchParams.get("resource") || "all";
    const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();

    let query = admin
      .from("audit_logs")
      .select("id, actor_id, admin_id, admin_email, action, resource_type, resource_id, ip_address, changes, created_at")
      .order("created_at", { ascending: false })
      .limit(250);

    if (actionFilter !== "all") {
      query = query.eq("action", actionFilter);
    }
    if (resourceFilter !== "all") {
      query = query.eq("resource_type", resourceFilter);
    }

    const { data: logs, error } = await query;
    if (error) throw error;

    const actorIds = Array.from(
      new Set((logs || []).map((l: any) => l.actor_id || l.admin_id).filter(Boolean))
    );
    const actorMap = new Map<string, { username: string }>();
    if (actorIds.length > 0) {
      const { data: profs } = await admin
        .from("profiles")
        .select("id, username")
        .in("id", actorIds);
      for (const p of profs || []) {
        actorMap.set(p.id, { username: p.username || "admin" });
      }
    }

    let hydrated = (logs || []).map((l: any) => {
      const aid = l.actor_id || l.admin_id;
      const actor = aid ? actorMap.get(aid) : null;
      return {
        ...l,
        actor_username: actor?.username || null,
        resolved_email: l.admin_email || l.changes?.actor_email || null,
      };
    });

    if (q) {
      hydrated = hydrated.filter((l: any) =>
        `${l.action} ${l.resource_type} ${l.resource_id} ${l.actor_username || ""} ${l.resolved_email || ""} ${JSON.stringify(l.changes || {})}`
          .toLowerCase()
          .includes(q)
      );
    }

    const distinctActions = Array.from(
      new Set((logs || []).map((l: any) => String(l.action || "")).filter(Boolean))
    ).sort();
    const distinctResources = Array.from(
      new Set((logs || []).map((l: any) => String(l.resource_type || "")).filter(Boolean))
    ).sort();

    return NextResponse.json(
      {
        logs: hydrated,
        filters: {
          actions: distinctActions,
          resources: distinctResources,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    console.error("GET /api/admin/audit-logs error:", err?.message);
    return NextResponse.json({ error: "Could not load audit logs." }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminContext, writeAdminAuditLog } from "@/lib/security/adminApi";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { admin } = ctx;

    const [tournamentsRes, participantsRes, paymentsRes, matchesRes] = await Promise.all([
      admin
        .from("tournaments")
        .select("*, organizer:profiles!created_by(id, username, phone_number)")
        .order("created_at", { ascending: false })
        .limit(100),
      admin
        .from("tournament_participants")
        .select("id, tournament_id, payment_status, amount_paid, gamer_tag, user_id")
        .limit(500),
      admin
        .from("tournament_payments")
        .select("id, tournament_id, user_id, gamer_tag, phone_number, amount, mpesa_receipt_number, status, created_at")
        .order("created_at", { ascending: false })
        .limit(250),
      admin
        .from("tournament_matches")
        .select("id, tournament_id, is_completed")
        .limit(1000),
    ]);

    if (tournamentsRes.error) throw tournamentsRes.error;

    const participantsByCup = new Map<string, any[]>();
    for (const p of participantsRes.data || []) {
      const list = participantsByCup.get(p.tournament_id) || [];
      list.push(p);
      participantsByCup.set(p.tournament_id, list);
    }

    const paymentsByCup = new Map<string, any[]>();
    for (const pay of paymentsRes.data || []) {
      const list = paymentsByCup.get(pay.tournament_id) || [];
      list.push(pay);
      paymentsByCup.set(pay.tournament_id, list);
    }

    const matchesByCup = new Map<string, { total: number; completed: number }>();
    for (const m of matchesRes.data || []) {
      const cur = matchesByCup.get(m.tournament_id) || { total: 0, completed: 0 };
      cur.total += 1;
      if (m.is_completed) cur.completed += 1;
      matchesByCup.set(m.tournament_id, cur);
    }

    const tournaments = (tournamentsRes.data || []).map((t: any) => {
      const parts = participantsByCup.get(t.id) || [];
      const pays = paymentsByCup.get(t.id) || [];
      const paidEntryKes = pays
        .filter((p) => p.status === "completed")
        .reduce((s, p) => s + Number(p.amount || 0), 0);

      return {
        ...t,
        organizer: Array.isArray(t.organizer) ? t.organizer[0] : t.organizer,
        participantCount: parts.length,
        paidCount: parts.filter((p) => p.payment_status === "paid").length,
        collectedEntryKes: paidEntryKes,
        matchStats: matchesByCup.get(t.id) || { total: 0, completed: 0 },
        recentPayments: pays.slice(0, 10),
      };
    });

    return NextResponse.json(
      {
        tournaments,
        recentPayments: paymentsRes.data || [],
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    console.error("GET /api/admin/tournaments error:", err?.message);
    return NextResponse.json({ error: "Could not load tournaments monitor." }, { status: 500 });
  }
}

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("set_status"),
    tournamentId: z.string().uuid(),
    status: z.enum(["registration_open", "in_progress", "completed", "cancelled"]),
  }),
  z.object({
    action: z.literal("record_winner"),
    tournamentId: z.string().uuid(),
    winnerName: z.string().trim().min(2).max(120),
    winnerGamerTag: z.string().trim().max(120).optional(),
  }),
  z.object({
    action: z.literal("delete_unfunded"),
    tournamentId: z.string().uuid(),
  }),
]);

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { user, admin } = ctx;

    const json = await req.json().catch(() => null);
    const parsed = patchSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid tournament action payload", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    const nowIso = new Date().toISOString();

    if (payload.action === "set_status") {
      const { data: updated, error } = await admin
        .from("tournaments")
        .update({ status: payload.status, updated_at: nowIso })
        .eq("id", payload.tournamentId)
        .select("id, title, status")
        .maybeSingle();

      if (error || !updated) {
        return NextResponse.json({ error: "Could not update tournament status." }, { status: 500 });
      }

      revalidatePath("/tournaments");
      await writeAdminAuditLog(admin, {
        actorId: user.id,
        actorEmail: user.email,
        action: "TOURNAMENT_STATUS_UPDATED",
        resourceType: "tournaments",
        resourceId: updated.id,
        changes: { title: updated.title, status: payload.status },
        req,
      });

      return NextResponse.json({
        success: true,
        message: `Tournament "${updated.title}" moved to ${payload.status}.`,
      });
    }

    if (payload.action === "record_winner") {
      const { data: updated, error } = await admin
        .from("tournaments")
        .update({
          winner_name: payload.winnerName,
          winner_gamer_tag: payload.winnerGamerTag || payload.winnerName,
          status: "completed",
          updated_at: nowIso,
        })
        .eq("id", payload.tournamentId)
        .select("id, title")
        .maybeSingle();

      if (error || !updated) {
        return NextResponse.json({ error: "Could not record tournament winner." }, { status: 500 });
      }

      revalidatePath("/tournaments");
      await writeAdminAuditLog(admin, {
        actorId: user.id,
        actorEmail: user.email,
        action: "TOURNAMENT_WINNER_RECORDED",
        resourceType: "tournaments",
        resourceId: updated.id,
        changes: {
          title: updated.title,
          winner_name: payload.winnerName,
          winner_gamer_tag: payload.winnerGamerTag || payload.winnerName,
        },
        req,
      });

      return NextResponse.json({
        success: true,
        message: `Recorded winner "${payload.winnerName}" and marked "${updated.title}" completed.`,
      });
    }

    if (payload.action === "delete_unfunded") {
      const { data, error } = await admin.rpc("delete_tournament_if_no_payment_activity", {
        p_tournament_id: payload.tournamentId,
        p_actor_id: user.id,
      });

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 409 });
      }

      revalidatePath("/tournaments");
      await writeAdminAuditLog(admin, {
        actorId: user.id,
        actorEmail: user.email,
        action: "TOURNAMENT_DELETED_UNFUNDED",
        resourceType: "tournaments",
        resourceId: payload.tournamentId,
        changes: { result: data || null },
        req,
      });

      return NextResponse.json({
        success: true,
        message: "Unfunded tournament deleted cleanly.",
      });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err: any) {
    console.error("PATCH /api/admin/tournaments error:", err?.message);
    return NextResponse.json({ error: err?.message || "Tournament update failed" }, { status: 500 });
  }
}

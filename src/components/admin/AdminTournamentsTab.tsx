"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Award,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Trash2,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";

interface AdminTournamentsTabProps {
  onFeedback: (fb: { type: "success" | "error"; message: string } | null) => void;
}

export function AdminTournamentsTab({ onFeedback }: AdminTournamentsTabProps) {
  const [tournaments, setTournaments] = useState<any[]>([]);
  const [recentPayments, setRecentPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [winnerTarget, setWinnerTarget] = useState<any | null>(null);
  const [winnerName, setWinnerName] = useState("");
  const [winnerGamerTag, setWinnerGamerTag] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/tournaments", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load tournaments.");
      setTournaments(data.tournaments || []);
      setRecentPayments(data.recentPayments || []);
    } catch (err: any) {
      onFeedback({ type: "error", message: err?.message || "Failed to load tournaments." });
    } finally {
      setLoading(false);
    }
  }, [onFeedback]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const mutateTournament = async (body: Record<string, unknown>) => {
    setBusy(true);
    onFeedback(null);
    try {
      const res = await fetch("/api/admin/tournaments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Tournament update failed.");
      onFeedback({ type: "success", message: data.message });
      setWinnerTarget(null);
      setWinnerName("");
      setWinnerGamerTag("");
      setDeleteTarget(null);
      window.dispatchEvent(new CustomEvent("efm:admin-refresh"));
      await loadData();
    } catch (err: any) {
      onFeedback({ type: "error", message: err?.message || "Tournament update failed." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sx-border pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-sx-amber-text text-xs font-bold uppercase tracking-wider mb-1">
            <Trophy className="w-3.5 h-3.5" />
            <span>Competitions &amp; Prize Pools</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-sx-ink font-display">
            Tournaments Operations ({tournaments.length})
          </h2>
          <p className="text-xs text-sx-muted mt-0.5">
            Monitor brackets, verify M-Pesa entry fees, record champions, or clean up unfunded cups.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link href="/tournaments/host" target="_blank" rel="noopener noreferrer">
            <Button type="button" variant="outline" size="sm">
              <span>Host Cup</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Button>
          </Link>
          <Button type="button" variant="secondary" size="sm" onClick={() => void loadData()} isLoading={loading}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {loading && tournaments.length === 0 ? (
        <div className="p-10 text-center text-xs text-sx-muted">Loading tournaments...</div>
      ) : tournaments.length === 0 ? (
        <div className="rounded-2xl border border-sx-border bg-sx-card p-10 text-center space-y-2">
          <Trophy className="w-8 h-8 text-sx-amber-text mx-auto" />
          <p className="text-sm font-bold text-sx-ink">No tournaments found</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {tournaments.map((t) => {
            const hasPaymentActivity =
              Number(t.collectedEntryKes || 0) > 0 || (t.recentPayments || []).length > 0;

            return (
              <div key={t.id} className="rounded-2xl border border-sx-border bg-sx-card p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${
                          t.status === "registration_open"
                            ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
                            : t.status === "in_progress"
                            ? "bg-sx-info-tint border-sx-info-border text-sx-info-text"
                            : t.status === "completed"
                            ? "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text"
                            : "bg-sx-stone border-sx-border text-sx-muted"
                        }`}
                      >
                        {String(t.status || "").replace(/_/g, " ")}
                      </span>
                      <span className="text-[11px] font-mono text-sx-muted">{t.platform} · {t.format}</span>
                    </div>
                    <h3 className="text-base font-bold text-sx-ink mt-1.5 truncate">{t.title}</h3>
                    <p className="text-xs text-sx-muted">
                      Host: <strong>@{t.organizer?.username || "admin"}</strong> · Entry:{" "}
                      <strong>{formatCurrency(t.entry_fee_kes || 0)}</strong>
                    </p>
                  </div>

                  <Link
                    href={`/tournaments/${t.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-sx-green-text hover:underline shrink-0"
                  >
                    <span>Bracket</span>
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-sx-subtle border border-sx-border p-3 text-center">
                  <div>
                    <span className="block text-[10px] text-sx-muted uppercase font-bold">Players</span>
                    <span className="text-sm font-black text-sx-ink inline-flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-sx-muted" />
                      {t.participantCount}/{t.max_players}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-sx-muted uppercase font-bold">Collected</span>
                    <span className="text-sm font-black font-mono text-sx-green-text">
                      {formatCurrency(t.collectedEntryKes || 0)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-sx-muted uppercase font-bold">Matches</span>
                    <span className="text-sm font-black text-sx-ink">
                      {t.matchStats?.completed ?? 0}/{t.matchStats?.total ?? 0}
                    </span>
                  </div>
                </div>

                {t.winner_name && (
                  <div className="rounded-xl border border-sx-amber-border bg-sx-amber-tint px-3 py-2 flex items-center gap-2 text-xs text-sx-amber-text font-bold">
                    <Award className="w-4 h-4 shrink-0" />
                    <span>
                      Champion: {t.winner_name}
                      {t.winner_gamer_tag && t.winner_gamer_tag !== t.winner_name
                        ? ` (${t.winner_gamer_tag})`
                        : ""}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-sx-border">
                  <select
                    aria-label={`Change status for ${t.title}`}
                    value={t.status}
                    disabled={busy}
                    onChange={(e) =>
                      void mutateTournament({
                        action: "set_status",
                        tournamentId: t.id,
                        status: e.target.value,
                      })
                    }
                    className="rounded-lg border border-sx-border bg-sx-canvas px-2.5 py-1.5 text-xs font-semibold text-sx-ink focus:outline-none focus:border-sx-green"
                  >
                    <option value="registration_open">registration_open</option>
                    <option value="in_progress">in_progress</option>
                    <option value="completed">completed</option>
                    <option value="cancelled">cancelled</option>
                  </select>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setWinnerTarget(t);
                        setWinnerName(t.winner_name || "");
                        setWinnerGamerTag(t.winner_gamer_tag || "");
                      }}
                    >
                      <Award className="w-3.5 h-3.5" />
                      <span>Set Winner</span>
                    </Button>
                    {!hasPaymentActivity && (
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        onClick={() => setDeleteTarget(t)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Recent Tournament M-Pesa Payments */}
      <div className="rounded-2xl border border-sx-border bg-sx-card overflow-hidden">
        <div className="px-4 py-3.5 border-b border-sx-border bg-sx-subtle flex items-center justify-between">
          <h3 className="text-sm font-bold text-sx-ink">
            Recent Tournament Entry Payments ({recentPayments.length})
          </h3>
          <CheckCircle2 className="w-4 h-4 text-sx-green-text" />
        </div>
        {recentPayments.length === 0 ? (
          <div className="p-6 text-center text-xs text-sx-muted">No tournament payments recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-sx-subtle border-b border-sx-border text-[11px] uppercase text-sx-muted">
                <tr>
                  <th className="p-3">Gamer Tag</th>
                  <th className="p-3">Phone</th>
                  <th className="p-3">Amount</th>
                  <th className="p-3">M-Pesa Receipt</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sx-border">
                {recentPayments.slice(0, 25).map((p) => (
                  <tr key={p.id}>
                    <td className="p-3 font-semibold text-sx-ink">{p.gamer_tag || "Player"}</td>
                    <td className="p-3 font-mono text-sx-muted">{p.phone_number}</td>
                    <td className="p-3 font-mono font-bold text-sx-green-text">{formatCurrency(p.amount)}</td>
                    <td className="p-3 font-mono text-sx-ink">{p.mpesa_receipt_number || "—"}</td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          p.status === "completed"
                            ? "bg-sx-green-tint text-sx-green-text"
                            : "bg-sx-amber-tint text-sx-amber-text"
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="p-3 text-sx-muted">{new Date(p.created_at).toLocaleString("en-KE")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Record Winner Modal */}
      {winnerTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-sx-border bg-sx-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-sx-ink">Record Tournament Winner</h3>
              <button type="button" onClick={() => setWinnerTarget(null)} className="text-sx-muted hover:text-sx-ink">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-sx-muted">
              Cup: <strong>{winnerTarget.title}</strong>. Recording the winner automatically marks this tournament as completed.
            </p>
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-sx-ink-soft">Winner Name</label>
              <input
                type="text"
                value={winnerName}
                onChange={(e) => setWinnerName(e.target.value)}
                placeholder="e.g. Brian_KE"
                className="w-full rounded-xl border border-sx-border bg-sx-canvas px-3 py-2 text-xs text-sx-ink focus:outline-none focus:border-sx-green"
              />
              <label className="block text-xs font-semibold text-sx-ink-soft">In-Game / Gamer Tag (Optional)</label>
              <input
                type="text"
                value={winnerGamerTag}
                onChange={(e) => setWinnerGamerTag(e.target.value)}
                placeholder="e.g. EFM-PRO-99"
                className="w-full rounded-xl border border-sx-border bg-sx-canvas px-3 py-2 text-xs text-sx-ink focus:outline-none focus:border-sx-green"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setWinnerTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                isLoading={busy}
                disabled={winnerName.trim().length < 2}
                onClick={() =>
                  void mutateTournament({
                    action: "record_winner",
                    tournamentId: winnerTarget.id,
                    winnerName: winnerName.trim(),
                    winnerGamerTag: winnerGamerTag.trim() || undefined,
                  })
                }
              >
                Save Champion
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Unfunded Tournament Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-sx-border bg-sx-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-sx-ink">Delete Unfunded Tournament</h3>
              <button type="button" onClick={() => setDeleteTarget(null)} className="text-sx-muted hover:text-sx-ink">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-sx-ink-soft">
              Permanently delete <strong>{deleteTarget.title}</strong>? Only allowed when there is zero payment activity.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setDeleteTarget(null)}>
                Keep
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                isLoading={busy}
                onClick={() =>
                  void mutateTournament({
                    action: "delete_unfunded",
                    tournamentId: deleteTarget.id,
                  })
                }
              >
                Confirm Delete
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

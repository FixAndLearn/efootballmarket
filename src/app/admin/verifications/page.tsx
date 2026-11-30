"use client";

import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, CheckCircle2, CircleAlert, Clock3, MessageCircle, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";

type RequestRow = {
  id: string;
  seller_id: string;
  game_display_name: string;
  game_platform: string;
  seller_note: string | null;
  status: string;
  admin_note: string | null;
  created_at: string;
  reviewed_at: string | null;
  seller: { id: string; username: string; phone_number: string; is_efm_trust_verified: boolean } | null;
};

const statusStyles: Record<string, string> = {
  pending: "border-sx-amber-border bg-sx-amber-tint text-sx-amber-text",
  under_review: "border-sx-info-border bg-sx-info-tint text-sx-info-text",
  needs_info: "border-sx-amber-border bg-sx-amber-tint text-sx-amber-text",
  approved: "border-sx-green-border bg-sx-green-tint text-sx-green-text",
  rejected: "border-sx-red-border bg-sx-red-tint text-sx-red-text",
  revoked: "border-sx-red-border bg-sx-red-tint text-sx-red-text",
};

export default function AdminVerificationsPage() {
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [status, setStatus] = useState("open");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/seller-verifications?status=${status}`, { cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not load the verification queue.");
      setRequests(result.requests || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the verification queue.");
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => { void loadRequests(); }, [loadRequests]);

  const reviewRequest = async (requestId: string, action: string) => {
    setBusyId(requestId);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/admin/seller-verifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, action, note: notes[requestId] || "" }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not update this request.");
      setSuccess(`Request updated: ${result.status.replaceAll("_", " ")}. Seller was notified.`);
      window.dispatchEvent(new CustomEvent("efm:admin-refresh"));
      await loadRequests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this request.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 border-b border-pitch-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.18em] text-sx-green-text"><BadgeCheck className="h-4 w-4" /> Trust &amp; Safety</p>
          <h1 className="mt-1 text-2xl font-black text-sx-ink sm:text-3xl">EFM Seller Trust Checks</h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-sx-muted">Review contact and live in-game ownership checks. This is separate from government-ID verification; never request passwords, OTPs, or recovery codes.</p>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={loadRequests} isLoading={loading} className="min-h-10"><RefreshCw className="h-4 w-4" /> Refresh</Button>
      </header>

      {error && <div role="alert" className="rounded-xl border border-sx-red-border bg-sx-red-tint p-3 text-xs text-sx-red-text">{error}</div>}
      {success && <div role="status" className="rounded-xl border border-sx-green-border bg-sx-green-tint p-3 text-xs text-sx-green-text">{success}</div>}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter verification requests">
        {[{ value: "open", label: "Open queue" }, { value: "all", label: "All requests" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Declined" }].map((filter) => (
          <button key={filter.value} type="button" aria-pressed={status === filter.value} onClick={() => setStatus(filter.value)} className={`min-h-10 rounded-full border px-4 text-xs font-bold ${status === filter.value ? "border-sx-green-border bg-sx-green-tint text-sx-green-text" : "border-pitch-border bg-pitch-surface text-sx-muted hover:text-sx-ink"}`}>{filter.label}</button>
        ))}
      </div>

      {loading && requests.length === 0 ? <div className="rounded-2xl border border-pitch-border bg-pitch-surface p-10 text-center text-xs text-sx-muted">Loading requests…</div> : requests.length === 0 ? (
        <div className="rounded-2xl border border-pitch-border bg-pitch-surface p-10 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-sx-green-text" />
          <p className="mt-3 text-sm font-bold text-sx-ink">No requests in this view</p>
          <p className="mt-1 text-xs text-sx-muted">New seller applications will appear here.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {requests.map((request) => {
            const note = notes[request.id] || "";
            const closed = ["approved", "rejected", "revoked"].includes(request.status);
            const safePhone = String(request.seller?.phone_number || "").replace(/[^\d+]/g, "");
            const waLink = safePhone ? `https://wa.me/${safePhone.replace(/^\+/, "")}?text=${encodeURIComponent(`Hi @${request.seller?.username || "seller"}, this is eFootballMarket about your EFM Trust Check. Can we arrange a quick live in-game profile check? Please never send your password or OTP.`)}` : "";
            return (
              <article key={request.id} className="overflow-hidden rounded-2xl border border-pitch-border bg-pitch-surface shadow-sm">
                <div className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2.5 py-1 text-[10px] font-black uppercase ${statusStyles[request.status] || "border-pitch-border bg-pitch-card text-sx-muted"}`}>{request.status.replaceAll("_", " ")}</span>
                      <span className="text-[10px] text-sx-muted">{new Date(request.created_at).toLocaleString()}</span>
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-sx-ink">@{request.seller?.username || "unknown seller"}</h2>
                      <p className="mt-0.5 text-xs text-sx-muted">In-game name <strong className="text-sx-ink-soft">{request.game_display_name}</strong> · {request.game_platform}</p>
                      <p className="mt-1 text-xs text-sx-muted">Profile phone <strong className="font-mono text-sx-ink-soft">{request.seller?.phone_number || "Not provided"}</strong></p>
                    </div>
                    {request.seller_note && <p className="rounded-xl bg-pitch-card p-3 text-xs leading-relaxed text-sx-ink-soft">{request.seller_note}</p>}
                    {request.admin_note && <p className="rounded-xl border border-sx-amber-border bg-sx-amber-tint p-3 text-xs leading-relaxed text-sx-amber-text">Previous note: {request.admin_note}</p>}
                    {waLink && <a href={waLink} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-sx-green-border bg-sx-green-tint px-3 text-xs font-bold text-sx-green-text"><MessageCircle className="h-4 w-4" /> Contact seller on WhatsApp</a>}
                  </div>

                  <div className="w-full space-y-2 lg:max-w-sm">
                    {!closed && <>
                      <label className="block text-[10px] font-bold uppercase tracking-wide text-sx-muted">Reviewer note <span className="font-normal normal-case">(required for needs-info/decline)</span>
                        <textarea value={notes[request.id] || ""} onChange={(event) => setNotes((old) => ({ ...old, [request.id]: event.target.value }))} rows={2} maxLength={600} placeholder="Keep it specific, respectful, and never ask for credentials." className="mt-1.5 w-full rounded-xl border border-pitch-border bg-pitch-card p-3 text-xs normal-case text-sx-ink outline-none focus:border-sx-green" />
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <Button type="button" variant="secondary" size="sm" disabled={busyId === request.id} onClick={() => reviewRequest(request.id, "under_review")}><Clock3 className="h-3.5 w-3.5" /> Start review</Button>
                        <Button type="button" variant="secondary" size="sm" disabled={busyId === request.id || note.trim().length < 10} onClick={() => reviewRequest(request.id, "needs_info")}><CircleAlert className="h-3.5 w-3.5" /> Ask for detail</Button>
                        <Button type="button" variant="primary" size="sm" disabled={busyId === request.id} onClick={() => reviewRequest(request.id, "approve")}><ShieldCheck className="h-3.5 w-3.5" /> Approve check</Button>
                        <Button type="button" variant="danger" size="sm" disabled={busyId === request.id || note.trim().length < 10} onClick={() => reviewRequest(request.id, "reject")}><XCircle className="h-3.5 w-3.5" /> Decline</Button>
                      </div>
                    </>}
                    {request.status === "approved" && <Button type="button" variant="danger" size="sm" disabled={busyId === request.id || note.trim().length < 10} onClick={() => reviewRequest(request.id, "revoke")}><XCircle className="h-3.5 w-3.5" /> Revoke check</Button>}
                    {request.status === "approved" && <textarea value={notes[request.id] || ""} onChange={(event) => setNotes((old) => ({ ...old, [request.id]: event.target.value }))} rows={2} maxLength={600} placeholder="Reason required to revoke (10+ characters)" className="w-full rounded-xl border border-pitch-border bg-pitch-card p-3 text-xs text-sx-ink outline-none focus:border-sx-red" />}
                    {closed && request.status !== "approved" && <p className="text-xs text-sx-muted">This request is closed. Seller can submit a new one if eligible.</p>}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

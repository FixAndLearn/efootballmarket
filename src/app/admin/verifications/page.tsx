"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, CheckCircle2, Clock3, MessageCircle, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/hooks/useAuth";

type ReviewAction = "under_review" | "needs_info" | "approve" | "reject" | "revoke";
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
const PAGE_SIZE = 20;
const filters = [
  { value: "open", label: "Open queue" }, { value: "needs_info", label: "Waiting on seller" },
  { value: "approved", label: "Approved" }, { value: "rejected", label: "Declined" },
  { value: "revoked", label: "Revoked" }, { value: "all", label: "All requests" },
];
const statusStyles: Record<string, string> = {
  pending: "border-sx-amber-border bg-sx-amber-tint text-sx-amber-text",
  under_review: "border-sx-info-border bg-sx-info-tint text-sx-info-text",
  needs_info: "border-sx-amber-border bg-sx-amber-tint text-sx-amber-text",
  approved: "border-sx-green-border bg-sx-green-tint text-sx-green-text",
  rejected: "border-sx-red-border bg-sx-red-tint text-sx-red-text",
  revoked: "border-sx-red-border bg-sx-red-tint text-sx-red-text",
};

export default function AdminVerificationsPage() {
  const { user, loading: authLoading } = useAuth();
  const accountId = user?.id;
  const accountRef = useRef(accountId);
  accountRef.current = accountId;
  const requestEpoch = useRef(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [status, setStatus] = useState("open");
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [openCount, setOpenCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [contactChecks, setContactChecks] = useState<Record<string, boolean>>({});
  const [ownershipChecks, setOwnershipChecks] = useState<Record<string, boolean>>({});
  const [confirmReview, setConfirmReview] = useState<{ request: RequestRow; action: ReviewAction } | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadRequests = useCallback(async () => {
    const epoch = ++requestEpoch.current;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/seller-verifications?status=${status}&page=${page}`, { cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (epoch !== requestEpoch.current) return;
      if (!response.ok) throw new Error(result.error || "Could not load the verification queue.");
      if (!Array.isArray(result.requests) || typeof result.total !== "number" || typeof result.openCount !== "number") {
        throw new Error("Incomplete verification queue. Please retry.");
      }
      setRequests(result.requests);
      setTotal(result.total);
      setOpenCount(result.openCount);
    } catch (err) {
      if (epoch !== requestEpoch.current) return;
      setRequests([]);
      setTotal(0);
      setError(err instanceof Error ? err.message : "Could not load the verification queue.");
    } finally {
      if (epoch === requestEpoch.current) setLoading(false);
    }
  }, [status, page]);

  useEffect(() => {
    const epochRef = requestEpoch;
    epochRef.current++;
    setRequests([]);
    setConfirmReview(null);
    setError("");
    setSuccess("");
    if (!authLoading && accountId) void loadRequests();
    else if (!authLoading) { setLoading(false); setError("Staff session ended. Sign in before viewing private requests."); }
    return () => { epochRef.current++; };
  }, [accountId, authLoading, loadRequests]);

  useEffect(() => {
    if (!confirmReview) return;
    const returnFocus = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busyId) setConfirmReview(null);
      if (event.key !== "Tab") return;
      const buttons = dialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      if (!buttons?.length) return;
      const first = buttons[0]; const last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); returnFocus?.focus(); };
  }, [confirmReview, busyId]);

  const reviewRequest = async () => {
    if (!confirmReview || busyId) return;
    const { request, action } = confirmReview;
    const reviewerId = accountRef.current;
    setBusyId(request.id);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/admin/seller-verifications", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: request.id, action, note: notes[request.id] || "",
          ...(action === "approve" ? {
            confirmedContactCheck: Boolean(contactChecks[request.id]),
            confirmedLiveOwnership: Boolean(ownershipChecks[request.id]),
          } : {}),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (reviewerId !== accountRef.current) return;
      if (!response.ok) throw new Error(result.error || "Could not update this request.");
      setConfirmReview(null);
      setSuccess(`Request updated: ${result.status.replaceAll("_", " ")}. ${result.notificationRecorded ? "Seller notice recorded." : "Check seller notification separately."}`);
      window.dispatchEvent(new CustomEvent("efm:admin-refresh"));
      if (requests.length === 1 && page > 0) setPage(page - 1);
      else await loadRequests();
    } catch (err) {
      if (reviewerId === accountRef.current) setError(err instanceof Error ? err.message : "Could not update this request.");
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
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-sx-muted">Review contact and live in-game ownership checks. A badge is not a guarantee of every listing. Never request passwords, OTPs or recovery codes.</p>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={() => void loadRequests()} isLoading={loading} className="min-h-10"><RefreshCw className="h-4 w-4" /> Refresh</Button>
      </header>

      {error && <div role="alert" className="rounded-xl border border-sx-red-border bg-sx-red-tint p-3 text-xs text-sx-red-text">{error} {requests.length === 0 && "This is not a cleared queue."}</div>}
      {success && <div role="status" className="rounded-xl border border-sx-green-border bg-sx-green-tint p-3 text-xs text-sx-green-text">{success}</div>}
      {!error && !loading && <p className="text-xs text-sx-muted">{openCount} open requests across all pages.</p>}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter verification requests">
        {filters.map((filter) => (
          <button key={filter.value} type="button" aria-pressed={status === filter.value} onClick={() => { setStatus(filter.value); setPage(0); }} className={`min-h-10 rounded-full border px-4 text-xs font-bold ${status === filter.value ? "border-sx-green-border bg-sx-green-tint text-sx-green-text" : "border-pitch-border bg-pitch-surface text-sx-muted hover:text-sx-ink"}`}>{filter.label}</button>
        ))}
      </div>

      {loading ? <div className="rounded-2xl border border-pitch-border bg-pitch-surface p-10 text-center text-xs text-sx-muted">Loading requests…</div> : error && requests.length === 0 ? null : requests.length === 0 ? (
        <div className="rounded-2xl border border-pitch-border bg-pitch-surface p-10 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-sx-green-text" />
          <p className="mt-3 text-sm font-bold text-sx-ink">No requests on this page</p>
          <p className="mt-1 text-xs text-sx-muted">Change filter or return to an earlier page.</p>
        </div>
      ) : <div className="space-y-4">{requests.map((request) => {
        const note = notes[request.id] || "";
        const closed = ["approved", "rejected", "revoked"].includes(request.status);
        const safePhone = String(request.seller?.phone_number || "").replace(/[^\d+]/g, "");
        const waLink = /^\+?\d{10,15}$/.test(safePhone)
          ? `https://wa.me/${safePhone.replace(/^\+/, "")}?text=${encodeURIComponent(`Hi @${request.seller?.username || "seller"}, this is eFootballMarket about your EFM Trust Check. Can we arrange a live in-game profile check? Please never send your password or OTP.`)}` : "";
        return <article key={request.id} className="overflow-hidden rounded-2xl border border-pitch-border bg-pitch-surface shadow-sm">
          <div className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full border px-2.5 py-1 text-[10px] font-black uppercase ${statusStyles[request.status] || "border-pitch-border bg-pitch-card text-sx-muted"}`}>{request.status.replaceAll("_", " ")}</span><span className="text-[10px] text-sx-muted">{new Date(request.created_at).toLocaleString()}</span></div>
              <div><h2 className="text-base font-bold text-sx-ink">@{request.seller?.username || "unknown seller"}</h2><p className="mt-0.5 text-xs text-sx-muted">In-game name <strong className="text-sx-ink-soft">{request.game_display_name}</strong> · {request.game_platform}</p><p className="mt-1 text-xs text-sx-muted">Contact on profile: <strong className="font-mono text-sx-ink-soft">{request.seller?.phone_number || "Not provided"}</strong></p></div>
              {request.seller_note && <p className="rounded-xl bg-pitch-card p-3 text-xs leading-relaxed text-sx-ink-soft">{request.seller_note}</p>}
              {request.admin_note && <p className="rounded-xl border border-sx-amber-border bg-sx-amber-tint p-3 text-xs leading-relaxed text-sx-amber-text">Previous review note: {request.admin_note}</p>}
              {waLink && <a href={waLink} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-sx-green-border bg-sx-green-tint px-3 text-xs font-bold text-sx-green-text"><MessageCircle className="h-4 w-4" /> Contact seller on WhatsApp</a>}
            </div>
            <div className="w-full space-y-3 lg:max-w-sm">
              {(!closed || request.status === "approved") && <label className="block text-xs font-semibold text-sx-ink">Review note {request.status === "approved" ? "(required to revoke)" : "(20+ characters to approve)"}
                <textarea value={note} onChange={(event) => setNotes((old) => ({ ...old, [request.id]: event.target.value }))} rows={3} maxLength={600} placeholder="Record checks/reason; never enter credentials." className="mt-1 w-full rounded-xl border border-pitch-border bg-pitch-card p-3 text-xs text-sx-ink outline-none focus:border-sx-green" />
              </label>}
              {!closed && <>
                <label className="flex items-start gap-2 text-xs text-sx-ink-soft"><input type="checkbox" checked={Boolean(contactChecks[request.id])} onChange={(event) => setContactChecks((old) => ({ ...old, [request.id]: event.target.checked }))} /> I independently confirmed the profile contact.</label>
                <label className="flex items-start gap-2 text-xs text-sx-ink-soft"><input type="checkbox" checked={Boolean(ownershipChecks[request.id])} onChange={(event) => setOwnershipChecks((old) => ({ ...old, [request.id]: event.target.checked }))} /> I saw the live in-game ownership demonstration.</label>
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant="secondary" size="sm" disabled={Boolean(busyId) || request.status === "under_review"} onClick={() => setConfirmReview({ request, action: "under_review" })}><Clock3 className="h-3.5 w-3.5" /> Start review</Button>
                  <Button type="button" variant="secondary" size="sm" disabled={Boolean(busyId) || note.trim().length < 10} onClick={() => setConfirmReview({ request, action: "needs_info" })}>Ask for detail</Button>
                  <Button type="button" variant="primary" size="sm" disabled={Boolean(busyId) || note.trim().length < 20 || !contactChecks[request.id] || !ownershipChecks[request.id]} onClick={() => setConfirmReview({ request, action: "approve" })}><ShieldCheck className="h-3.5 w-3.5" /> Approve check</Button>
                  <Button type="button" variant="danger" size="sm" disabled={Boolean(busyId) || note.trim().length < 10} onClick={() => setConfirmReview({ request, action: "reject" })}><XCircle className="h-3.5 w-3.5" /> Decline</Button>
                </div>
              </>}
              {request.status === "approved" && <Button type="button" variant="danger" size="sm" disabled={Boolean(busyId) || note.trim().length < 10} onClick={() => setConfirmReview({ request, action: "revoke" })}><XCircle className="h-3.5 w-3.5" /> Revoke check</Button>}
              {closed && request.status !== "approved" && <p className="text-xs text-sx-muted">This request is closed. Seller can submit another if eligible.</p>}
            </div>
          </div>
        </article>;
      })}</div>}

      {!loading && !error && total > 0 && <nav aria-label="Trust check pages" className="flex items-center justify-between gap-3 text-xs text-sx-muted">
        <span>Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total}</span>
        <div className="flex gap-2"><Button type="button" variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((current) => current - 1)}>Previous</Button><Button type="button" variant="outline" size="sm" disabled={(page + 1) * PAGE_SIZE >= total} onClick={() => setPage((current) => current + 1)}>Next</Button></div>
      </nav>}

      {confirmReview && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
        <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby="trust-confirm-heading" aria-describedby="trust-confirm-detail" className="w-full max-w-md space-y-4 rounded-2xl border border-pitch-border bg-pitch-surface p-6 shadow-2xl">
          <h2 id="trust-confirm-heading" className="text-lg font-bold text-sx-ink">Confirm {confirmReview.action.replaceAll("_", " ")}</h2>
          <p id="trust-confirm-detail" className="text-xs leading-relaxed text-sx-muted">{confirmReview.action === "approve" ? "A public trust badge will appear only after this request, seller badge, private notice and audit record commit together. This does not guarantee every listing." : confirmReview.action === "revoke" ? "The public trust badge will be removed. The seller receives a private explanation." : "This changes the seller's private request. Check the note before saving."}</p>
          {notes[confirmReview.request.id] && <p className="rounded-xl border border-pitch-border bg-pitch-card p-3 text-xs text-sx-ink-soft">Review note: {notes[confirmReview.request.id]}</p>}
          {error && <p role="alert" className="text-xs text-sx-red-text">{error}</p>}
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" size="sm" disabled={Boolean(busyId)} onClick={() => setConfirmReview(null)}>Cancel</Button><Button type="button" variant={confirmReview.action === "revoke" ? "danger" : "primary"} size="sm" isLoading={Boolean(busyId)} onClick={() => void reviewRequest()}>Confirm decision</Button></div>
        </div>
      </div>}
    </div>
  );
}

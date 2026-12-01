"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ShieldAlert, ShieldCheck, ShieldX, RefreshCw, Phone, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { isSafePublicIncidentSummary } from "@/lib/fraud/lookup";
import { useAuth } from "@/hooks/useAuth";

interface ScammerReport {
  id: string;
  phone_number: string | null;
  username_alias: string | null;
  platform_source: string | null;
  incident_summary: string;
  public_summary: string | null;
  review_reason: string | null;
  amount_scammed_kes: string | number | null;
  evidence_notes: string | null;
  reporter_contact: string | null;
  verified_status: string;
  reviewed_by: string | null;
  created_at: string;
}

type StatusFilter = "pending" | "verified" | "dismissed" | "appealed_removed" | "all";
type ReviewAction = "verify" | "dismiss" | "remove";

/**
 * Scammer-report moderation queue.
 *
 * Without this tab, `scammer_reports` was write-only: the public form inserted
 * a row with verified_status = 'pending', the public lookup filtered to
 * 'verified', and no code path existed to move a row between those two states.
 * A report could never surface in a lookup and a moderator could never dismiss
 * a bad one. Both halves live here now.
 */
export function AdminScammerTab({
  onFeedback,
}: {
  onFeedback?: (fb: { type: "success" | "error"; message: string } | null) => void;
}) {
  const { user, loading: authLoading } = useAuth();
  const accountId = user?.id;
  const accountRef = useRef(accountId);
  accountRef.current = accountId;
  const requestEpoch = useRef(0);
  const [reports, setReports] = useState<ScammerReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusFilter>("pending");
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const [summaries, setSummaries] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [confirmReview, setConfirmReview] = useState<{ report: ScammerReport; action: ReviewAction } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!confirmReview) return;
    const returnFocus = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busyId) setConfirmReview(null);
      if (event.key !== "Tab") return;
      const buttons = dialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      if (!buttons?.length) return;
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); returnFocus?.focus(); };
  }, [confirmReview, busyId]);

  const load = useCallback(async (filter: StatusFilter, currentPage: number) => {
    const epoch = ++requestEpoch.current;
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetch(`/api/admin/scammers?status=${filter}&page=${currentPage}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (epoch !== requestEpoch.current) return;
      if (!res.ok) throw new Error(data?.error || "Could not load reports.");
      if (!Array.isArray(data.reports) || typeof data.total !== "number") throw new Error("Incomplete report queue. Retry before moderating.");
      setReports(data.reports);
      setTotal(data.total);
    } catch (err: any) {
      if (epoch !== requestEpoch.current) return;
      setReports([]);
      setTotal(0);
      setLoadError(err?.message || "Could not load scammer reports.");
    } finally {
      if (epoch === requestEpoch.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setEvidence({});
    setSummaries({});
    setReasons({});
    setBusyId(null);
  }, [accountId]);

  useEffect(() => {
    const epochRef = requestEpoch;
    epochRef.current++;
    setReports([]);
    setTotal(0);
    setReviewError("");
    setConfirmReview(null);
    if (authLoading) return () => { epochRef.current++; };
    if (accountId) void load(status, page);
    else { setLoading(false); setLoadError("Staff session ended. Sign in before viewing private reports."); }
    return () => { epochRef.current++; };
  }, [status, page, authLoading, accountId, load]);

  const review = async () => {
    if (!confirmReview || busyId || !accountRef.current) return;
    const { report, action } = confirmReview;
    const reviewerId = accountRef.current;
    setBusyId(report.id);
    setReviewError("");
    try {
      const res = await fetch("/api/admin/scammers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId: report.id, action,
          ...(action === "verify"
            ? { evidenceNotes: evidence[report.id]?.trim(), publicSummary: summaries[report.id]?.trim() }
            : { reason: reasons[report.id]?.trim() }),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (reviewerId !== accountRef.current) return;
      if (!res.ok) throw new Error(data.error || "Could not update the report.");
      setConfirmReview(null);
      onFeedback?.({ type: "success", message: data.note || "Report updated." });
      window.dispatchEvent(new CustomEvent("efm:admin-refresh"));
      if (reports.length === 1 && page > 0) setPage(page - 1);
      else await load(status, page);
    } catch (err: any) {
      if (reviewerId === accountRef.current) setReviewError(err?.message || "Could not update the report. Check the queue before retrying.");
    } finally {
      if (reviewerId === accountRef.current) setBusyId(null);
    }
  };

  const filters: { id: StatusFilter; label: string }[] = [
    { id: "pending", label: "Pending" },
    { id: "verified", label: "Verified" },
    { id: "dismissed", label: "Dismissed" },
    { id: "appealed_removed", label: "Removed" },
    { id: "all", label: "All" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-sx-ink flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-sx-red-text" />
            Scammer Report Queue
          </h2>
          <p className="text-xs text-sx-muted mt-0.5">
            Only <strong>verified</strong> reports appear in the public Scammer Check lookup.
            Unverified reports stay hidden.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void load(status, page)}
          disabled={loading}
        >
          <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {loadError && <div role="alert" className="rounded-xl border border-sx-red-border bg-sx-red-tint p-3 text-xs text-sx-red-text">{loadError} This is not an empty queue.</div>}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter incident reports">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={status === f.id}
            onClick={() => { setStatus(f.id); setPage(0); setConfirmReview(null); }}
            className={`px-3 py-1 rounded-full border text-[11px] font-semibold transition-colors ${
              status === f.id
                ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
                : "bg-sx-canvas border-sx-border text-sx-muted hover:text-sx-ink"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-sx-stone animate-pulse" />
          ))}
        </div>
      ) : loadError ? null : reports.length === 0 ? (
        <div className="rounded-xl border border-sx-border bg-sx-canvas p-8 text-center">
          <ShieldCheck className="w-8 h-8 text-sx-green-text mx-auto mb-2" />
          <p className="text-sm font-semibold text-sx-ink">Queue is clear</p>
          <p className="text-xs text-sx-muted mt-1">
            {status === "pending"
              ? "No reports are waiting for review."
              : "Nothing in this filter."}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {reports.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-sx-border bg-sx-canvas p-3.5 space-y-2"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {r.phone_number && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sx-elevated border border-sx-border-strong text-[11px] font-bold text-sx-ink font-mono">
                      <Phone className="w-3 h-3" />
                      {r.phone_number}
                    </span>
                  )}
                  {r.username_alias && (
                    <span className="text-[11px] font-semibold text-sx-ink-soft">
                      {r.username_alias}
                    </span>
                  )}
                  {r.platform_source && (
                    <span className="text-[10px] text-sx-muted px-1.5 py-0.5 rounded bg-sx-elevated">
                      {r.platform_source}
                    </span>
                  )}
                  {r.amount_scammed_kes != null && Number(r.amount_scammed_kes) > 0 && (
                    <span className="text-[10px] font-bold text-sx-red-text">
                      KES {Number(r.amount_scammed_kes).toLocaleString()}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border ${
                    r.verified_status === "verified"
                      ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
                      : r.verified_status === "dismissed" || r.verified_status === "rejected"
                      ? "bg-sx-elevated border-sx-border-strong text-sx-muted"
                      : "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text"
                  }`}
                >
                  {r.verified_status}
                </span>
              </div>

              <p className="text-[11.5px] text-sx-ink-soft leading-relaxed whitespace-pre-wrap">
                {r.incident_summary}
              </p>

              {r.reporter_contact && (
                <p className="text-[10.5px] text-sx-muted">
                  Reporter contact (private): <span className="font-mono">{r.reporter_contact}</span>
                </p>
              )}
              {r.verified_status === "pending" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-sx-ink">Evidence checked (private, 20+ characters)
                    <textarea value={evidence[r.id] || ""} onChange={(event) => setEvidence((previous) => ({ ...previous, [r.id]: event.target.value }))} maxLength={1200} rows={3} className="mt-1 w-full rounded-lg border border-sx-border bg-sx-canvas p-2 text-xs text-sx-ink" placeholder="State which M-Pesa/chat evidence was independently checked; never paste OTPs." />
                  </label>
                  <label className="block text-xs font-semibold text-sx-ink">Public summary (30–500 characters; no contact details)
                    <textarea value={summaries[r.id] || ""} onChange={(event) => setSummaries((previous) => ({ ...previous, [r.id]: event.target.value }))} maxLength={500} rows={3} className="mt-1 w-full rounded-lg border border-sx-border bg-sx-canvas p-2 text-xs text-sx-ink" placeholder="Factual finding only. No phone, email, links or reporter names." />
                  </label>
                  <label className="block text-xs font-semibold text-sx-ink sm:col-span-2">Dismissal reason (10+ characters)
                    <input value={reasons[r.id] || ""} onChange={(event) => setReasons((previous) => ({ ...previous, [r.id]: event.target.value }))} maxLength={600} className="mt-1 w-full rounded-lg border border-sx-border bg-sx-canvas p-2 text-xs text-sx-ink" placeholder="Why this report should stay private" />
                  </label>
                </div>
              )}
              {r.verified_status === "verified" && <>
                {r.public_summary && <p className="text-xs text-sx-ink-soft"><strong>Public summary:</strong> {r.public_summary}</p>}
                <label className="block text-xs font-semibold text-sx-ink">Reason for removing from public lookups (10+ characters)
                  <input value={reasons[r.id] || ""} onChange={(event) => setReasons((previous) => ({ ...previous, [r.id]: event.target.value }))} maxLength={600} className="mt-1 w-full rounded-lg border border-sx-border bg-sx-canvas p-2 text-xs text-sx-ink" />
                </label>
              </>}
              {r.evidence_notes && <p className="text-xs text-sx-muted"><strong>Private evidence review:</strong> {r.evidence_notes}</p>}
              {r.review_reason && <p className="text-xs text-sx-muted"><strong>Decision reason:</strong> {r.review_reason}</p>}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-sx-border">
                <span className="text-[10px] text-sx-muted">
                  {new Date(r.created_at).toLocaleString()}
                </span>
                {r.verified_status === "pending" ? (
                  <div className="flex gap-1.5">
                    <Button type="button" variant="primary" size="sm" disabled={Boolean(busyId) || (evidence[r.id] || "").trim().length < 20 || !isSafePublicIncidentSummary(summaries[r.id]?.trim())} onClick={() => { setReviewError(""); setConfirmReview({ report: r, action: "verify" }); }}>
                      <ShieldCheck className="w-3.5 h-3.5 mr-1" /> Publish verified report
                    </Button>
                    <Button type="button" variant="secondary" size="sm" disabled={Boolean(busyId) || (reasons[r.id] || "").trim().length < 10} onClick={() => { setReviewError(""); setConfirmReview({ report: r, action: "dismiss" }); }}>
                      <ShieldX className="w-3.5 h-3.5 mr-1" /> Dismiss
                    </Button>
                  </div>
                ) : r.verified_status === "verified" ? (
                  <Button type="button" variant="danger" size="sm" disabled={Boolean(busyId) || (reasons[r.id] || "").trim().length < 10} onClick={() => { setReviewError(""); setConfirmReview({ report: r, action: "remove" }); }}>Remove from public lookup</Button>
                ) : <span className="inline-flex items-center gap-1 text-[10px] text-sx-muted"><AlertTriangle className="w-3 h-3" /> No longer public</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      {!loading && !loadError && total > 0 && (
        <nav aria-label="Incident report pages" className="flex items-center justify-between gap-3 text-xs text-sx-muted">
          <span>Showing {page * 20 + 1}–{Math.min((page + 1) * 20, total)} of {total}</span>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((current) => current - 1)}>Previous</Button>
            <Button type="button" variant="outline" size="sm" disabled={(page + 1) * 20 >= total} onClick={() => setPage((current) => current + 1)}>Next</Button>
          </div>
        </nav>
      )}
      {confirmReview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby="scam-review-title" aria-describedby="scam-review-description" className="w-full max-w-lg space-y-4 rounded-2xl border border-sx-border bg-sx-card p-6 shadow-2xl">
            <h3 id="scam-review-title" className="text-lg font-bold text-sx-ink">
              {confirmReview.action === "verify" ? "Publish this verified incident?" : confirmReview.action === "remove" ? "Remove this public incident?" : "Dismiss this report?"}
            </h3>
            <p id="scam-review-description" className="text-xs leading-relaxed text-sx-muted">
              {confirmReview.action === "verify"
                ? "Confirm you independently checked the evidence and removed contact details from the summary. Publishing may affect someone's reputation."
                : confirmReview.action === "remove" ? "The incident will disappear from public lookups immediately. The private record remains for review."
                : "The allegation will remain private and will not appear in public lookups."}
            </p>
            {confirmReview.action === "verify" && <p className="rounded-xl border border-sx-border bg-sx-subtle p-3 text-xs text-sx-ink-soft">Public text: {summaries[confirmReview.report.id]?.trim()}</p>}
            {reviewError && <p role="alert" className="text-xs text-sx-red-text">{reviewError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" disabled={Boolean(busyId)} onClick={() => setConfirmReview(null)}>Cancel</Button>
              <Button type="button" variant={confirmReview.action === "verify" ? "danger" : "primary"} size="sm" isLoading={Boolean(busyId)} onClick={() => void review()}>Confirm {confirmReview.action === "verify" ? "publication" : "decision"}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminScammerTab;

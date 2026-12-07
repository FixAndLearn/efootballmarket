"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { isSafeEvidenceUrl } from "@/lib/security/externalEvidence";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ExternalLink, RefreshCw, ShieldAlert, X, XCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface RecallClaim {
  id: string;
  order_id: string;
  claimant_id: string;
  claimed_amount: number | null;
  status: string;
  description: string;
  evidence_urls: string[] | null;
  konami_notice_reference: string | null;
  resolution_notes: string | null;
  created_at: string;
  order?: {
    id: string;
    order_number: string;
    buyer_id: string;
    seller_id: string;
    total_amount: number;
    status: string;
  } | null;
}

function money(value: number | null | undefined) {
  return `KES ${Number(value || 0).toLocaleString("en-KE", { maximumFractionDigits: 2 })}`;
}

export default function AdminRecallClaimsPage() {
  const { user, loading: authLoading } = useAuth();
  const accountId = user?.id;
  const accountRef = useRef(accountId);
  accountRef.current = accountId;
  const requestEpoch = useRef(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [claims, setClaims] = useState<RecallClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState<"open" | "all" | "upheld" | "rejected">("open");
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [unresolvedCount, setUnresolvedCount] = useState(0);
  const [confirmDecision, setConfirmDecision] = useState<{
    claim: RecallClaim;
    notes: string;
    outcome: "upheld" | "rejected";
  } | null>(null);

  const loadClaims = useCallback(async () => {
    const epoch = ++requestEpoch.current;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/recall-claims?status=${filter}&page=${page}`, { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (epoch !== requestEpoch.current) return;
      if (!response.ok) throw new Error(payload.error || "Could not load claims.");
      if (!Array.isArray(payload.claims) || typeof payload.total !== "number" || typeof payload.unresolvedCount !== "number") {
        throw new Error("Incomplete claim queue. Refresh before deciding.");
      }
      setClaims(payload.claims);
      setTotal(payload.total);
      setUnresolvedCount(payload.unresolvedCount);
    } catch (err) {
      if (epoch !== requestEpoch.current) return;
      setClaims([]);
      setTotal(0);
      setError(err instanceof Error ? err.message : "Could not load claims.");
    } finally {
      if (epoch === requestEpoch.current) setLoading(false);
    }
  }, [filter, page]);

  useEffect(() => {
    const epochRef = requestEpoch;
    epochRef.current++;
    setClaims([]);
    setConfirmDecision(null);
    setMessage(null);
    setError(null);
    if (authLoading) return;
    if (accountId) void loadClaims();
    else { setLoading(false); setError("Staff session ended. Sign in before viewing private claims."); }
    return () => { epochRef.current++; };
  }, [authLoading, accountId, loadClaims]);

  useEffect(() => {
    if (!confirmDecision) return;
    const returnFocus = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busyId) setConfirmDecision(null);
      if (event.key !== "Tab") return;
      const controls = dialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      if (!controls?.length) return;
      const first = controls[0]; const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); returnFocus?.focus(); };
  }, [confirmDecision, busyId]);

  const requestResolution = (claim: RecallClaim, outcome: "upheld" | "rejected") => {
    const notes = (notesById[claim.id] || "").trim();
    if (Number(claim.claimed_amount) <= 0) {
      setError("No held reserve is recorded. Escalate this claim to support and finance for manual review.");
      return;
    }
    if (notes.length < 20) {
      setError("Explain the evidence and outcome in at least 20 characters before deciding.");
      return;
    }
    setError(null);
    setConfirmDecision({ claim, notes, outcome });
  };

  const confirmAndSubmitResolution = async () => {
    if (!confirmDecision) return;
    const { claim, notes, outcome } = confirmDecision;
    const reviewerId = accountRef.current;

    setBusyId(claim.id);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/recall-claims", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claimId: claim.id, outcome, notes }),
      });
      const payload = await response.json().catch(() => ({}));
      if (reviewerId !== accountRef.current) return;
      if (!response.ok) throw new Error(payload.error || "Resolution failed");
      setMessage(payload.message || "Claim resolved.");
      setConfirmDecision(null);
      window.dispatchEvent(new CustomEvent("efm:admin-refresh"));
      if (claims.length === 1 && page > 0) setPage(page - 1);
      else await loadClaims();
    } catch (err: any) {
      if (reviewerId === accountRef.current) setError(err?.message || "Resolution failed");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-sx-border pb-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-sx-red-text">
            Trust &amp; Safety
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-sx-ink font-display">
            Account-Recovery Claims
          </h1>
          <p className="text-xs sm:text-sm text-sx-muted mt-1 max-w-2xl">
            Review reports that a sold eFootball account was recovered. Eligible claims freeze only a positive held seller reserve; completed or zero-held cases need support and finance review, not an automatic refund decision.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-3 py-2 rounded-lg border border-sx-red-border bg-sx-red-tint text-sx-red-text text-xs font-bold">
            {error ? "Queue unavailable" : `${unresolvedCount} unresolved`}
          </span>
          <Button variant="secondary" size="sm" onClick={() => void loadClaims()} disabled={loading}>
            <RefreshCw className="w-4 h-4" /> Refresh
          </Button>
        </div>
      </header>

      {error && (
        <div role="alert" className="p-3 rounded-xl border border-sx-red-border bg-sx-red-tint text-sx-red-text text-xs">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="p-3 rounded-xl border border-sx-green-border bg-sx-green-tint text-sx-green-text text-xs">
          {message}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-b border-sx-border pb-3" role="group" aria-label="Filter recovery claims">
        <button
          type="button"
          aria-pressed={filter === "open"}
          onClick={() => { setFilter("open"); setPage(0); }}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
            filter === "open" ? "bg-sx-contrast text-sx-contrast-fg" : "text-sx-muted hover:bg-sx-stone"
          }`}
        >
          Unresolved {error ? "" : `(${unresolvedCount})`}
        </button>
        <button
          type="button"
          aria-pressed={filter === "all"}
          onClick={() => { setFilter("all"); setPage(0); }}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
            filter === "all" ? "bg-sx-contrast text-sx-contrast-fg" : "text-sx-muted hover:bg-sx-stone"
          }`}
        >
          All claims
        </button>
        {(["upheld", "rejected"] as const).map((status) => <button key={status} type="button" aria-pressed={filter === status} onClick={() => { setFilter(status); setPage(0); }} className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${filter === status ? "bg-sx-contrast text-sx-contrast-fg" : "text-sx-muted hover:bg-sx-stone"}`}>{status === "upheld" ? "Upheld / refund due" : "Rejected"}</button>)}
      </div>

      {loading ? (
        <p className="text-xs text-sx-muted py-8 text-center">Loading claim queue…</p>
      ) : error ? <p role="alert" className="text-xs text-sx-red-text">Claims could not be loaded. This is not a cleared queue.</p> : claims.length === 0 ? (
        <div className="rounded-2xl border border-sx-border bg-sx-card p-10 text-center">
          <CheckCircle2 className="w-8 h-8 text-sx-green-text mx-auto mb-3" />
          <h2 className="font-bold text-sx-ink">No claims on this page</h2>
          <p className="text-xs text-sx-muted mt-1">{filter === "open" && total === 0 ? "No recovery claims await review." : "Change filters or return to an earlier page."}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {claims.map((claim) => {
            const open = ["open", "investigating"].includes(claim.status);
            const hasClaimedReserve = Number(claim.claimed_amount) > 0;
            const evidence = (claim.evidence_urls || []).filter(isSafeEvidenceUrl);
            return (
              <article
                key={claim.id}
                className="rounded-2xl border border-sx-border bg-sx-card overflow-hidden"
              >
                <div className="p-4 sm:p-5 border-b border-sx-border flex flex-col md:flex-row md:items-start md:justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        open ? "bg-sx-red-tint text-sx-red-text" : "bg-sx-stone text-sx-muted"
                      }`}
                    >
                      <ShieldAlert className="w-5 h-5" />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-bold text-sx-ink">
                          Order {claim.order?.order_number || claim.order_id.slice(0, 8)}
                        </h2>
                        <span
                          className={`text-[11px] uppercase tracking-wide font-bold px-2 py-0.5 rounded-full border ${
                            open
                              ? "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text"
                              : "bg-sx-stone border-sx-border text-sx-muted"
                          }`}
                        >
                          {claim.status}
                        </span>
                      </div>
                      <p className="text-xs text-sx-muted mt-1">
                        Claimed {money(claim.claimed_amount)} ·{" "}
                        {new Date(claim.created_at).toLocaleString("en-KE")}
                      </p>
                      <p className="text-[11px] text-sx-muted mt-1 break-all font-mono">
                        Claim {claim.id} · buyer {claim.claimant_id} · seller{" "}
                        {claim.order?.seller_id || "unknown"}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={`/orders/${claim.order_id}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-sx-green-text hover:underline"
                  >
                    Open order <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>

                <div className="p-4 sm:p-5 grid lg:grid-cols-[1fr_320px] gap-5">
                  <div className="space-y-4">
                    <section>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-sx-muted mb-1">
                        Buyer report
                      </h3>
                      <p className="text-sm text-sx-ink whitespace-pre-wrap">{claim.description}</p>
                    </section>
                    {claim.konami_notice_reference && (
                      <section>
                        <h3 className="text-xs font-bold uppercase tracking-wide text-sx-muted mb-1">
                          Konami notice reference
                        </h3>
                        <p className="text-sm text-sx-ink">{claim.konami_notice_reference}</p>
                      </section>
                    )}
                    {(claim.evidence_urls?.length || 0) > 0 && (
                      <section>
                        <h3 className="text-xs font-bold uppercase tracking-wide text-sx-muted mb-2">
                          Evidence ({evidence.length})
                        </h3>
                        <p className="mb-2 text-[11px] text-sx-amber-text">External links are supplied by the claimant, not verified by EFM. Never enter staff credentials or OTPs on an evidence site.</p>
                        <div className="flex flex-wrap gap-2">
                          {evidence.map((url, index) => (
                            <a key={`${url}-${index}`} href={url} target="_blank" rel="noopener noreferrer"
                              className="rounded-lg border border-sx-border px-3 py-2 text-xs text-sx-green-text hover:bg-sx-stone break-all">
                              Evidence {index + 1}: {new URL(url).hostname} ↗
                            </a>
                          ))}
                        </div>
                        {(claim.evidence_urls?.length || 0) > evidence.length && <p className="text-xs text-sx-red-text">Unsafe legacy evidence URLs were hidden. Ask the buyer for a safe HTTPS link.</p>}
                      </section>
                    )}
                    {claim.resolution_notes && (
                      <section>
                        <h3 className="text-xs font-bold uppercase tracking-wide text-sx-muted mb-1">
                          Resolution notes
                        </h3>
                        <p className="text-sm text-sx-ink">{claim.resolution_notes}</p>
                      </section>
                    )}
                  </div>

                  {open && (
                    <div className="rounded-xl bg-sx-subtle border border-sx-border p-4 space-y-3 self-start">
                      <div className="flex gap-2 text-xs text-sx-muted">
                        <AlertTriangle className="w-4 h-4 text-sx-amber-text shrink-0" />
                        <p>
                          Upholding restricts the seller and parks a positive held reserve in{" "}
                          <code className="font-mono">refund_pending</code> for a separately verified manual buyer refund. Rejection releases the seller&apos;s held reserve immediately (super admins only) inside the same atomic RPC — ledger, notices and audit included.
                        </p>
                      </div>
                      {!hasClaimedReserve && <p role="alert" className="text-xs font-semibold text-sx-red-text">
                        This legacy claim records no held reserve. Both financial decisions are blocked; escalate to support and finance for a separately funded remedy.
                      </p>}
                      <label className="block text-xs font-semibold text-sx-ink" htmlFor={`notes-${claim.id}`}>
                        Decision notes
                      </label>
                      <textarea
                        id={`notes-${claim.id}`}
                        value={notesById[claim.id] || ""}
                        onChange={(event) =>
                          setNotesById((current) => ({ ...current, [claim.id]: event.target.value }))
                        }
                        minLength={20}
                        maxLength={4000}
                        rows={4}
                        placeholder="Summarize evidence reviewed and why this outcome is fair…"
                        className="w-full rounded-lg border border-sx-border bg-sx-canvas p-3 text-xs text-sx-ink outline-none focus:ring-2 focus:ring-sx-green"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={Boolean(busyId) || !hasClaimedReserve || (notesById[claim.id] || "").trim().length < 20}
                          onClick={() => requestResolution(claim, "upheld")}
                        >
                          <ShieldAlert className="w-4 h-4" /> Uphold
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={Boolean(busyId) || !hasClaimedReserve || (notesById[claim.id] || "").trim().length < 20}
                          title="Rejecting releases the seller's held reserve. Super admin only; recorded with your notes."
                          onClick={() => requestResolution(claim, "rejected")}
                        >
                          <XCircle className="w-4 h-4" /> Reject
                        </Button>
                      </div>
                      {busyId === claim.id && (
                        <p className="text-xs text-sx-muted text-center">Resolving claim safely…</p>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {!loading && !error && total > 0 && <nav aria-label="Recovery claim pages" className="flex items-center justify-between gap-3 text-xs text-sx-muted">
        <span>Showing {page * 20 + 1}–{Math.min((page + 1) * 20, total)} of {total}</span>
        <div className="flex gap-2"><Button type="button" variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((current) => current - 1)}>Previous</Button><Button type="button" variant="outline" size="sm" disabled={(page + 1) * 20 >= total} onClick={() => setPage((current) => current + 1)}>Next</Button></div>
      </nav>}

      {/* Confirmation Modal */}
      {confirmDecision && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby="recall-decision-title" aria-describedby="recall-decision-details" className="w-full max-w-md rounded-2xl border border-sx-border bg-sx-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 id="recall-decision-title" className="text-base font-bold text-sx-ink">
                {confirmDecision.outcome === "upheld" ? "Uphold Recovery Claim" : "Reject Recovery Claim"}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmDecision(null)}
                disabled={Boolean(busyId)}
                aria-label="Close decision dialog"
                className="text-sx-muted hover:text-sx-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p id="recall-decision-details" className="text-xs text-sx-ink-soft">
              {confirmDecision.outcome === "upheld"
                ? "Upholding restricts the seller, archives their live listings, and parks held funds in refund_pending so an admin can arrange and verify the separate manual refund in Orders & Escrow."
                : "Rejecting releases the seller's held reserve to their available balance inside one atomic RPC. Super admin only. This cannot be undone except by finance reconciliation."}
            </p>
            <div className="rounded-xl bg-sx-subtle border border-sx-border p-3 text-xs text-sx-ink">
              Notes: {confirmDecision.notes}
            </div>
            {error && <p role="alert" className="text-xs text-sx-red-text">{error} Check the claim and ledger before retrying.</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" disabled={Boolean(busyId)} onClick={() => setConfirmDecision(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                isLoading={busyId === confirmDecision.claim.id}
                onClick={() => void confirmAndSubmitResolution()}
              >
                Confirm Ruling
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

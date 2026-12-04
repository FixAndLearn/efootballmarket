"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { STATUS_LABELS, TOPIC_LABELS, type SupportCasePublic, type SupportStatus } from "@/lib/support/cases";
import { RefreshCw } from "lucide-react";

type AdminCase = SupportCasePublic & { user_id: string; revision: number };
type Filter = "active" | "all" | SupportStatus;

function CaseCard({ item, onUpdated }: { item: AdminCase; onUpdated: (caseValue: AdminCase) => void }) {
  const [status, setStatus] = useState<SupportStatus>(item.status);
  const [response, setResponse] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setStatus(item.status);
    setResponse("");
  }, [item.id, item.status, item.public_response]);

  const save = async () => {
    if (status === "resolved" && response.trim().length < 10) {
      setError("Add a customer-visible response of at least 10 characters before resolving.");
      return;
    }
    if (response.trim() && response.trim().length < 10) {
      setError("A customer-visible response must be at least 10 characters.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/support-cases", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseId: item.id, revision: item.revision, status, ...(response.trim() ? { publicResponse: response.trim() } : {}) }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Case update failed.");
      onUpdated(data.case);
      window.dispatchEvent(new CustomEvent("efm:admin-refresh"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Case update failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="rounded-2xl border border-sx-border bg-sx-canvas p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-bold font-mono text-sm text-sx-ink">{item.case_number}</h3>
          <p className="text-xs text-sx-muted">{TOPIC_LABELS[item.topic]} · {new Date(item.created_at).toLocaleString("en-KE")}</p>
        </div>
        <span className="rounded-full bg-sx-amber-tint border border-sx-amber-border px-3 py-1 text-xs text-sx-amber-text">{STATUS_LABELS[item.status]}</span>
      </div>
      <p className="text-xs text-sx-muted break-all">Requester ID: {item.user_id} {item.reference ? `· Reference: ${item.reference}` : ""}</p>
      {item.order_id && (
        <Link href={`/orders/${item.order_id}`} className="text-xs font-bold text-sx-green-text underline">View verified linked order</Link>
      )}
      <p className="whitespace-pre-wrap break-words text-sm text-sx-ink rounded-xl bg-sx-subtle border border-sx-border p-3">{item.description}</p>
      {item.public_response && <p className="text-xs text-sx-ink-soft">Latest customer-visible response: {item.public_response}</p>}
      <p className="text-[11px] text-sx-muted">For a funded order dispute, use the Order Room’s dispute action. Updating this case never moves funds or pauses escrow.</p>
      <div className="grid sm:grid-cols-[180px_1fr] gap-3">
        <label className="text-xs font-semibold text-sx-ink" htmlFor={`case-status-${item.id}`}>
          Status
          <select id={`case-status-${item.id}`} value={status} onChange={(e) => setStatus(e.target.value as SupportStatus)} className="mt-1 block w-full rounded-lg border border-sx-border bg-sx-canvas p-2 text-xs">
            <option value="open">Received</option>
            <option value="in_progress">In progress</option>
            <option value="resolved">Resolved</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-sx-ink" htmlFor={`case-response-${item.id}`}>
          New customer-visible response
          <textarea id={`case-response-${item.id}`} value={response} onChange={(e) => setResponse(e.target.value)} maxLength={2000} rows={3} placeholder="What was checked and what happens next? Never include credentials or PINs." className="mt-1 block w-full rounded-lg border border-sx-border bg-sx-canvas p-2 text-xs" />
        </label>
      </div>
      {error && <p role="alert" className="text-xs text-sx-red-text">{error}</p>}
      <Button type="button" variant="primary" size="sm" onClick={() => void save()} disabled={busy || (status === item.status && !response.trim())} isLoading={busy}>
        Save case update
      </Button>
    </article>
  );
}

export function AdminSupportCasesTab() {
  const [cases, setCases] = useState<AdminCase[]>([]);
  const [filter, setFilter] = useState<Filter>("active");
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestSequence = useRef(0);

  const load = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/support-cases?status=${filter}&page=${page}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load support cases.");
      if (sequence !== requestSequence.current) return;
      setCases(data.cases || []);
      setTotal(Number(data.total || 0));
    } catch (err) {
      if (sequence !== requestSequence.current) return;
      setCases([]);
      setTotal(0);
      setError(err instanceof Error ? err.message : "Could not load support cases.");
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, [filter, page]);

  useEffect(() => { void load(); }, [load]);

  return (
    <section className="space-y-4" aria-labelledby="support-queue-title">
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div>
          <h2 id="support-queue-title" className="text-lg font-extrabold text-sx-ink">Private support cases</h2>
          <p className="text-xs text-sx-muted">Paginated private requests. Staff responses appear in the customer’s case list; status updates send an in-app notification.</p>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={() => void load()} isLoading={loading}>
          <RefreshCw className="w-4 h-4" /> Refresh
        </Button>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter support cases">
        {(["active", "open", "in_progress", "resolved", "all"] as const).map((option) => (
          <button key={option} type="button" aria-pressed={filter === option} onClick={() => { setPage(0); setFilter(option); }} className={`min-h-9 px-3 rounded-full border text-xs font-semibold ${filter === option ? "bg-sx-green text-white border-sx-green" : "bg-sx-subtle text-sx-ink border-sx-border"}`}>
            {option === "active" ? "Needs review" : option.replaceAll("_", " ")}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="rounded-xl bg-sx-red-tint border border-sx-red-border text-sx-red-text p-3 text-xs">{error}</p>}
      {loading ? <p className="text-sm text-sx-muted">Loading cases…</p> : cases.length === 0 ? <p className="text-sm text-sx-muted">No cases in this filter.</p> : (
        <div className="grid gap-3">
          {cases.map((item) => <CaseCard key={item.id} item={item} onUpdated={() => { void load(); }} />)}
        </div>
      )}
      <div className="flex items-center gap-3 text-xs text-sx-muted" aria-label="Support case pages">
        <Button type="button" variant="secondary" size="sm" disabled={loading || page === 0} onClick={() => setPage((current) => current - 1)}>Previous</Button>
        <span>Page {page + 1} · {total} case{total === 1 ? "" : "s"}</span>
        <Button type="button" variant="secondary" size="sm" disabled={loading || (page + 1) * 40 >= total} onClick={() => setPage((current) => current + 1)}>Next</Button>
      </div>
    </section>
  );
}

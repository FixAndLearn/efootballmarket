"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";

/** Records are leads, not confirmed payments; no manual matching by amount or phone. */
export function UnlinkedCallbackInbox() {
  const [events, setEvents] = useState<any[] | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [canRecover, setCanRecover] = useState(false);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  async function load(nextPage = 0) {
    setBusy(true); setMessage("");
    try {
      const res = await fetch(`/api/admin/payments/callback-inbox?page=${nextPage}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.events) || typeof data.total !== "number") throw new Error();
      setEvents(data.events); setCanRecover(data.canRecover === true); setPage(nextPage); setHasMore(data.hasMore === true);
      setMessage(`${data.total} recorded reference(s) · page ${nextPage + 1}. Entries are not automatically cleared.`);
    } catch { setEvents(null); setMessage("Inbox is disabled or unavailable. This does not prove there are no early callbacks."); }
    finally { setBusy(false); }
  }
  async function recover(id: string) {
    setBusy(true); setMessage("");
    try {
      const res = await fetch("/api/admin/payments/callback-inbox", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      const data = await res.json(); setMessage(res.ok ? data.message : data.error || "Recovery could not be confirmed.");
    } catch { setMessage("Recovery response was lost. Check the ledger and provider before retrying; do not request another payment."); }
    finally { setBusy(false); }
  }
  return <section className="rounded-xl border border-sx-amber-border bg-sx-amber-tint p-4 space-y-3">
    <h3 className="font-bold text-sx-ink">Unlinked callback references</h3>
    <p className="text-sm text-sx-amber-text">An authenticated callback is only a lead, not proof of payment or ownership. Reconcile with the provider and ledger; never match by phone or amount alone. Entries remain in this audit list even after a later retry succeeds.</p>
    <Button type="button" size="sm" disabled={busy} isLoading={busy} onClick={() => void load(0)}>Load callback inbox</Button>
    {message && <p role="status" className="text-sm text-sx-ink">{message}</p>}
    {events && <div className="flex gap-2"><Button type="button" size="sm" disabled={busy || page === 0} onClick={() => void load(page - 1)}>Previous</Button><Button type="button" size="sm" disabled={busy || !hasMore} onClick={() => void load(page + 1)}>Next</Button></div>}
    {events && events.map((event: any) => <div key={event.id} className="rounded-lg border border-sx-border bg-sx-card p-3 text-xs text-sx-muted break-all">
      <p>{event.received_at} · {event.provider} · reported {event.reported_success ? "success" : "non-success"} (unverified)</p>
      <p>Checkout: {event.checkout_request_id || "—"} · Merchant: {event.merchant_request_id || "—"}</p>
      <p>Inbox ID: {event.id}</p>
      {canRecover && <Button type="button" size="sm" disabled={busy} onClick={() => void recover(event.id)}>Check linked tournament payment</Button>}
    </div>)}
  </section>;
}

"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  MessageCircle,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";
import { formatDisplayPhone, formatWhatsAppPhone } from "@/lib/utils/phone";

type PingFilter = "all" | "pending" | "available" | "unavailable";

export function AdminAvailabilityPingsPanel() {
  const [pings, setPings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<PingFilter>("all");
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPings = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/listings/availability?admin=1", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load availability requests. Try refreshing.");
      const data = await res.json();
      setPings(data.pings || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load availability requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPings();
  }, [loadPings]);

  const counts = useMemo(() => ({
    all: pings.length,
    pending: pings.filter((ping) => ping.status === "pending").length,
    available: pings.filter((ping) => ping.status === "available").length,
    unavailable: pings.filter((ping) => ping.status === "unavailable").length,
  }), [pings]);

  const visiblePings = useMemo(() => {
    const filtered = filter === "all" ? pings : pings.filter((ping) => ping.status === filter);
    return showAll ? filtered : filtered.slice(0, 6);
  }, [filter, pings, showAll]);

  const handleMarkStatus = async (pingId: string, status: "available" | "unavailable") => {
    setBusyId(pingId);
    setError(null);
    try {
      const res = await fetch("/api/listings/availability", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pingId, status }),
      });
      if (!res.ok) throw new Error("Could not update this availability request.");
      await loadPings();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this request.");
    } finally {
      setBusyId(null);
    }
  };

  if (!loading && pings.length === 0 && !error) return null;

  const filters: { id: PingFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "pending", label: "Waiting" },
    { id: "available", label: "Available" },
    { id: "unavailable", label: "Unavailable" },
  ];

  return (
    <section aria-labelledby="availability-pings-heading" className="overflow-hidden rounded-2xl border border-pitch-border bg-pitch-surface shadow-lg">
      <div className="border-b border-pitch-border bg-gradient-to-r from-sx-green-tint/60 via-pitch-surface to-pitch-surface p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sx-green-border bg-sx-green-tint text-sx-green-text">
              <BellRing className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="availability-pings-heading" className="text-sm font-bold text-sx-ink sm:text-base">Buyer availability</h2>
                <span className="rounded-full border border-pitch-border bg-pitch-card px-2 py-0.5 text-[10px] font-bold text-sx-muted">{counts.pending} waiting</span>
              </div>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-sx-muted">Recent buyers checking whether a listed squad is still available. Contact either party or update the seller-confirmed status.</p>
            </div>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={loadPings} isLoading={loading} className="min-h-10 w-full shrink-0 sm:w-auto">
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </Button>
        </div>

        <div className="mt-4 flex gap-2 overflow-x-auto pb-0.5" role="group" aria-label="Filter buyer availability requests">
          {filters.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={filter === option.id}
              onClick={() => { setFilter(option.id); setShowAll(false); }}
              className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[11px] font-bold transition-colors ${filter === option.id ? "border-sx-green-border bg-sx-green-tint text-sx-green-text" : "border-pitch-border bg-pitch-card text-sx-muted hover:text-sx-ink"}`}
            >
              {option.label}<span className="opacity-70">{counts[option.id]}</span>
            </button>
          ))}
        </div>
      </div>

      {error && <p role="alert" className="mx-4 mt-4 rounded-xl border border-sx-red-border bg-sx-red-tint px-3 py-2 text-xs text-sx-red-text sm:mx-5">{error}</p>}

      {loading && pings.length === 0 ? (
        <div className="p-8 text-center text-xs text-sx-muted">Loading availability requests…</div>
      ) : visiblePings.length === 0 ? (
        <div className="p-8 text-center text-xs text-sx-muted">No {filter === "all" ? "availability requests" : `${filter} requests`} right now.</div>
      ) : (
        <div className="divide-y divide-pitch-border/70">
          {visiblePings.map((p) => {
            const sellerPhone = p.seller?.phone_number || "";
            const buyerPhone = p.buyer_phone || p.buyer?.phone_number || "";
            const title = p.listing?.title || "Listed Squad";
            const priceText = formatCurrency(p.listing?.price || 0, p.listing?.currency || "KES");
            const statusLabel = p.status === "pending" ? "Waiting on seller" : p.status;
            const statusClass = p.status === "available"
              ? "border-sx-green-border bg-sx-green-tint text-sx-green-text"
              : p.status === "unavailable"
                ? "border-sx-red-border bg-sx-red-tint text-sx-red-text"
                : "border-sx-amber-border bg-sx-amber-tint text-sx-amber-text";

            return (
              <article key={p.id} className="p-4 transition-colors hover:bg-pitch-card/30 sm:p-5">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${statusClass}`}>{statusLabel}</span>
                      <span className="text-xs font-bold text-sx-green-text">{priceText}</span>
                    </div>
                    <Link href={`/listings/${p.listing_id}`} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex max-w-full items-center gap-1.5 text-sm font-bold leading-snug text-sx-ink hover:text-sx-green-text">
                      <span className="truncate">{title}</span><ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                    </Link>
                    <div className="mt-2 grid gap-1 text-xs text-sx-muted sm:grid-cols-2 sm:gap-x-4">
                      <p className="min-w-0 truncate">Seller <strong className="text-sx-ink-soft">@{p.seller?.username || "seller"}</strong>{sellerPhone && <span> · {formatDisplayPhone(sellerPhone)}</span>}</p>
                      <p className="min-w-0 truncate">Buyer <strong className="text-sx-ink-soft">{p.buyer_name || p.buyer?.username || "Interested Buyer"}</strong>{buyerPhone && <span> · {formatDisplayPhone(buyerPhone)}</span>}</p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 lg:max-w-[390px] lg:justify-end">
                    {sellerPhone && (
                      <a href={`https://wa.me/${formatWhatsAppPhone(sellerPhone)}?text=${encodeURIComponent(`Hello @${p.seller?.username || "Trader"}, this is eFootballMarket Admin. A buyer just tapped to check if your squad "${title}" (${priceText}) is still available for escrow handover. Is it ready?`)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-sx-green-border bg-sx-green-tint px-3 text-[11px] font-bold text-sx-green-text transition hover:brightness-95 sm:flex-none">
                        <MessageCircle className="h-3.5 w-3.5" /> Seller
                      </a>
                    )}
                    {buyerPhone && (
                      <a href={`https://wa.me/${formatWhatsAppPhone(buyerPhone)}?text=${encodeURIComponent(`Hello ${p.buyer_name || "Trader"}, this is eFootballMarket Admin regarding "${title}" (${priceText}). Let us know if you need help completing M-Pesa Till 1572931 Escrow checkout: https://www.efootballmarket.co.ke/pay/${p.listing_id}`)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-pitch-border bg-pitch-card px-3 text-[11px] font-bold text-sx-ink-soft transition hover:border-sx-green-border hover:text-sx-ink sm:flex-none">
                        <MessageCircle className="h-3.5 w-3.5 text-sx-green-text" /> Buyer
                      </a>
                    )}
                    {p.status === "pending" && (
                      <div className="flex w-full gap-2 border-t border-pitch-border pt-2 lg:w-auto lg:border-0 lg:pt-0">
                        <Button type="button" variant="secondary" size="sm" disabled={busyId === p.id} onClick={() => handleMarkStatus(p.id, "available")} className="min-h-10 flex-1 border-sx-green-border text-[11px] font-bold text-sx-green-text lg:flex-none">
                          <CheckCircle2 className="h-3.5 w-3.5" /><span>Available</span>
                        </Button>
                        <Button type="button" variant="danger" size="sm" disabled={busyId === p.id} onClick={() => handleMarkStatus(p.id, "unavailable")} className="min-h-10 flex-1 text-[11px] font-bold lg:flex-none">
                          <XCircle className="h-3.5 w-3.5" /><span>Unavailable</span>
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {counts[filter] > 6 && (
        <div className="border-t border-pitch-border p-3 text-center">
          <button type="button" onClick={() => setShowAll((value) => !value)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-bold text-sx-muted hover:bg-pitch-card hover:text-sx-ink">
            {showAll ? <><ChevronUp className="h-4 w-4" /> Show fewer</> : <><ChevronDown className="h-4 w-4" /> Show all {counts[filter]}</>}
          </button>
        </div>
      )}
    </section>
  );
}

"use client";

import React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { AdminAvailabilityPingsPanel } from "@/components/admin/AdminAvailabilityPingsPanel";
import { formatCurrency } from "@/lib/utils";
import { formatDisplayPhone, formatWhatsAppPhone } from "@/lib/utils/phone";
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock,
  Copy,
  Layers,
  MessageCircle,
  Search,
  XCircle,
} from "lucide-react";

interface AdminListingsTabProps {
  listings: any[];
  pendingListings: any[];
  pendingReviewCount: number;
  filteredListings: any[];
  listingSearch: string;
  onChangeSearch: (q: string) => void;
  listingStatusFilter: "pending_review" | "all" | "published" | "other";
  onChangeStatusFilter: (filter: "pending_review" | "all" | "published" | "other") => void;
  listingWhatsAppDraft: { title: string; message: string; url: string | null } | null;
  copiedListingMessage: boolean;
  onCopyListingWhatsAppMessage: () => void;
  actionLoading: boolean;
  onReviewDecision: (listing: any, decision: "approve" | "reject") => void;
  onOpenRejectModal: (listing: any) => void;
  onOpenTakedownModal: (listing: any) => void;
  onModerateListing: (listingId: string, action: "take_down" | "reinstate", reason?: string) => void;
}

export function AdminListingsTab({
  listings,
  pendingListings,
  pendingReviewCount,
  filteredListings,
  listingSearch,
  onChangeSearch,
  listingStatusFilter,
  onChangeStatusFilter,
  listingWhatsAppDraft,
  copiedListingMessage,
  onCopyListingWhatsAppMessage,
  actionLoading,
  onReviewDecision,
  onOpenRejectModal,
  onOpenTakedownModal,
  onModerateListing,
}: AdminListingsTabProps) {
  return (
    <div className="space-y-6 animate-in fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-pitch-border/80 pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-sx-info-text text-xs font-bold uppercase tracking-wider mb-1">
            <Layers className="w-3.5 h-3.5" />
            <span>Squad Inventory Moderation</span>
          </div>
          <h2 className="text-2xl font-bold text-sx-ink font-display flex items-center gap-2.5">
            <span>Squad Listings</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-sx-info-tint text-sx-info-text border border-sx-info-border font-mono font-bold">
              {filteredListings.length} shown
            </span>
          </h2>
          <p className="text-xs text-sx-muted mt-0.5">
            Review submissions here. Approved listings go live; rejected listings get the reason by in-app notification and email.
          </p>
        </div>
        <div className="relative min-w-[260px]">
          <Search className="w-4 h-4 text-sx-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={listingSearch}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder="Search listing or seller..."
            className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-pitch-surface border border-pitch-border text-xs text-sx-ink-soft placeholder:text-sx-muted focus:outline-none focus:border-sx-green shadow-sm"
          />
        </div>
      </div>

      <section
        aria-labelledby="pending-publish-heading"
        className="overflow-hidden rounded-2xl border border-sx-amber-border bg-gradient-to-br from-sx-amber-tint/60 to-pitch-surface"
      >
        <div className="flex flex-col gap-3 border-b border-sx-amber-border/50 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sx-amber-border bg-sx-amber-tint text-sx-amber-text">
              <Clock className="h-4 w-4" />
            </span>
            <div>
              <h3 id="pending-publish-heading" className="text-sm font-bold text-sx-ink">
                Accounts awaiting review &amp; publish
              </h3>
              <p className="mt-0.5 text-xs text-sx-muted">
                Seller-submitted squads waiting for moderation before they go live.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onChangeStatusFilter("pending_review");
              onChangeSearch("");
              document
                .getElementById("listing-moderation-table")
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-sx-amber-text px-4 text-xs font-bold text-white transition hover:brightness-110"
          >
            <span>
              {pendingReviewCount ? `Review queue · ${pendingReviewCount}` : "Queue clear"}
            </span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
        {pendingListings.length > 0 ? (
          <div className="grid gap-px bg-sx-amber-border/30 sm:grid-cols-2 lg:grid-cols-3">
            {pendingListings.slice(0, 3).map((listing) => (
              <div key={listing.id} className="min-w-0 bg-pitch-surface/90 p-4">
                <p className="truncate text-xs font-bold text-sx-ink">
                  {listing.title || "Squad account"}
                </p>
                <p className="mt-1 truncate text-[11px] text-sx-muted">
                  @{listing.seller?.username || "Seller"} <span className="px-1">·</span>{" "}
                  {listing.platform || "Platform not set"}
                </p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-sx-green-text">
                    {formatCurrency(listing.price || 0, listing.currency || "KES")}
                  </span>
                  <span className="rounded-full border border-sx-amber-border px-2 py-0.5 text-[9px] font-bold uppercase text-sx-amber-text">
                    Needs review
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="px-4 py-3 text-xs text-sx-muted sm:px-5">
            Nothing is waiting right now. New submissions will appear here.
          </p>
        )}
      </section>

      <div role="group" aria-label="Filter listings by review status" className="flex flex-wrap gap-2">
        {(
          [
            { id: "pending_review", label: `Needs Review (${pendingReviewCount})` },
            { id: "all", label: `All Listings (${listings.length})` },
            { id: "published", label: "Published" },
            { id: "other", label: "Other / Closed" },
          ] as const
        ).map((filterOption) => (
          <button
            key={filterOption.id}
            type="button"
            aria-pressed={listingStatusFilter === filterOption.id}
            onClick={() => onChangeStatusFilter(filterOption.id)}
            className={`min-h-10 rounded-full border px-4 py-2 text-xs font-bold transition-colors ${
              listingStatusFilter === filterOption.id
                ? "border-sx-info-border bg-sx-info-tint text-sx-info-text"
                : "border-pitch-border bg-pitch-surface text-sx-muted hover:text-sx-ink"
            }`}
          >
            {filterOption.label}
          </button>
        ))}
      </div>

      {listingWhatsAppDraft && (
        <div
          role="status"
          className="rounded-2xl border border-sx-green-border bg-sx-green-tint p-4 space-y-3"
        >
          <div>
            <p className="text-sm font-bold text-sx-ink">
              Rejection reason ready for WhatsApp
            </p>
            <p className="mt-1 text-xs text-sx-ink-soft">
              The seller was notified in-app and by email where available. WhatsApp opens a prefilled draft; review it and tap Send there.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onCopyListingWhatsAppMessage}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-sx-contrast px-3 py-2 text-xs font-bold text-sx-contrast-fg"
            >
              <Copy className="h-4 w-4" /> {copiedListingMessage ? "Copied" : "Copy message"}
            </button>
            {listingWhatsAppDraft.url ? (
              <a
                href={listingWhatsAppDraft.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-sx-green-border bg-sx-canvas px-3 py-2 text-xs font-bold text-sx-green-text hover:bg-sx-stone"
              >
                <MessageCircle className="h-4 w-4" /> Open seller WhatsApp
              </a>
            ) : (
              <span className="text-xs text-sx-muted">
                No seller WhatsApp number is on file; copy the message and contact them manually.
              </span>
            )}
          </div>
          <details className="text-xs text-sx-muted">
            <summary className="cursor-pointer font-semibold">Preview message</summary>
            <p className="mt-2 whitespace-pre-wrap rounded-lg bg-pitch-card p-3 text-sx-ink-soft">
              {listingWhatsAppDraft.message}
            </p>
          </details>
        </div>
      )}

      <AdminAvailabilityPingsPanel />

      <div
        id="listing-moderation-table"
        className="scroll-mt-24 bg-pitch-surface border border-pitch-border rounded-2xl overflow-hidden shadow-xl"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-pitch-card border-b border-pitch-border text-sx-muted text-[11px] uppercase tracking-wider">
              <tr>
                <th className="p-3.5">Listing Title</th>
                <th className="p-3.5">Seller</th>
                <th className="p-3.5">Price</th>
                <th className="p-3.5">Platform & OVR</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Moderation Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pitch-border/60">
              {filteredListings.length > 0 ? (
                filteredListings.map((l) => (
                  <tr key={l.id} className="hover:bg-pitch-card/40 transition-colors">
                    <td className="p-3.5">
                      <Link
                        href={`/listings/${l.id}`}
                        className="font-bold text-sx-ink hover:text-sx-amber-text transition-colors block max-w-xs truncate"
                      >
                        {l.title}
                      </Link>
                      <span className="text-[10px] text-sx-muted">ID: {l.id.slice(0, 8)}...</span>
                    </td>
                    <td className="p-3.5 text-sx-ink-soft">
                      <span className="font-semibold block">@{l.seller?.username || "Unknown"}</span>
                      {l.seller?.phone_number && (
                        <span className="block text-[10px] font-mono text-sx-muted">
                          {formatDisplayPhone(l.seller.phone_number)}
                        </span>
                      )}
                      {l.seller?.is_suspended && (
                        <span className="block text-[10px] text-sx-red-text font-bold">
                          Banned Seller
                        </span>
                      )}
                    </td>
                    <td className="p-3.5 font-bold text-sx-green-text">
                      {formatCurrency(l.price, l.currency || "KES")}
                    </td>
                    <td className="p-3.5 text-sx-muted">
                      <span>{l.platform}</span> <span className="text-sx-muted">/</span>{" "}
                      <span>OVR {l.overall_team_strength}</span>
                    </td>
                    <td className="p-3.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                          l.status === "pending_review"
                            ? "bg-sx-amber-tint text-sx-amber-text border border-sx-amber-border"
                            : l.status === "published" || l.status === "active"
                            ? "bg-sx-green-tint text-sx-green-text border border-sx-green-border"
                            : l.status === "in_escrow"
                            ? "bg-sx-amber-tint text-sx-amber-text border border-sx-amber-border"
                            : l.status === "sold"
                            ? "bg-sx-info-tint text-sx-info-text border border-sx-info-border"
                            : l.status === "suspended" || l.status === "archived"
                            ? "bg-sx-red-tint text-sx-red-text border border-sx-red-border"
                            : "bg-sx-stone text-sx-muted"
                        }`}
                      >
                        {l.status}
                      </span>
                    </td>
                    <td className="p-3.5 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {l.seller?.phone_number && (
                          <a
                            href={`https://wa.me/${formatWhatsAppPhone(
                              l.seller.phone_number
                            )}?text=${encodeURIComponent(
                              `Hello @${
                                l.seller.username || "Trader"
                              }, this is eFootballMarket Admin regarding your listed squad "${
                                l.title
                              }" (${formatCurrency(l.price, l.currency || "KES")}).`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Reach seller on WhatsApp directly"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#25D366]/15 border border-[#25D366]/40 text-sx-green-text hover:bg-[#25D366]/25 text-[11px] font-bold transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                        {l.status === "pending_review" ? (
                          <div className="flex flex-col gap-1.5">
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              onClick={() => onReviewDecision(l, "approve")}
                              disabled={actionLoading}
                              className="text-[11px] font-semibold py-1 px-2.5 whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Approve &amp; Publish
                            </Button>
                            <Button
                              type="button"
                              variant="danger"
                              size="sm"
                              onClick={() => onOpenRejectModal(l)}
                              disabled={actionLoading}
                              className="text-[11px] font-semibold py-1 px-2.5 whitespace-nowrap"
                            >
                              <XCircle className="w-3.5 h-3.5 mr-1" /> Reject with reason
                            </Button>
                          </div>
                        ) : l.status === "published" || l.status === "active" ? (
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            onClick={() => onOpenTakedownModal(l)}
                            className="text-xs font-semibold py-1 px-2.5"
                          >
                            <Ban className="w-3.5 h-3.5 mr-1" />
                            Bring Down
                          </Button>
                        ) : ["archived", "suspended"].includes(l.status) ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => onModerateListing(l.id, "reinstate")}
                            disabled={actionLoading}
                            className="text-xs py-1 px-2.5 text-sx-green-text"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                            Reinstate
                          </Button>
                        ) : (
                          <span className="text-[10px] text-sx-muted">No action</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-sx-muted">
                    No listings match your search criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

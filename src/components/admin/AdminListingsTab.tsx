"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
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
  Trash2,
  X,
  XCircle,
} from "lucide-react";

export type ListingStatusFilter = "pending_review" | "all" | "published" | "other" | "deleted";

interface AdminListingsTabProps {
  listings: any[];
  pendingListings: any[];
  pendingReviewCount: number;
  filteredListings: any[];
  listingSearch: string;
  onChangeSearch: (q: string) => void;
  listingStatusFilter: ListingStatusFilter;
  onChangeStatusFilter: (filter: ListingStatusFilter) => void;
  listingWhatsAppDraft: { title: string; message: string; url: string | null } | null;
  copiedListingMessage: boolean;
  onCopyListingWhatsAppMessage: () => void;
  actionLoading: boolean;
  onReviewDecision: (listing: any, decision: "approve" | "reject") => void;
  onOpenRejectModal: (listing: any) => void;
  onOpenTakedownModal: (listing: any) => void;
  onModerateListing: (
    listingId: string,
    action: "take_down" | "reinstate" | "delete",
    reason?: string
  ) => void;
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
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);

  const deletedCount = listings.filter((l) => Boolean(l.deleted_at)).length;
  const activeCount = listings.filter((l) => !l.deleted_at).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sx-border pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-sx-info-text text-xs font-bold uppercase tracking-wider mb-1">
            <Layers className="w-3.5 h-3.5" />
            <span>Squad Inventory Moderation</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-sx-ink font-display flex items-center gap-2.5">
            <span>Squad Listings</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-sx-info-tint text-sx-info-text border border-sx-info-border font-mono font-bold">
              {filteredListings.length} shown
            </span>
          </h2>
          <p className="text-xs text-sx-muted mt-0.5">
            Review submissions, inspect screenshots, takedown policy violations, or archive deleted inventory.
          </p>
        </div>
        <div className="relative min-w-[260px]">
          <Search className="w-4 h-4 text-sx-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={listingSearch}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder="Search listing or seller..."
            className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-sx-card border border-sx-border text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
          />
        </div>
      </div>

      {/* Pending Review Queue Banner */}
      <section
        aria-labelledby="pending-publish-heading"
        className="overflow-hidden rounded-2xl border border-sx-amber-border bg-sx-amber-tint/40"
      >
        <div className="flex flex-col gap-3 border-b border-sx-amber-border p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sx-amber-border bg-sx-amber-tint text-sx-amber-text">
              <Clock className="h-4 w-4" />
            </span>
            <div>
              <h3 id="pending-publish-heading" className="text-sm font-bold text-sx-ink">
                Accounts awaiting review &amp; publish
              </h3>
              <p className="mt-0.5 text-xs text-sx-muted">
                Seller-submitted squads waiting for moderation before going live on Browse.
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
          <div className="grid gap-px bg-sx-border sm:grid-cols-2 lg:grid-cols-3">
            {pendingListings.slice(0, 3).map((listing) => (
              <div key={listing.id} className="min-w-0 bg-sx-card p-4">
                <p className="truncate text-xs font-bold text-sx-ink">
                  {listing.title || "Squad account"}
                </p>
                <p className="mt-1 truncate text-[11px] text-sx-muted">
                  @{listing.seller?.username || "Seller"} · {listing.platform || "Platform"}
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

      {/* Filter Pills */}
      <div role="group" aria-label="Filter listings by review status" className="flex flex-wrap gap-2">
        {(
          [
            { id: "pending_review", label: `Needs Review (${pendingReviewCount})` },
            { id: "all", label: `All Active (${activeCount})` },
            { id: "published", label: "Published" },
            { id: "other", label: "Archived / Escrow / Sold" },
            { id: "deleted", label: `Soft-Deleted (${deletedCount})` },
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
                : "border-sx-border bg-sx-card text-sx-muted hover:text-sx-ink"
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
            <p className="text-sm font-bold text-sx-ink">Rejection reason ready for WhatsApp</p>
            <p className="mt-1 text-xs text-sx-ink-soft">
              The seller was notified in-app and by email where available. WhatsApp opens a prefilled draft; review and send there.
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
                No seller WhatsApp number on file; copy the message and contact manually.
              </span>
            )}
          </div>
          <details className="text-xs text-sx-muted">
            <summary className="cursor-pointer font-semibold">Preview message</summary>
            <p className="mt-2 whitespace-pre-wrap rounded-lg bg-sx-card p-3 text-sx-ink-soft">
              {listingWhatsAppDraft.message}
            </p>
          </details>
        </div>
      )}

      {/* Listings Table */}
      <div
        id="listing-moderation-table"
        className="scroll-mt-24 bg-sx-card border border-sx-border rounded-2xl overflow-hidden"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-sx-subtle border-b border-sx-border text-sx-muted text-[11px] uppercase tracking-wider">
              <tr>
                <th className="p-3.5">Squad &amp; Preview</th>
                <th className="p-3.5">Seller</th>
                <th className="p-3.5">Price</th>
                <th className="p-3.5">Platform &amp; OVR</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Moderation Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sx-border">
              {filteredListings.length > 0 ? (
                filteredListings.map((l) => {
                  const listingImages = Array.isArray(l.images) ? (l.images as any[]) : [];
                  const primaryImage = listingImages.find((img) => img?.is_primary);
                  const firstOrderedImage = listingImages.slice().sort((a, b) => (a?.display_order ?? 0) - (b?.display_order ?? 0))[0];
                  const thumb = primaryImage?.image_url || firstOrderedImage?.image_url || null;
                  const canDelete = !l.deleted_at && !["in_escrow", "sold"].includes(l.status);

                  return (
                    <tr key={l.id} className="hover:bg-sx-subtle/50 transition-colors">
                      <td className="p-3.5">
                        <div className="flex items-center gap-3 min-w-0">
                          {thumb ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={thumb}
                              alt={l.title}
                              className="w-14 h-10 rounded-lg object-cover border border-sx-border shrink-0"
                            />
                          ) : (
                            <div className="w-14 h-10 rounded-lg bg-sx-subtle border border-sx-border flex items-center justify-center text-[10px] text-sx-muted shrink-0">
                              Squad
                            </div>
                          )}
                          <div className="min-w-0">
                            <Link
                              href={`/listings/${l.id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-bold text-sx-ink hover:text-sx-green-text transition-colors block max-w-xs truncate"
                            >
                              {l.title}
                            </Link>
                            <span className="text-[10px] text-sx-muted font-mono">
                              ID: {l.id.slice(0, 8)}
                              {l.deleted_at ? " · soft-deleted" : ""}
                            </span>
                          </div>
                        </div>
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
                      <td className="p-3.5 font-bold font-mono text-sx-green-text">
                        {formatCurrency(l.price, l.currency || "KES")}
                      </td>
                      <td className="p-3.5 text-sx-muted">
                        <span>{l.platform}</span> / <span>OVR {l.overall_team_strength}</span>
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                            l.deleted_at
                              ? "bg-sx-stone text-sx-muted border-sx-border"
                              : l.status === "pending_review"
                              ? "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border"
                              : l.status === "published" || l.status === "active"
                              ? "bg-sx-green-tint text-sx-green-text border-sx-green-border"
                              : l.status === "in_escrow"
                              ? "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border"
                              : l.status === "sold"
                              ? "bg-sx-info-tint text-sx-info-text border-sx-info-border"
                              : "bg-sx-red-tint text-sx-red-text border-sx-red-border"
                          }`}
                        >
                          {l.deleted_at ? "deleted" : l.status}
                        </span>
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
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
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sx-green-tint border border-sx-green-border text-sx-green-text text-[11px] font-bold"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>WhatsApp</span>
                            </a>
                          )}

                          {!l.deleted_at && l.status === "pending_review" ? (
                            <>
                              <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                onClick={() => onReviewDecision(l, "approve")}
                                disabled={actionLoading}
                                className="text-[11px] py-1 px-2.5"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Approve
                              </Button>
                              <Button
                                type="button"
                                variant="danger"
                                size="sm"
                                onClick={() => onOpenRejectModal(l)}
                                disabled={actionLoading}
                                className="text-[11px] py-1 px-2.5"
                              >
                                <XCircle className="w-3.5 h-3.5 mr-1" /> Reject
                              </Button>
                            </>
                          ) : !l.deleted_at && (l.status === "published" || l.status === "active") ? (
                            <Button
                              type="button"
                              variant="danger"
                              size="sm"
                              onClick={() => onOpenTakedownModal(l)}
                              className="text-xs py-1 px-2.5"
                            >
                              <Ban className="w-3.5 h-3.5 mr-1" />
                              Bring Down
                            </Button>
                          ) : !l.deleted_at && ["archived", "suspended"].includes(l.status) ? (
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
                          ) : null}

                          {canDelete && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setDeleteTarget(l)}
                              disabled={actionLoading}
                              className="text-xs py-1 px-2 text-sx-red-text"
                              title="Soft-delete listing"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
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

      {/* Soft-Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-sx-border bg-sx-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-sx-ink">Soft-Delete Listing</h3>
              <button type="button" onClick={() => setDeleteTarget(null)} className="text-sx-muted hover:text-sx-ink">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-sx-ink-soft">
              Archive and soft-delete <strong>&quot;{deleteTarget.title}&quot;</strong>? This removes it from active listings and marks <code className="font-mono">deleted_at</code>.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                isLoading={actionLoading}
                onClick={() => {
                  onModerateListing(deleteTarget.id, "delete");
                  setDeleteTarget(null);
                }}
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

"use client";

import React from "react";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";
import { formatDisplayPhone, formatWhatsAppPhone } from "@/lib/utils/phone";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  MessageCircle,
  Scale,
  ShieldCheck,
  UserMinus,
  Users,
} from "lucide-react";

interface AdminDisputesTabProps {
  disputes: any[];
  filteredDisputes: any[];
  openDisputesCount: number;
  disputeFilter: "all" | "open" | "resolved";
  onChangeFilter: (filter: "all" | "open" | "resolved") => void;
  resolvingDisputeId: string | null;
  resolutionNotes: string;
  onChangeResolutionNotes: (disputeId: string, notes: string) => void;
  copiedPhone: string | null;
  onCopyPhone: (phone: string) => void;
  onZoomImage: (url: string) => void;
  actionLoading: boolean;
  onResolveDispute: (
    disputeId: string,
    orderId: string,
    ruling: "release_to_seller" | "refund_buyer" | "dismiss",
    notes: string
  ) => void;
}

export function AdminDisputesTab({
  disputes,
  filteredDisputes,
  openDisputesCount,
  disputeFilter,
  onChangeFilter,
  resolvingDisputeId,
  resolutionNotes,
  onChangeResolutionNotes,
  copiedPhone,
  onCopyPhone,
  onZoomImage,
  actionLoading,
  onResolveDispute,
}: AdminDisputesTabProps) {
  return (
    <div className="space-y-6">
      <div className="p-5 rounded-2xl bg-pitch-surface border border-sx-red-border flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sx-red-tint border border-sx-red-border text-sx-red-text text-[11px] font-bold mb-1">
            <Scale className="w-3.5 h-3.5" />
            <span>Safeguarded Escrow Arbitration Court</span>
          </div>
          <h2 className="text-xl font-bold text-sx-ink font-display">
            Dispute Evidence Locker &amp; Binding Rulings
          </h2>
          <p className="text-xs text-sx-muted mt-0.5 max-w-2xl">
            Inspect Konami credentials verification claims, 2FA screenshot proofs, and chat evidence. Issue binding arbitration: release escrow to seller or refund buyer balance.
          </p>
        </div>

        <div className="flex items-center gap-2 bg-pitch-card p-1 rounded-xl border border-pitch-border shrink-0">
          <button
            type="button"
            onClick={() => onChangeFilter("open")}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
              disputeFilter === "open"
                ? "bg-sx-red text-white shadow"
                : "text-sx-muted hover:text-sx-ink"
            }`}
          >
            Needs Action ({openDisputesCount})
          </button>
          <button
            type="button"
            onClick={() => onChangeFilter("all")}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
              disputeFilter === "all"
                ? "bg-sx-contrast text-sx-contrast-fg shadow"
                : "text-sx-muted hover:text-sx-ink"
            }`}
          >
            All ({disputes.length})
          </button>
          <button
            type="button"
            onClick={() => onChangeFilter("resolved")}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
              disputeFilter === "resolved"
                ? "bg-sx-green text-white shadow"
                : "text-sx-muted hover:text-sx-ink"
            }`}
          >
            Resolved ({disputes.filter((d) => d.status !== "open").length})
          </button>
        </div>
      </div>

      {filteredDisputes.length === 0 ? (
        <div className="bg-pitch-surface border border-pitch-border rounded-2xl p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-sx-ink">No Disputes In This View</h3>
          <p className="text-xs text-sx-muted max-w-sm mx-auto">
            {disputeFilter === "open"
              ? "All escrow orders are trading peacefully without active disputes."
              : "No dispute records match the selected filter."}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {filteredDisputes.map((disp: any) => {
            const order = disp.order;
            const buyer = order?.buyer;
            const seller = order?.seller;
            const listing = order?.listing;
            const isOpen = disp.status === "open";
            const evidenceList: any[] = Array.isArray(disp.evidenceList) ? disp.evidenceList : [];

            return (
              <div
                key={disp.id}
                className={`p-6 rounded-3xl bg-pitch-surface border transition shadow-xl space-y-5 ${
                  isOpen ? "border-sx-red-border ring-1 ring-rose-500/20" : "border-pitch-border"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-pitch-border/60 pb-4">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold text-sx-ink-soft">
                        Case #{disp.id.slice(0, 8).toUpperCase()}
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-sx-stone text-sx-muted font-mono">
                        Order {order?.order_number || disp.order_id.slice(0, 8)}
                      </span>
                      <span className="text-xs text-sx-muted">
                        {new Date(disp.created_at).toLocaleString("en-KE", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    {listing && (
                      <p className="text-xs font-semibold text-sx-ink mt-1">
                        Listing: {listing.title} ({listing.platform})
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <span className="text-[10px] text-sx-muted uppercase font-semibold block">
                        In Escrow
                      </span>
                      <span className="text-sm font-black text-sx-amber-text font-mono">
                        {formatCurrency(order?.total_amount || 0)}
                      </span>
                    </div>
                    <span
                      className={`text-xs px-3 py-1 rounded-full font-bold uppercase tracking-wider border ${
                        isOpen
                          ? "bg-sx-red-tint text-sx-red-text border-sx-red-border animate-pulse"
                          : disp.status === "resolved_seller_release"
                          ? "bg-sx-green-tint text-sx-green-text border-sx-green-border"
                          : disp.status === "resolved_buyer_refund"
                          ? "bg-sx-info-tint text-sx-info-text border-sx-info-border"
                          : "bg-sx-stone text-sx-ink-soft border-sx-border-strong"
                      }`}
                    >
                      {disp.status.replace(/_/g, " ")}
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-rose-500/5 border border-sx-red-border space-y-1.5">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-sx-red-text shrink-0" />
                    <span className="text-xs font-bold text-sx-red-text">
                      Dispute Claim: {disp.reason || "Account Credentials / Access Discrepancy"}
                    </span>
                  </div>
                  <p className="text-xs text-sx-ink-soft leading-relaxed pl-6">
                    {disp.description || "No dispute description text provided."}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl bg-pitch-card border border-pitch-border space-y-2">
                    <span className="text-[10px] uppercase font-bold text-sx-info-text tracking-wider flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      <span>Buyer Counterparty</span>
                    </span>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-bold text-sx-ink">
                          {buyer?.username || "Buyer"}
                        </p>
                        <p className="text-[11px] font-mono text-sx-muted">
                          {formatDisplayPhone(buyer?.phone_number || "")}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {buyer?.phone_number && (
                          <>
                            <button
                              type="button"
                              onClick={() => onCopyPhone(buyer.phone_number)}
                              className="p-1.5 rounded-lg bg-sx-stone hover:bg-sx-elevated text-sx-ink-soft text-[11px]"
                              title="Copy phone"
                            >
                              {copiedPhone === buyer.phone_number ? (
                                <Check className="w-3.5 h-3.5 text-sx-green-text" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <a
                              href={`https://wa.me/${formatWhatsAppPhone(buyer.phone_number)}?text=${encodeURIComponent(
                                `Hello ${buyer.username || ""}, this is the eFootballMarket Support & Escrow Desk regarding Escrow Dispute #${disp.id.slice(0, 8)} on Order ${order?.order_number || ""}.`
                              )}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-sx-green-text border border-sx-green-border text-[11px] flex items-center gap-1"
                              title="Chat on WhatsApp"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span className="text-[10px] font-bold">WhatsApp</span>
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-pitch-card border border-pitch-border space-y-2">
                    <span className="text-[10px] uppercase font-bold text-sx-green-text tracking-wider flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      <span>Seller Counterparty</span>
                    </span>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-bold text-sx-ink">
                          {seller?.username || "Seller"}
                        </p>
                        <p className="text-[11px] font-mono text-sx-muted">
                          {formatDisplayPhone(seller?.phone_number || "")}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {seller?.phone_number && (
                          <>
                            <button
                              type="button"
                              onClick={() => onCopyPhone(seller.phone_number)}
                              className="p-1.5 rounded-lg bg-sx-stone hover:bg-sx-elevated text-sx-ink-soft hover:text-sx-ink text-[11px]"
                              title="Copy phone"
                            >
                              {copiedPhone === seller.phone_number ? (
                                <Check className="w-3.5 h-3.5 text-sx-green-text" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <a
                              href={`https://wa.me/${formatWhatsAppPhone(seller.phone_number)}?text=${encodeURIComponent(
                                `Hello ${seller.username || ""}, this is the eFootballMarket Support & Escrow Desk regarding Escrow Dispute #${disp.id.slice(0, 8)} on Order ${order?.order_number || ""}.`
                              )}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-sx-green-text border border-sx-green-border text-[11px] flex items-center gap-1"
                              title="Chat on WhatsApp"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span className="text-[10px] font-bold">WhatsApp</span>
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-sx-ink-soft flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-sx-info-text" />
                      <span>Submitted Proof Evidence ({evidenceList.length})</span>
                    </span>
                    <span className="text-[11px] text-sx-muted">
                      Click image to inspect in full-screen lightbox
                    </span>
                  </div>

                  {evidenceList.length === 0 ? (
                    <div className="p-3 rounded-xl bg-pitch-card border border-pitch-border text-center text-xs text-sx-muted">
                      No screenshot evidence uploaded to the locker yet.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                      {evidenceList.map((ev: any, idx: number) => (
                        <div
                          key={idx}
                          onClick={() => onZoomImage(ev.url)}
                          className="group relative rounded-xl overflow-hidden bg-sx-subtle border border-pitch-border hover:border-brand-400 transition cursor-pointer aspect-video"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={ev.url}
                            alt={ev.note || "Dispute evidence"}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent opacity-90 p-2 flex flex-col justify-end">
                            <span
                              className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded w-fit mb-0.5 ${
                                ev.role === "buyer"
                                  ? "bg-blue-600/90 text-white"
                                  : "bg-emerald-600/90 text-white"
                              }`}
                            >
                              {ev.role || "Proof"}
                            </span>
                            {ev.note && (
                              <p className="text-[10px] text-sx-ink-soft truncate font-sans">
                                {ev.note}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {isOpen ? (
                  <div className="p-4 rounded-2xl bg-pitch-card border border-sx-amber-border space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-sx-amber-text flex items-center gap-1.5">
                        <Scale className="w-4 h-4 text-sx-amber-text" />
                        <span>Escrow Arbitration Ruling</span>
                      </span>
                      <span className="text-[10px] text-sx-muted font-mono">
                        Final &amp; Binding
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold text-sx-ink-soft">
                        Arbitration Rationale &amp; Notes
                      </label>
                      <textarea
                        value={resolvingDisputeId === disp.id ? resolutionNotes : ""}
                        onChange={(e) => onChangeResolutionNotes(disp.id, e.target.value)}
                        placeholder="Explain the verified evidence and decision (e.g. 'Seller provided authentic Konami credentials. Buyer successfully received access token. Escrow released to seller.')"
                        rows={2}
                        className="w-full rounded-xl bg-pitch-surface border border-pitch-border p-2.5 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-amber-400"
                      />
                      <p className="text-[11px] text-sx-amber-text">
                        Approving a buyer refund records the decision only. It does not send M-Pesa funds; arrange any approved transfer manually and confirm its status with the buyer.
                      </p>
                    </div>

                    <div className="flex items-center justify-end gap-2 flex-wrap pt-1">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={actionLoading}
                        onClick={() =>
                          onResolveDispute(
                            disp.id,
                            disp.order_id,
                            "dismiss",
                            resolvingDisputeId === disp.id && resolutionNotes.trim()
                              ? resolutionNotes
                              : "Dispute dismissed following amicable agreement."
                          )
                        }
                        className="text-xs"
                      >
                        Dismiss Dispute
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={actionLoading}
                        onClick={() =>
                          onResolveDispute(
                            disp.id,
                            disp.order_id,
                            "refund_buyer",
                            resolvingDisputeId === disp.id ? resolutionNotes : ""
                          )
                        }
                        className="text-xs font-bold"
                      >
                        <UserMinus className="w-3.5 h-3.5 mr-1" />
                        Approve Buyer Refund
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={actionLoading}
                        onClick={() =>
                          onResolveDispute(
                            disp.id,
                            disp.order_id,
                            "release_to_seller",
                            resolvingDisputeId === disp.id ? resolutionNotes : ""
                          )
                        }
                        className="text-xs font-bold bg-sx-green hover:bg-sx-green-hover text-white"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                        Release {formatCurrency(order?.total_amount || 0)} to Seller
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-pitch-card border border-pitch-border text-xs space-y-1">
                    <span className="text-[10px] uppercase font-bold text-sx-muted tracking-wider block">
                      Official Arbitration Ruling Notes
                    </span>
                    <p className="text-sx-ink-soft">
                      {disp.resolution_notes && !disp.resolution_notes.startsWith("[")
                        ? disp.resolution_notes
                        : "Case concluded and archived."}
                    </p>
                    {disp.resolved_at && (
                      <span className="text-[10px] text-sx-muted font-mono block">
                        Resolved on {new Date(disp.resolved_at).toLocaleString()}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";
import { formatDisplayPhone, formatWhatsAppPhone } from "@/lib/utils/phone";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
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
  const [validationErrorById, setValidationErrorById] = useState<Record<string, string>>({});

  const submitRuling = (
    disputeId: string,
    orderId: string,
    ruling: "release_to_seller" | "refund_buyer" | "dismiss",
    rawNotes: string
  ) => {
    const cleanNotes =
      ruling === "dismiss" && !rawNotes.trim()
        ? "Dispute dismissed following amicable agreement."
        : rawNotes.trim();

    if (cleanNotes.length < 3) {
      setValidationErrorById((prev) => ({
        ...prev,
        [disputeId]: "Enter at least 3 characters of arbitration rationale before ruling.",
      }));
      return;
    }

    setValidationErrorById((prev) => ({ ...prev, [disputeId]: "" }));
    onResolveDispute(disputeId, orderId, ruling, cleanNotes);
  };

  return (
    <div className="space-y-6">
      <div className="p-5 rounded-2xl bg-sx-card border border-sx-red-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sx-red-tint border border-sx-red-border text-sx-red-text text-[11px] font-bold mb-1">
            <Scale className="w-3.5 h-3.5" />
            <span>Escrow Arbitration Court</span>
          </div>
          <h2 className="text-xl font-bold text-sx-ink font-display">
            Dispute Evidence Locker &amp; Binding Rulings
          </h2>
          <p className="text-xs text-sx-muted mt-0.5 max-w-2xl">
            Inspect Konami credentials, 2FA proofs, and uploaded screenshots. Only a purchase with a verified held reserve can take an automated escrow ruling. Seller-release and dismissal rulings are super-admin only.
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-sx-subtle p-1 rounded-xl border border-sx-border shrink-0">
          <button
            type="button"
            onClick={() => onChangeFilter("open")}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
              disputeFilter === "open"
                ? "bg-sx-red text-white"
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
                ? "bg-sx-contrast text-sx-contrast-fg"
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
                ? "bg-sx-green text-white"
                : "text-sx-muted hover:text-sx-ink"
            }`}
          >
            Resolved (
            {disputes.filter((d) => !["open", "under_review"].includes(d.status)).length})
          </button>
        </div>
      </div>

      {filteredDisputes.length === 0 ? (
        <div className="bg-sx-card border border-sx-border rounded-2xl p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-sx-ink">No Disputes In This View</h3>
          <p className="text-xs text-sx-muted max-w-sm mx-auto">
            {disputeFilter === "open"
              ? "All escrow orders are trading cleanly without open or under-review disputes."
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
            const escrow = disp.escrow;
            const isOpen = disp.status === "open" || disp.status === "under_review";
            const net = Number(escrow?.net_amount);
            const held = Number(escrow?.held_amount);
            const initial = Number(escrow?.initial_release_amount);
            const canRecordRefund = order?.order_type === "purchase" && order?.status === "disputed" &&
              escrow?.escrow_state === "disputed" && !escrow.completed_at &&
              Number.isFinite(net) && net > 0 &&
              (Number.isFinite(held) && held > 0 && held <= net ||
                Number.isFinite(initial) && initial === 0 && !escrow.released_at);
            const evidenceList: any[] = Array.isArray(disp.evidenceList) ? disp.evidenceList : [];
            const currentNotes = resolvingDisputeId === disp.id ? resolutionNotes : "";
            const validationErr = validationErrorById[disp.id];

            return (
              <div
                key={disp.id}
                className={`p-5 sm:p-6 rounded-2xl bg-sx-card border transition space-y-5 ${
                  isOpen ? "border-sx-red-border" : "border-sx-border"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-sx-border pb-4">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold text-sx-ink">
                        Case #{disp.id.slice(0, 8).toUpperCase()}
                      </span>
                      <Link
                        href={`/orders/${disp.order_id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-sx-subtle border border-sx-border text-sx-green-text font-mono hover:underline"
                      >
                        <span>Order {order?.order_number || disp.order_id.slice(0, 8)}</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                      {escrow?.escrow_state && (
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full border font-mono font-bold ${
                            escrow.escrow_state === "refund_pending"
                              ? "bg-sx-red-tint border-sx-red-border text-sx-red-text"
                              : "bg-sx-subtle border-sx-border text-sx-muted"
                          }`}
                        >
                          Escrow: {escrow.escrow_state}
                        </span>
                      )}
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
                          ? "bg-sx-red-tint text-sx-red-text border-sx-red-border"
                          : disp.status === "resolved_seller_release"
                          ? "bg-sx-green-tint text-sx-green-text border-sx-green-border"
                          : disp.status === "resolved_buyer_refund"
                          ? "bg-sx-info-tint text-sx-info-text border-sx-info-border"
                          : "bg-sx-stone text-sx-ink-soft border-sx-border"
                      }`}
                    >
                      {disp.status.replace(/_/g, " ")}
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-sx-red-tint/40 border border-sx-red-border space-y-1.5">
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
                  <div className="p-4 rounded-xl bg-sx-subtle border border-sx-border space-y-2">
                    <span className="text-[10px] uppercase font-bold text-sx-info-text tracking-wider flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      <span>Buyer Counterparty</span>
                    </span>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-sx-ink">
                          @{buyer?.username || "Buyer"}
                        </p>
                        <p className="text-[11px] font-mono text-sx-muted">
                          {formatDisplayPhone(buyer?.phone_number || "")}
                        </p>
                      </div>
                      {buyer?.phone_number && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onCopyPhone(buyer.phone_number)}
                            className="p-1.5 rounded-lg bg-sx-card border border-sx-border text-sx-ink-soft text-[11px]"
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
                            className="p-1.5 rounded-lg bg-sx-green-tint text-sx-green-text border border-sx-green-border text-[11px] flex items-center gap-1"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span className="text-[10px] font-bold">WhatsApp</span>
                          </a>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-sx-subtle border border-sx-border space-y-2">
                    <span className="text-[10px] uppercase font-bold text-sx-green-text tracking-wider flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      <span>Seller Counterparty</span>
                    </span>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-sx-ink">
                          @{seller?.username || "Seller"}
                        </p>
                        <p className="text-[11px] font-mono text-sx-muted">
                          {formatDisplayPhone(seller?.phone_number || "")}
                        </p>
                      </div>
                      {seller?.phone_number && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onCopyPhone(seller.phone_number)}
                            className="p-1.5 rounded-lg bg-sx-card border border-sx-border text-sx-ink-soft text-[11px]"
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
                            className="p-1.5 rounded-lg bg-sx-green-tint text-sx-green-text border border-sx-green-border text-[11px] flex items-center gap-1"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span className="text-[10px] font-bold">WhatsApp</span>
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Evidence Gallery (normalized uploaderRole / title / description / uploadedAt) */}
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
                    <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border text-center text-xs text-sx-muted">
                      No screenshot evidence uploaded to the locker yet.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {evidenceList.map((ev: any, idx: number) => {
                        const roleLabel = String(ev.uploaderRole || ev.role || "Proof");
                        const isBuyerRole = roleLabel.toLowerCase() === "buyer";
                        const evTitle = ev.title || "Uploaded Proof";
                        const evDesc = ev.description || ev.note || "";

                        return (
                          <div
                            key={idx}
                            onClick={() => ev.url && onZoomImage(ev.url)}
                            className="group rounded-xl overflow-hidden bg-sx-subtle border border-sx-border hover:border-sx-green-border transition cursor-pointer flex flex-col"
                          >
                            <div className="relative aspect-video bg-sx-canvas overflow-hidden">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={ev.url}
                                alt={evTitle}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                              />
                              <span
                                className={`absolute top-2 left-2 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                  isBuyerRole
                                    ? "bg-sx-info-tint border-sx-info-border text-sx-info-text"
                                    : "bg-sx-green-tint border-sx-green-border text-sx-green-text"
                                }`}
                              >
                                {roleLabel}
                              </span>
                            </div>
                            <div className="p-2.5 space-y-0.5">
                              <p className="text-xs font-bold text-sx-ink truncate">{evTitle}</p>
                              {evDesc && (
                                <p className="text-[11px] text-sx-muted line-clamp-2">{evDesc}</p>
                              )}
                              {ev.uploadedAt && (
                                <p className="text-[10px] font-mono text-sx-muted">
                                  {new Date(ev.uploadedAt).toLocaleString("en-KE")}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {isOpen ? (
                  <div className="p-4 rounded-xl bg-sx-subtle border border-sx-amber-border space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-sx-amber-text flex items-center gap-1.5">
                        <Scale className="w-4 h-4" />
                        <span>Escrow Arbitration Ruling</span>
                      </span>
                      <span className="text-[10px] text-sx-muted font-mono">Final &amp; Binding</span>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold text-sx-ink-soft">
                        Arbitration Rationale &amp; Notes
                      </label>
                      <textarea
                        value={currentNotes}
                        onChange={(e) => {
                          setValidationErrorById((prev) => ({ ...prev, [disp.id]: "" }));
                          onChangeResolutionNotes(disp.id, e.target.value);
                        }}
                        placeholder="Explain the verified evidence and decision..."
                        rows={2}
                        className="w-full rounded-xl bg-sx-canvas border border-sx-border p-2.5 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
                      />
                      {validationErr && (
                        <p role="alert" className="text-[11px] font-semibold text-sx-red-text">
                          {validationErr}
                        </p>
                      )}
                      <p className="text-[11px] text-sx-amber-text">
                        {canRecordRefund
                          ? <>A refund ruling parks only the available held reserve in <code className="font-mono">refund_pending</code>. Verify and send the separate manual M-Pesa transfer before marking it completed in Orders &amp; Escrow.</>
                          : "No protected purchase reserve is confirmed here. Do not promise a refund from escrow; escalate to finance for a separately funded remedy."}
                        {" "}Dismissal and seller release are super-admin only: before the first release they credit 80% of net to the seller (20% stays held); after it no money moves.
                      </p>
                    </div>

                    <div className="flex items-center justify-end gap-2 flex-wrap pt-1">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={actionLoading || !canRecordRefund}
                        title="Dismissal credits the seller 80/20 before the first release. Super admin only."
                        className="text-xs"
                        onClick={() => submitRuling(disp.id, disp.order_id, "dismiss", currentNotes)}
                      >
                        Dismiss
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={actionLoading || !canRecordRefund}
                        onClick={() => submitRuling(disp.id, disp.order_id, "refund_buyer", currentNotes)}
                        className="text-xs font-bold"
                      >
                        <UserMinus className="w-3.5 h-3.5 mr-1" />
                        Approve Buyer Refund
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={actionLoading || !canRecordRefund}
                        title="Release credits the seller 80/20 before the first release. Super admin only."
                        className="text-xs font-bold"
                        onClick={() => submitRuling(disp.id, disp.order_id, "release_to_seller", currentNotes)}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                        Seller Release
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-sx-subtle border border-sx-border text-xs space-y-1">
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
                        Resolved on {new Date(disp.resolved_at).toLocaleString("en-KE")}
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

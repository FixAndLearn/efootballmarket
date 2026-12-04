"use client";

import { Button } from "@/components/ui/Button";
import { AlertTriangle, Camera, ShieldAlert, ShieldCheck, Upload, X } from "lucide-react";
import { useState } from "react";

export interface DisputeModalProps {
  orderId: string;
  isOpen: boolean;
  isCompleted?: boolean;
  onClose: () => void;
  onDisputeSubmitted: () => void;
}

export function DisputeModal({
  orderId,
  isOpen,
  isCompleted = false,
  onClose,
  onDisputeSubmitted,
}: DisputeModalProps) {
  const [reason, setReason] = useState(
    isCompleted ? "account_recovered_by_seller" : "credentials_invalid"
  );
  const [description, setDescription] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setError("Please choose a valid screenshot image.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setError("Image size exceeds 10MB limit.");
      return;
    }

    setError("");
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      let uploadedUrl: string | null = null;

      // Upload screenshot if provided
      if (selectedFile) {
        const formData = new FormData();
        formData.append("file", selectedFile);

        const uploadRes = await fetch("/api/upload", {
          method: "POST",
          body: formData,
        });

        const uploadData = await uploadRes.json();
        if (uploadRes.ok && uploadData.url) {
          uploadedUrl = uploadData.url;
        }
      }

      const res = await fetch("/api/escrow/dispute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          reason,
          description,
          evidenceUrls: uploadedUrl ? [uploadedUrl] : [],
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to submit dispute");

      onDisputeSubmitted();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isCompleted ? "Raise Post-Release Dispute" : "Open Escrow Dispute"}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md bg-sx-canvas border border-sx-border rounded-2xl shadow-2xl p-6 max-h-[92vh] overflow-y-auto"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Dispute Modal"
          className="absolute top-4 right-4 text-sx-muted hover:text-sx-ink transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 mb-5 border-b border-sx-border pb-4">
          <div className="w-10 h-10 rounded-xl bg-sx-red-tint border border-sx-red-border flex items-center justify-center text-sx-red-text shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-sx-ink">
              {isCompleted ? "Raise Post-Release Dispute" : "Open Escrow Dispute"}
            </h3>
            <p className="text-xs text-sx-muted">
              {isCompleted
                ? "Post-release review; no automatic seller-balance hold or reversal of transfers already sent"
                : "Seller-balance release is paused while the dispute is reviewed"}
            </p>
          </div>
        </div>

        {isCompleted && (
          <div className="p-3 mb-4 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-bold text-sx-amber-text">
              <ShieldCheck className="w-4 h-4 shrink-0 text-sx-amber-text" />
              <span>Post-Release Dispute Review</span>
            </div>
            <p className="text-[11px] text-sx-ink-soft leading-relaxed">
              If the seller attempted Konami ID recovery, linked an unmentioned Google Play Games ID, or caused coin deductions, submit evidence below. Moderators review post-release reports, but opening one does not automatically hold seller funds or reverse an M-Pesa transfer already sent. Any reimbursement is a separate manual decision.
            </p>
          </div>
        )}

        {error && (
          <div className="p-3 mb-4 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-sx-ink-soft mb-1.5">Primary Reason</label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full bg-sx-subtle border border-sx-border rounded-lg px-3 py-2 text-xs text-sx-ink focus:outline-none focus:border-sx-green"
            >
              <option value="account_recovered_by_seller">Account Password Changed or Recovered by Seller</option>
              <option value="google_linked_breach">Google Play Link Found / Anti-Googling Policy Breach</option>
              <option value="account_banned_or_deducted">Account Banned or Coins Deducted Due to Past Seller Actions</option>
              <option value="credentials_invalid">Credentials Stopped Working / Cannot Log In</option>
              <option value="wrong_account_details">Account Details Do Not Match Listing</option>
              <option value="missing_players_or_coins">Missing Listed Epic Players or Coins</option>
              <option value="seller_unresponsive">Seller Unresponsive Post-Release</option>
              <option value="other">Other Issue</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-sx-ink-soft mb-1.5">Detailed Explanation</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                isCompleted
                  ? "Detail how and when the account was compromised or what breach was discovered..."
                  : "Explain clearly what went wrong so platform moderators can review..."
              }
              className="w-full rounded-lg bg-sx-subtle border border-sx-border p-3 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-sx-ink-soft mb-1.5">
              Attach Proof Screenshot (Konami error / Google Play link / In-game status)
            </label>
            <input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="w-full text-xs text-sx-muted file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-sx-stone file:text-sx-ink-soft hover:file:bg-sx-elevated hover:file:text-sx-ink"
            />
            {previewUrl && (
              <div className="relative w-24 aspect-[4/3] rounded-lg overflow-hidden border border-sx-border mt-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previewUrl} alt="Preview" className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    setPreviewUrl(null);
                  }}
                  aria-label="Remove screenshot"
                  className="absolute top-1 right-1 p-0.5 rounded bg-black/80 text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          <Button type="submit" variant="danger" size="md" className="w-full" isLoading={loading}>
            {isCompleted ? "Submit Post-Release Dispute" : "Submit Dispute with Evidence"}
          </Button>
        </form>
      </div>
    </div>
  );
}

"use client";

import React, { useState } from "react";
import { Download, Loader2, Share2, Sparkles } from "lucide-react";

interface ShareStatusCardButtonProps {
  listingId: string;
  squadLabel?: string;
  variant?: "primary" | "compact";
  format?: "story" | "square";
}

export function ShareStatusCardButton({
  listingId,
  squadLabel = "eFootball Squad",
  variant = "compact",
  format = "story",
}: ShareStatusCardButtonProps) {
  const [busy, setBusy] = useState(false);

  const cardUrl = `/api/listings/${encodeURIComponent(listingId)}/card?format=${format}&download=1`;

  const handleShareOrDownload = async () => {
    setBusy(true);
    try {
      const canNativeFileShare =
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        typeof navigator.canShare === "function";

      if (canNativeFileShare) {
        try {
          const res = await fetch(cardUrl);
          if (res.ok) {
            const blob = await res.blob();
            const file = new File([blob], `efm-squad-${listingId.slice(0, 6)}.png`, {
              type: "image/png",
            });
            if (navigator.canShare({ files: [file] })) {
              await navigator.share({
                title: squadLabel,
                text: `${squadLabel} — Protected by Till 1572931 Escrow on eFootballMarket`,
                url: `${window.location.origin}/listings/${listingId}`,
                files: [file],
              });
              return;
            }
          }
        } catch {
          // User cancelled share sheet or native share unsupported -> fall back to download
        }
      }

      const link = document.createElement("a");
      link.href = cardUrl;
      link.download = `efm-squad-${listingId.slice(0, 6)}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      setBusy(false);
    }
  };

  if (variant === "primary") {
    return (
      <button
        type="button"
        onClick={handleShareOrDownload}
        disabled={busy}
        className="inline-flex min-h-11 items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sx-green hover:bg-sx-green-hover text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer disabled:opacity-60"
      >
        {busy ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Sparkles className="w-4 h-4" />
        )}
        <span>Download 9:16 WhatsApp Status Card</span>
        <Download className="w-3.5 h-3.5 opacity-85" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleShareOrDownload}
      disabled={busy}
      title="Download 9:16 StockX-style Status Card for WhatsApp & TikTok"
      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sx-canvas hover:bg-sx-stone border border-sx-border text-sx-ink text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
    >
      {busy ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin text-sx-green-text" />
      ) : (
        <Share2 className="w-3.5 h-3.5 text-sx-green-text" />
      )}
      <span>Status Card</span>
    </button>
  );
}

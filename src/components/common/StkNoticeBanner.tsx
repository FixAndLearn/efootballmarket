"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { MessageCircle, X } from "lucide-react";

const STORAGE_KEY = "efm_stk_notice_hidden_v1";
const WHATSAPP_LINK =
  "https://wa.me/254105472373?text=" + encodeURIComponent("Hi eFootballMarket — STK Push issue. I would like to pay directly to Till 1572931 for my order and need approval.");

/**
 * Temporary site notice while STK Push collections are degraded: ask buyers
 * to pay directly to Till 1572931 and message WhatsApp for order approval.
 * Dismissible; hidden on admin and API-ish surfaces. Remove once STK is healthy.
 */
export function StkNoticeBanner() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) !== "1") {
        setVisible(true);
      }
    } catch {
      setVisible(true);
    }
  }, []);

  if (!visible) return null;
  if (pathname && (pathname.startsWith("/admin") || pathname.startsWith("/api"))) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      /* storage disabled — close for this visit */
    }
    setVisible(false);
  };

  return (
    <div
      role="status"
      aria-label="Service notice: STK Push issues"
      className="w-full border-b border-sx-amber-border bg-sx-amber-tint"
    >
      <div className="max-w-7xl mx-auto px-3 py-2 flex items-start gap-2">
        <MessageCircle className="w-4 h-4 shrink-0 mt-0.5 text-sx-amber-text" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-[11px] sm:text-xs leading-snug text-sx-amber-text">
          <span className="font-bold">STK Push is experiencing issues.</span> You can still pay{" "}
          <span className="font-semibold">directly to Till 1572931</span>, then message us on{" "}
          <a
            href={WHATSAPP_LINK}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold underline underline-offset-2 whitespace-nowrap hover:text-sx-ink transition-colors"
          >
            WhatsApp (+254 105 472 373)
          </a>{" "}
          for order approval. Sorry for the inconvenience — we are working on it.
        </p>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss notice"
          className="shrink-0 p-1 rounded-md text-sx-amber-text hover:bg-sx-amber-border/50 hover:text-sx-ink transition-colors"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

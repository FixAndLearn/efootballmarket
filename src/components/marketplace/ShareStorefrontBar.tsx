"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";

interface ShareStorefrontBarProps {
  username: string;
  activeCount: number;
  storefrontPath: string;
}

export function ShareStorefrontBar({
  username,
  activeCount,
  storefrontPath,
}: ShareStorefrontBarProps) {
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("https://www.efootballmarket.co.ke");

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  const storeUrl = `${origin}${storefrontPath}`;

  const handleCopy = () => {
    navigator.clipboard.writeText(storeUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const waMessage = `Check out @${username}'s seller-listed eFootball squads (${activeCount} active). Seller listings are not pre-audited; eligible buyer protection applies only to orders paid through eFootballMarket checkout:\n${storeUrl}`;
  const waHref = `https://api.whatsapp.com/send?text=${encodeURIComponent(waMessage)}`;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-sx-stone hover:bg-sx-elevated border border-sx-border text-xs font-bold text-sx-ink transition-colors"
      >
        {copied ? (
          <>
            <Check className="w-3.5 h-3.5 text-sx-green-text" />
            <span>Link Copied</span>
          </>
        ) : (
          <>
            <Copy className="w-3.5 h-3.5 text-sx-muted" />
            <span>Copy Storefront Link</span>
          </>
        )}
      </button>

      <a
        href={waHref}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#25D366] hover:bg-[#20bd5a] text-slate-950 text-xs font-extrabold transition-colors"
      >
        <Share2 className="w-3.5 h-3.5" />
        <span>Share on WhatsApp</span>
      </a>
    </div>
  );
}

"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { CookieConsentState, updateGoogleConsent, trackEvent } from "@/lib/analytics";

export function CookieConsentBanner() {
  const pathname = usePathname();
  const [isVisible, setIsVisible] = useState(false);
  const [canDismiss, setCanDismiss] = useState(false);

  const isAuthPage =
    pathname === "/login" ||
    pathname === "/register" ||
    pathname?.startsWith("/forgot-password") ||
    pathname?.startsWith("/reset-password");

  useEffect(() => {
    const handleOpen = () => {
      try {
        setCanDismiss(Boolean(localStorage.getItem("efootball_cookie_consent")));
      } catch {
        setCanDismiss(false);
      }
      setIsVisible(true);
    };
    window.addEventListener("efm:open-cookie-banner", handleOpen);
    return () => window.removeEventListener("efm:open-cookie-banner", handleOpen);
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("efootball_cookie_consent");
      if (saved) {
        const parsed: CookieConsentState = JSON.parse(saved);
        updateGoogleConsent(parsed);
        setCanDismiss(true);
      } else {
        const timer = setTimeout(() => setIsVisible(true), 1200);
        return () => clearTimeout(timer);
      }
    } catch {
      // storage disabled
    }
  }, []);

  useEffect(() => {
    if (!isVisible || !canDismiss) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsVisible(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isVisible, canDismiss]);

  const saveConsent = (newConsent: CookieConsentState) => {
    updateGoogleConsent(newConsent);
    try {
      localStorage.setItem("efootball_cookie_consent", JSON.stringify(newConsent));
    } catch {
      // storage disabled
    }
    // Let other fixed-position widgets re-measure even when storage is blocked.
    window.dispatchEvent(new CustomEvent("efm:cookie-consent-settled"));
    setCanDismiss(true);
    setIsVisible(false);
    trackEvent({
      action: "cookie_consent_saved",
      category: "privacy",
      label: `analytics:${newConsent.analytics}|ads:${newConsent.advertising}`,
    });
  };

  const handleAcceptAll = () => {
    saveConsent({
      necessary: true,
      analytics: true,
      advertising: true,
      timestamp: new Date().toISOString(),
    });
  };

  const handleEssentialOnly = () => {
    saveConsent({
      necessary: true,
      analytics: false,
      advertising: false,
      timestamp: new Date().toISOString(),
    });
  };

  if (!isVisible || isAuthPage) return null;

  return (
    <aside
      role="region"
      aria-label="Cookie preferences"
      className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-5 left-3 right-3 sm:left-5 sm:right-auto sm:max-w-md z-50 select-none"
    >
      <div className="p-4 rounded-lg bg-sx-canvas border border-sx-border-strong shadow-xl text-sx-ink space-y-3">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs text-sx-ink-soft leading-relaxed">
            We use cookies for login sessions, analytics, and Google AdSense. Choose below or read our{" "}
            <Link
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sx-green-text underline font-semibold"
            >
              Privacy &amp; Cookie Policy ↗
            </Link>
            .
          </p>
          {canDismiss && (
            <button
              type="button"
              onClick={() => setIsVisible(false)}
              aria-label="Close cookie preferences"
              className="p-1 -m-1 rounded-md text-sx-muted hover:text-sx-ink hover:bg-sx-stone transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleAcceptAll}
            className="px-4 py-1.5 rounded-full bg-sx-green hover:bg-sx-green-hover text-white font-semibold text-xs transition-colors cursor-pointer"
          >
            Accept All
          </button>
          <button
            type="button"
            onClick={handleEssentialOnly}
            className="px-4 py-1.5 rounded-full bg-sx-stone hover:bg-sx-elevated border border-sx-border-strong text-sx-ink font-semibold text-xs transition-colors cursor-pointer"
          >
            Essential Only
          </button>
        </div>
      </div>
    </aside>
  );
}

"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { hasAdvertisingConsent } from "@/lib/analytics";
import { normalizeAppPathname } from "@/lib/layout/footerVisibility";

interface AdSenseScriptProps {
  clientId: string;
}

const CONTENT_ELIGIBLE_PREFIXES = [
  "/news",
  "/about",
  "/policies",
  "/escrow-guarantee",
  "/fraud-prevention",
  "/dispute-policy",
  "/seller/guidelines",
];

export function AdSenseScript({ clientId }: AdSenseScriptProps) {
  const pathname = normalizeAppPathname(usePathname()) || "/";
  const [adsConsent, setAdsConsent] = useState(false);

  useEffect(() => {
    const refreshConsent = () => setAdsConsent(hasAdvertisingConsent());
    refreshConsent();
    window.addEventListener("efm:cookie-consent-settled", refreshConsent);
    return () => window.removeEventListener("efm:cookie-consent-settled", refreshConsent);
  }, []);

  const isEligibleContentPage =
    pathname === "/" ||
    CONTENT_ELIGIBLE_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    );

  if (!clientId || !adsConsent || !isEligibleContentPage) return null;

  return (
    <Script
      id="google-adsense"
      strategy="afterInteractive"
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${clientId}`}
      crossOrigin="anonymous"
    />
  );
}

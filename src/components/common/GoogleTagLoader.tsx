"use client";

import { useEffect } from "react";
import { hasAnalyticsConsent, hasAdvertisingConsent } from "@/lib/analytics";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    __efmGoogleTagsLoaded?: boolean;
  }
}

export function GoogleTagLoader({ gtmId, gaId }: { gtmId: string; gaId: string }) {
  useEffect(() => {
    const loadIfConsented = () => {
      const analyticsGranted = hasAnalyticsConsent();
      const adsGranted = hasAdvertisingConsent();
      if (window.__efmGoogleTagsLoaded) {
        window.gtag?.("consent", "update", {
          analytics_storage: analyticsGranted ? "granted" : "denied",
          ad_storage: adsGranted ? "granted" : "denied",
          ad_user_data: adsGranted ? "granted" : "denied",
          ad_personalization: adsGranted ? "granted" : "denied",
        });
        return;
      }
      if (!analyticsGranted) return;
      window.__efmGoogleTagsLoaded = true;
      window.dataLayer = window.dataLayer || [];
      window.gtag = window.gtag || ((...args: unknown[]) => window.dataLayer?.push(args));
      window.gtag("consent", "update", {
        analytics_storage: "granted",
        ad_storage: adsGranted ? "granted" : "denied",
        ad_user_data: adsGranted ? "granted" : "denied",
        ad_personalization: adsGranted ? "granted" : "denied",
      });
      window.gtag("js", new Date());

      if (gtmId) {
        window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
        const script = document.createElement("script");
        script.async = true;
        script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`;
        script.dataset.efmGoogleTag = "gtm";
        document.head.appendChild(script);
      }

      if (gaId) {
        const script = document.createElement("script");
        script.async = true;
        script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
        script.dataset.efmGoogleTag = "ga4";
        document.head.appendChild(script);
        window.gtag("config", gaId, { page_path: window.location.pathname });
      }
    };

    loadIfConsented();
    window.addEventListener("efm:cookie-consent-settled", loadIfConsented);
    return () => window.removeEventListener("efm:cookie-consent-settled", loadIfConsented);
  }, [gtmId, gaId]);

  return null;
}

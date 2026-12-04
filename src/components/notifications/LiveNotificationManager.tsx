"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BellRing, CheckCircle2, ChevronRight, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import {
  BrowserNotifPermission,
  getBrowserNotificationPermission,
  getWatchedOffers,
  getWatchedPings,
  isBrowserNotificationSupported,
  requestBrowserNotificationPermission,
  showNativeBrowserNotification,
  updateWatchedOfferStatus,
  updateWatchedPingStatus,
} from "@/lib/notifications/browserPush";
import { normalizeAppPathname } from "@/lib/layout/footerVisibility";
import {
  isNotificationId,
  NOTIFICATION_CHANGED_EVENT,
  NOTIFICATION_SNAPSHOT_EVENT,
  notificationActionPath,
} from "@/lib/notifications/center";
import type { Notification } from "@/types/database";

interface PopupToastItem {
  id: string;
  title: string;
  message: string;
  actionUrl: string;
}

const PROMPT_SNOOZE_KEY = "efm_notif_prompt_snooze_until";

export function LiveNotificationManager() {
  const router = useRouter();
  const pathname = normalizeAppPathname(usePathname()) || "/";
  const { user } = useAuth();

  const [permission, setPermission] = useState<BrowserNotifPermission>("default");
  const [showOptInPrompt, setShowOptInPrompt] = useState(false);
  const [cookieSettled, setCookieSettled] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [activeToast, setActiveToast] = useState<PopupToastItem | null>(null);
  const initializedBaselineRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const activeUserIdRef = useRef<string | null>(user?.id ?? null);
  const inFlightRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  activeUserIdRef.current = user?.id ?? null;

  // Seen IDs and any on-screen toast are session-local. IDs from another
  // account on this device must never suppress or show private alerts.
  useEffect(() => {
    seenIdsRef.current.clear();
    initializedBaselineRef.current = false;
    inFlightRef.current = false;
    setActiveToast(null);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, [user?.id]);

  useEffect(() => {
    const checkCookie = () => {
      try {
        setCookieSettled(Boolean(localStorage.getItem("efootball_cookie_consent")));
      } catch {
        setCookieSettled(true);
      }
    };
    const onSupportToggle = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail;
      setSupportOpen(Boolean(detail?.open));
    };
    checkCookie();
    window.addEventListener("efm:cookie-consent-settled", checkCookie);
    window.addEventListener("efm:support-widget-toggled", onSupportToggle);
    return () => {
      window.removeEventListener("efm:cookie-consent-settled", checkCookie);
      window.removeEventListener("efm:support-widget-toggled", onSupportToggle);
    };
  }, []);

  const triggerPopup = useCallback((item: PopupToastItem) => {
    const safeItem: PopupToastItem = {
      ...item,
      actionUrl: notificationActionPath(item.actionUrl) || "/notifications",
    };
    setActiveToast(safeItem);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setActiveToast(null), 9000);

    // Native OS banners can appear on a lock screen. The native-alert helper
    // accepts only a URL and tag; private on-page details never reach the OS.
    void showNativeBrowserNotification({
      url: isNotificationId(safeItem.id)
        ? `/notifications?id=${encodeURIComponent(safeItem.id)}`
        : safeItem.actionUrl,
      tag: `efm-notif-${safeItem.id}`,
    }).catch(() => {});
  }, []);

  // Register the notification worker only after permission is requested.
  useEffect(() => {
    if (!isBrowserNotificationSupported()) {
      setPermission("unsupported");
      return;
    }

    const syncPerm = () => {
      const p = getBrowserNotificationPermission();
      setPermission(p);
      if (p === "granted") {
        setShowOptInPrompt(false);
      }
    };

    syncPerm();
    window.addEventListener("efm-notif-permission-changed", syncPerm);
    return () =>
      window.removeEventListener("efm-notif-permission-changed", syncPerm);
  }, [router]);

  // Decide when to show the polite opt-in banner (seller/buyer hubs, orders, create-listing, or watched bargain)
  useEffect(() => {
    if (!isBrowserNotificationSupported()) return;
    if (getBrowserNotificationPermission() !== "default") {
      setShowOptInPrompt(false);
      return;
    }

    const snoozedUntil = Number(localStorage.getItem(PROMPT_SNOOZE_KEY) || 0);
    if (snoozedUntil > Date.now()) {
      setShowOptInPrompt(false);
      return;
    }

    const isRelevantPage =
      pathname.startsWith("/dashboard/") ||
      pathname.startsWith("/orders/") ||
      pathname.startsWith("/seller/create-listing") ||
      pathname === "/notifications";

    const hasWatchedBargain = getWatchedOffers().some(
      (o) => o.lastStatus === "pending"
    );

    if ((user && isRelevantPage) || hasWatchedBargain) {
      setShowOptInPrompt(true);
    } else {
      setShowOptInPrompt(false);
    }
  }, [pathname, user, permission]);

  // The private table is not published to Supabase Realtime. Poll only while
  // this tab is open and visible; this is NOT background web push delivery.
  const checkNewNotifications = useCallback(async () => {
    const userId = user?.id;
    if (!userId || inFlightRef.current || document.visibilityState !== "visible") return;
    inFlightRef.current = true;
    try {
      const res = await fetch("/api/notifications?view=preview", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (activeUserIdRef.current !== userId) return;
      if (!res.ok || !Array.isArray(data.notifications) || !Number.isSafeInteger(data.unreadCount)) return;
      const items = data.notifications as Notification[];
      window.dispatchEvent(new CustomEvent(NOTIFICATION_SNAPSHOT_EVENT, {
        detail: { userId, notifications: items, unreadCount: data.unreadCount },
      }));

      if (!initializedBaselineRef.current) {
        // First visit: older alerts belong in the inbox, not in a burst of
        // native/on-page pop-ups. New arrivals after this point get one toast.
        items.forEach((item) => seenIdsRef.current.add(item.id));
        initializedBaselineRef.current = true;
        return;
      }
      const freshUnread = items.filter((item) => !item.is_read && !seenIdsRef.current.has(item.id));
      items.forEach((item) => seenIdsRef.current.add(item.id));
      if (seenIdsRef.current.size > 80) seenIdsRef.current = new Set(Array.from(seenIdsRef.current).slice(-80));
      if (freshUnread.length > 0) {
        const newest = freshUnread[0];
        triggerPopup({
          id: newest.id,
          title: newest.title || "New eFootballMarket alert",
          message: newest.message || "Open the Notifications Center to view your update.",
          actionUrl: newest.action_url || "/notifications",
        });
      }
    } catch {
      // Non-blocking; the inbox and bell display their own failure states.
    } finally {
      inFlightRef.current = false;
    }
  }, [user?.id, triggerPopup]);

  // Also watch any guest buyer bargain offers stored locally
  const checkWatchedGuestOffers = useCallback(async () => {
    const watched = getWatchedOffers().filter((o) => o.lastStatus === "pending");
    if (watched.length === 0) return;

    for (const entry of watched.slice(0, 4)) {
      try {
        const res = await fetch(`/api/offers?offerId=${encodeURIComponent(entry.id)}`);
        if (!res.ok) continue;
        const data = await res.json();
        const offer = data.offer;
        if (!offer || !offer.status || offer.status === "pending") continue;

        updateWatchedOfferStatus(entry.id, offer.status);

        if (offer.status === "accepted") {
          triggerPopup({
            id: `offer-acc-${entry.id}`,
            title: "Seller Accepted Your Bargain!",
            message: `Your offer of KES ${Number(offer.offered_price || 0).toLocaleString()} was accepted. Tap to lock via Till 1572931.`,
            actionUrl: `/pay/${entry.listingId}?offerId=${encodeURIComponent(entry.id)}`,
          });
        } else if (offer.status === "countered") {
          triggerPopup({
            id: `offer-cnt-${entry.id}`,
            title: `Seller Counter-Offered KES ${Number(offer.counter_price || 0).toLocaleString()}`,
            message: "Tap to review the seller's counter-offer on this squad.",
            actionUrl: `/listings/${entry.listingId}`,
          });
        } else if (offer.status === "declined") {
          triggerPopup({
            id: `offer-dec-${entry.id}`,
            title: "Update on Your Squad Offer",
            message: "The seller declined that price. Tap to submit a revised offer.",
            actionUrl: `/listings/${entry.listingId}`,
          });
        }
      } catch {
        // non-blocking
      }
    }
  }, [triggerPopup]);

  // Also watch any buyer availability pings so buyer's phone pops up the instant seller confirms
  const checkWatchedAvailabilityPings = useCallback(async () => {
    const watched = getWatchedPings().filter((p) => p.lastStatus === "pending");
    if (watched.length === 0) return;

    for (const entry of watched.slice(0, 4)) {
      try {
        const res = await fetch(`/api/listings/availability?pingId=${encodeURIComponent(entry.id)}`);
        if (!res.ok) continue;
        const data = await res.json();
        const ping = data.ping;
        if (!ping || !ping.status || ping.status === "pending") continue;

        updateWatchedPingStatus(entry.id, ping.status);

        if (ping.status === "available") {
          triggerPopup({
            id: `ping-avail-${entry.id}`,
            title: "Seller Confirmed: Squad is Available!",
            message: `${entry.listingTitle} is ready for handover. Tap to complete marketplace checkout and pay via M-Pesa Till 1572931.`,
            actionUrl: `/pay/${entry.listingId}`,
          });
        } else if (ping.status === "unavailable") {
          triggerPopup({
            id: `ping-unavail-${entry.id}`,
            title: "Squad No Longer Available",
            message: `${entry.listingTitle} was marked unavailable by the seller. Tap to browse other published listings.`,
            actionUrl: `/browse`,
          });
        }
      } catch {
        // non-blocking
      }
    }
  }, [triggerPopup]);

  useEffect(() => {
    const checkWhileVisible = () => {
      if (document.visibilityState !== "visible") return;
      void checkNewNotifications();
      void checkWatchedGuestOffers();
      void checkWatchedAvailabilityPings();
    };
    checkWhileVisible();
    const interval = window.setInterval(checkWhileVisible, 30000);
    document.addEventListener("visibilitychange", checkWhileVisible);
    window.addEventListener("focus", checkWhileVisible);
    window.addEventListener(NOTIFICATION_CHANGED_EVENT, checkWhileVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", checkWhileVisible);
      window.removeEventListener("focus", checkWhileVisible);
      window.removeEventListener(NOTIFICATION_CHANGED_EVENT, checkWhileVisible);
    };
  }, [checkNewNotifications, checkWatchedGuestOffers, checkWatchedAvailabilityPings]);

  const handleEnableAlerts = async () => {
    const res = await requestBrowserNotificationPermission();
    setPermission(res);
    setShowOptInPrompt(false);
  };

  const handleSnoozePrompt = () => {
    // Snooze for 3 days if user taps "Later"
    localStorage.setItem(
      PROMPT_SNOOZE_KEY,
      String(Date.now() + 3 * 24 * 60 * 60 * 1000)
    );
    setShowOptInPrompt(false);
  };

  return (
    <>
      {/* 1. Live Pop-Up Toast (slides down top-right on any new bargain / payment / delivery) */}
      {activeToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-20 right-3 left-3 sm:left-auto sm:right-5 sm:w-[360px] z-50 rounded-2xl bg-sx-canvas border-2 border-sx-green shadow-2xl p-4 flex items-start gap-3 animate-in fade-in slide-in-from-top-3"
        >
          <div className="w-9 h-9 rounded-xl bg-sx-green-tint border border-sx-green-border text-sx-green-text flex items-center justify-center shrink-0 mt-0.5">
            <BellRing className="w-4 h-4 animate-bounce" />
          </div>

          <button
            type="button"
            onClick={() => {
              const url = activeToast.actionUrl;
              setActiveToast(null);
              router.push(url);
            }}
            className="flex-1 min-w-0 cursor-pointer space-y-1 text-left rounded-lg focus:outline-none focus:ring-2 focus:ring-sx-green"
          >
            <p className="text-xs font-extrabold text-sx-ink leading-snug">
              {activeToast.title}
            </p>
            <p className="text-[11px] text-sx-muted line-clamp-2 leading-relaxed">
              {activeToast.message}
            </p>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-sx-green-text pt-0.5">
              <span>Open now</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveToast(null)}
            className="p-1 text-sx-muted hover:text-sx-ink shrink-0 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2. Polite Browser/Phone Notification Opt-In Prompt — stacked above Support Hub to avoid bottom-corner collisions */}
      {showOptInPrompt && !activeToast && cookieSettled && !supportOpen && (
        <div className="fixed bottom-[calc(8.25rem+env(safe-area-inset-bottom))] md:bottom-20 right-3 left-3 sm:left-auto sm:right-4 sm:w-[340px] z-[55] rounded-2xl bg-sx-canvas border border-sx-border-strong shadow-xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-sx-green-tint border border-sx-green-border text-sx-green-text flex items-center justify-center shrink-0 mt-0.5">
                <BellRing className="w-4 h-4" />
              </div>
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-sx-ink">
                  Allow Browser Alerts While Here?
                </p>
                <p className="text-[11px] text-sx-muted leading-relaxed">
                  Show private browser alerts while this site is open. This is not background phone push; your lock screen shows only a generic update notice.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSnoozePrompt}
              className="p-1 text-sx-muted hover:text-sx-ink shrink-0 cursor-pointer"
              aria-label="Close alert prompt"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleEnableAlerts}
              className="flex-1 py-2 px-3 rounded-xl bg-sx-green hover:bg-sx-green-hover text-white text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Allow Pop-Up Alerts</span>
            </button>
            <button
              type="button"
              onClick={handleSnoozePrompt}
              className="py-2 px-3 rounded-xl bg-sx-stone border border-sx-border text-xs font-semibold text-sx-muted hover:text-sx-ink transition-colors cursor-pointer"
            >
              Later
            </button>
          </div>
        </div>
      )}
    </>
  );
}

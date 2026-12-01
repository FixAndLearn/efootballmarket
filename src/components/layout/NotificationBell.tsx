"use client";

import type { Notification } from "@/types/database";
import {
  NOTIFICATION_CHANGED_EVENT,
  NOTIFICATION_SNAPSHOT_EVENT,
  notificationActionPath,
  notificationCategoryLabel,
} from "@/lib/notifications/center";
import {
  BrowserNotifPermission,
  getBrowserNotificationPermission,
  isBrowserNotificationSupported,
  requestBrowserNotificationPermission,
} from "@/lib/notifications/browserPush";
import { AlertCircle, Bell, BellRing, CheckCheck, ChevronRight, Clock, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";

function timeAgo(raw: string) {
  const date = new Date(raw);
  if (!Number.isFinite(date.getTime())) return "Recently";
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
  return date.toLocaleDateString("en-KE");
}

export function NotificationBell({ userId }: { userId: string }) {
  const router = useRouter();
  const popoverId = useId();
  const [preview, setPreview] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [markingAll, setMarkingAll] = useState(false);
  const [browserPerm, setBrowserPerm] = useState<BrowserNotifPermission>("default");
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    if (!isBrowserNotificationSupported()) {
      setBrowserPerm("unsupported");
      return;
    }
    const sync = () => setBrowserPerm(getBrowserNotificationPermission());
    sync();
    window.addEventListener("efm-notif-permission-changed", sync);
    return () => window.removeEventListener("efm-notif-permission-changed", sync);
  }, []);

  const fetchPreview = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    try {
      const response = await fetch("/api/notifications?view=preview", { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (request !== requestRef.current) return;
      if (!response.ok || !Array.isArray(body.notifications) || !Number.isSafeInteger(body.unreadCount)) {
        throw new Error(response.status === 401 ? "Your session expired. Sign in again." : "Notifications are temporarily unavailable.");
      }
      setPreview(body.notifications);
      setUnreadCount(body.unreadCount);
      setError("");
    } catch (err) {
      if (request !== requestRef.current) return;
      setError(err instanceof Error ? err.message : "Notifications are temporarily unavailable.");
      setUnreadCount(null); // An outage must never look like zero unread alerts.
      setPreview([]);
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setPreview([]);
    setUnreadCount(null);
    setLoading(true);
    setError("");
    setIsOpen(false);
    void fetchPreview();
    const onChanged = () => void fetchPreview();
    const onFocus = () => { if (document.visibilityState === "visible") void fetchPreview(); };
    const onSnapshot = (event: Event) => {
      const detail = (event as CustomEvent<{
        userId: string; notifications: Notification[]; unreadCount: number;
      }>).detail;
      if (detail?.userId !== userId || !Array.isArray(detail.notifications) || !Number.isSafeInteger(detail.unreadCount)) return;
      requestRef.current += 1; // A fresh snapshot supersedes an older request.
      setPreview(detail.notifications);
      setUnreadCount(detail.unreadCount);
      setError("");
      setLoading(false);
    };
    window.addEventListener(NOTIFICATION_CHANGED_EVENT, onChanged);
    window.addEventListener(NOTIFICATION_SNAPSHOT_EVENT, onSnapshot);
    window.addEventListener("focus", onFocus);
    return () => {
      requestRef.current += 1;
      window.removeEventListener(NOTIFICATION_CHANGED_EVENT, onChanged);
      window.removeEventListener(NOTIFICATION_SNAPSHOT_EVENT, onSnapshot);
      window.removeEventListener("focus", onFocus);
    };
  }, [userId, fetchPreview]);

  useEffect(() => {
    if (!isOpen) return;
    const first = popoverRef.current?.querySelector<HTMLElement>("button, a[href]");
    first?.focus();
    const onPointerDown = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) setIsOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setIsOpen(false); triggerRef.current?.focus(); }
    };
    const onFocus = (event: FocusEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("focusin", onFocus);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("focusin", onFocus);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  const handleToggle = () => {
    // The popover hides the content on small screens; use the full inbox.
    if (window.matchMedia("(max-width: 639px)").matches) {
      setIsOpen(false);
      router.push("/notifications");
      return;
    }
    setIsOpen((open) => !open);
    if (!isOpen) void fetchPreview();
  };

  const handleNotificationClick = (item: Notification) => {
    setIsOpen(false);
    if (!item.is_read) {
      // No optimistic badge change: a failed server write must stay unread.
      void fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      }).then((response) => {
        if (!response.ok) throw new Error("Could not mark this alert read.");
        window.dispatchEvent(new Event(NOTIFICATION_CHANGED_EVENT));
      }).catch(() => setError("Could not mark this alert read. It remains unread."));
    }
    router.push(notificationActionPath(item.action_url) || `/notifications?id=${encodeURIComponent(item.id)}`);
  };

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    setError("");
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAll: true }),
      });
      if (!response.ok) throw new Error("Could not mark alerts read. Please retry.");
      setPreview((previous) => previous.map((item) => ({ ...item, is_read: true })));
      setUnreadCount(0);
      window.dispatchEvent(new Event(NOTIFICATION_CHANGED_EVENT));
    } catch {
      setError("Could not mark alerts read. Please retry.");
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div className="relative shrink-0" ref={dropdownRef}>
      <button ref={triggerRef} type="button" onClick={handleToggle}
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-sx-border bg-sx-stone text-sx-ink-soft transition-colors hover:border-sx-border-strong hover:text-sx-ink focus:outline-none focus:ring-2 focus:ring-sx-green"
        aria-label={error ? "Notifications unavailable" : unreadCount !== null && unreadCount > 0 ? `Open notifications, ${unreadCount} unread` : "Open notifications inbox"}
        aria-haspopup="dialog" aria-controls={popoverId} aria-expanded={isOpen} title="Open notifications">
        <Bell className="h-4 w-4" />
        {unreadCount !== null && unreadCount > 0 && <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-sx-green px-1 text-[10px] font-bold text-white ring-2 ring-sx-canvas">
          {unreadCount > 9 ? "9+" : unreadCount}
        </span>}
        {error && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-sx-amber-text ring-2 ring-sx-canvas" />}
      </button>

      {isOpen && <div ref={popoverRef} id={popoverId} role="dialog" aria-label="Notifications preview"
        className="absolute right-0 top-full z-[60] mt-2 w-[min(24rem,calc(100vw-1rem))] overflow-hidden rounded-2xl border border-sx-border bg-pitch-surface shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-sx-border bg-pitch-card px-4 py-3">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-sx-ink">Notifications</h2>
            {unreadCount !== null && <p className="text-[11px] text-sx-muted">{unreadCount} unread across your inbox</p>}
          </div>
          {unreadCount !== null && unreadCount > 0 && <button type="button" disabled={markingAll} onClick={() => void handleMarkAllRead()}
            className="flex min-h-9 items-center gap-1 text-xs font-semibold text-sx-green-text disabled:opacity-50">
            <CheckCheck className="h-4 w-4" /> Mark all read
          </button>}
        </div>

        {browserPerm === "default" && <div className="flex items-center justify-between gap-3 border-b border-sx-green-border bg-sx-green-tint px-4 py-2.5 text-xs text-sx-ink">
          <span className="flex items-center gap-2"><BellRing className="h-4 w-4 text-sx-green-text" /> Pop-ups while this site is open?</span>
          <button type="button" onClick={async () => setBrowserPerm(await requestBrowserNotificationPermission())}
            className="min-h-9 rounded-lg bg-sx-green px-3 text-xs font-bold text-white">Allow</button>
        </div>}
        {browserPerm === "granted" && <p className="border-b border-sx-border px-4 py-2 text-[11px] text-sx-muted">Browser pop-ups are enabled while this site is open. They are not background push notifications.</p>}

        <div className="max-h-[360px] overflow-y-auto divide-y divide-sx-border">
          {error ? <div role="alert" className="space-y-3 p-5 text-sm text-sx-red-text">
            <p className="flex items-center gap-2"><AlertCircle className="h-4 w-4" /> {error}</p>
            <button type="button" onClick={() => void fetchPreview()} className="inline-flex min-h-9 items-center gap-1 font-semibold underline"><RefreshCw className="h-4 w-4" /> Retry</button>
          </div> : loading ? <div role="status" className="p-6 text-center text-xs text-sx-muted">Loading alerts…</div> : preview.length === 0 ?
            <div className="p-6 text-center text-xs text-sx-muted">No notifications yet. Orders, support and account updates will appear here.</div> :
            preview.map((item) => <button type="button" key={item.id} onClick={() => handleNotificationClick(item)}
              className="flex w-full items-start gap-3 p-4 text-left text-sx-ink hover:bg-pitch-card focus:outline-none focus:ring-2 focus:ring-inset focus:ring-sx-green">
              <span aria-hidden="true" className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${item.is_read ? "bg-sx-border" : "bg-sx-amber-text"}`} />
              <span className="min-w-0 flex-1 space-y-1">
                <span className="block text-[11px] font-semibold text-sx-muted">{notificationCategoryLabel(item.type)} · <Clock className="inline h-3 w-3" /> {timeAgo(item.created_at)}</span>
                <span className="block truncate text-xs font-bold text-sx-ink">{item.title}</span>
                <span className="block line-clamp-2 text-[11px] leading-relaxed text-sx-muted">{item.message}</span>
                {!item.is_read && <span className="sr-only">Unread</span>}
              </span>
            </button>)}
        </div>
        <div className="border-t border-sx-border bg-pitch-card p-3">
          <Link href="/notifications" onClick={() => setIsOpen(false)}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-sx-green-border bg-sx-green-tint px-4 text-xs font-bold text-sx-green-text hover:bg-sx-green/15">
            Open full Notifications Center <ChevronRight className="h-4 w-4" />
          </Link>
        </div>
      </div>}
    </div>
  );
}

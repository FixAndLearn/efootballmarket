"use client";

import { Button } from "@/components/ui/Button";
import { useAuth } from "@/hooks/useAuth";
import {
  isNotificationId,
  NOTIFICATION_CHANGED_EVENT,
  NOTIFICATION_SNAPSHOT_EVENT,
  NOTIFICATION_FILTERS,
  NOTIFICATION_PAGE_SIZE,
  notificationActionLabel,
  notificationActionPath,
  notificationCategory,
  notificationCategoryLabel,
  parseNotificationListQuery,
  type NotificationFilter,
} from "@/lib/notifications/center";
import type { Notification } from "@/types/database";
import {
  AlertCircle, AlertTriangle, ArrowRight, Bell, CheckCheck, ChevronLeft,
  ChevronRight, Clock, Coins, Handshake, Inbox, Loader2, MessageSquare,
  Newspaper, RefreshCw, Search, ShieldCheck, ShoppingCart, Trash2, X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, Suspense, type FormEvent } from "react";

const FILTER_LABELS: Record<NotificationFilter, string> = {
  all: "All",
  unread: "Unread",
  messages: "Messages & support",
  orders: "Orders & payouts",
  marketplace: "Listings & offers",
  updates: "News & safety",
};

type InboxStatus = "loading" | "ready" | "guest" | "error";

function timeLabel(dateString: string) {
  const date = new Date(dateString);
  if (!Number.isFinite(date.getTime())) return "Recently";
  return date.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" });
}

function CategoryIcon({ type }: { type: string }) {
  if (type === "scammer_alert") return <AlertTriangle className="h-5 w-5" />;
  if (type.includes("news")) return <Newspaper className="h-5 w-5" />;
  if (type.includes("offer") || type.includes("price_drop")) return <Handshake className="h-5 w-5" />;
  if (type.includes("payment") || type.includes("funds") || type.includes("payout")) return <Coins className="h-5 w-5" />;
  if (notificationCategory(type) === "messages") return <MessageSquare className="h-5 w-5" />;
  if (notificationCategory(type) === "orders") return <ShieldCheck className="h-5 w-5" />;
  return <ShoppingCart className="h-5 w-5" />;
}

function NotificationsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const targetId = searchParams.get("id");
  const { user: authUser, loading: authLoading } = useAuth();
  const [status, setStatus] = useState<InboxStatus>("loading");
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [readerError, setReaderError] = useState("");
  const [items, setItems] = useState<Notification[]>([]);
  const [inboxTotal, setInboxTotal] = useState<number | null>(null);
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [searchError, setSearchError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [reader, setReader] = useState<Notification | null>(null);
  const sequenceRef = useRef(0);
  const accountEpochRef = useRef(0);
  const previousAuthIdRef = useRef<string | null | undefined>(undefined);
  const deepLinkRef = useRef<string | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const closeReaderRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const clearTriggerRef = useRef<HTMLButtonElement>(null);
  const confirmClearRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (background = false) => {
    const sequence = ++sequenceRef.current;
    if (!background) setStatus("loading");
    setLoadError("");
    try {
      const params = new URLSearchParams({ page: String(page), filter });
      if (search) params.set("q", search);
      const response = await fetch(`/api/notifications?${params}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (sequence !== sequenceRef.current) return;
      if (response.status === 401) {
        setItems([]);
        setUnreadCount(null);
        setInboxTotal(null);
        setReader(null);
        setStatus("guest");
        return;
      }
      if (!response.ok) throw new Error(body.error || "Could not load notifications.");
      if (!Array.isArray(body.notifications) || !Number.isSafeInteger(body.unreadCount) ||
          !Number.isSafeInteger(body.inboxTotal) || !Number.isSafeInteger(body.total)) {
        throw new Error("Could not verify your notification history. Please retry.");
      }
      setItems(body.notifications);
      setUnreadCount(body.unreadCount);
      setInboxTotal(body.inboxTotal);
      setTotal(body.total);
      if (page > 0 && page * NOTIFICATION_PAGE_SIZE >= body.total) {
        setPage(Math.max(0, Math.ceil(body.total / NOTIFICATION_PAGE_SIZE) - 1));
      } else {
        setStatus("ready");
      }
    } catch (error) {
      if (sequence !== sequenceRef.current) return;
      setItems([]);
      setUnreadCount(null);
      setInboxTotal(null);
      setLoadError(error instanceof Error ? error.message : "Could not load notifications. Please retry.");
      setStatus("error");
    }
  }, [page, filter, search]);

  useEffect(() => {
    void load();
    return () => { sequenceRef.current += 1; };
  }, [load]);

  // The API authorizes every response. Still clear the old account's rendered
  // alerts immediately when the browser reports a sign-out or account switch
  // (including a sign-out in another tab), before another fetch completes.
  useEffect(() => {
    if (authLoading) return;
    const currentId = authUser?.id ?? null;
    const previousId = previousAuthIdRef.current;
    previousAuthIdRef.current = currentId;
    if (previousId === undefined || previousId === currentId) return;
    accountEpochRef.current += 1;
    sequenceRef.current += 1;
    deepLinkRef.current = null;
    setItems([]);
    setReader(null);
    setConfirmClear(false);
    setUnreadCount(null);
    setInboxTotal(null);
    setStatus(currentId ? "loading" : "guest");
    if (currentId) void load();
  }, [authUser?.id, authLoading, load]);

  // This page uses the private API as its source of truth, not a potentially
  // stale client-side session. Refetch when a tab becomes visible again.
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === "visible" && !actionLoading) void load(true); };
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(onFocus, 45000);
    return () => { window.removeEventListener("focus", onFocus); window.clearInterval(timer); };
  }, [load, actionLoading]);

  // When the visible-tab manager finds a new preview, update history too.
  // Check the account ID so a late snapshot from a previous session cannot
  // rehydrate the old user's private list after switching accounts.
  useEffect(() => {
    if (!authUser?.id) return;
    const onSnapshot = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string }>).detail;
      if (detail?.userId === authUser.id && !actionLoading) void load(true);
    };
    window.addEventListener(NOTIFICATION_SNAPSHOT_EVENT, onSnapshot);
    return () => window.removeEventListener(NOTIFICATION_SNAPSHOT_EVENT, onSnapshot);
  }, [authUser?.id, load, actionLoading]);

  useEffect(() => {
    if (!targetId) { deepLinkRef.current = null; return; }
    if (deepLinkRef.current === targetId) return;
    deepLinkRef.current = targetId;
    returnFocusRef.current = null;
    const epoch = accountEpochRef.current;
    if (!isNotificationId(targetId)) {
      setActionError("That notification link is invalid. Open the inbox to find your alert.");
      return;
    }
    let active = true;
    void (async () => {
      try {
        const response = await fetch(`/api/notifications?id=${encodeURIComponent(targetId)}`, { cache: "no-store" });
        const body = await response.json().catch(() => ({}));
        if (!active || epoch !== accountEpochRef.current) return;
        if (response.status === 401) return;
        if (response.status === 404) throw new Error("That notification is no longer available in your account.");
        if (!response.ok || !body.notification) throw new Error("Could not open this notification. Please retry.");
        setReader(body.notification);
        setReaderError("");
        if (!body.notification.is_read) void markOneRead(body.notification.id, true);
      } catch (error) {
        if (active && epoch === accountEpochRef.current) setActionError(error instanceof Error ? error.message : "Could not open this notification.");
      }
    })();
    return () => { active = false; };
    // markOneRead is deliberately not a dependency: a deep link opens once
    // per account/link, not whenever an inbox page or filter changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId, authUser?.id]);

  const openReaderId = reader?.id;
  useEffect(() => {
    if (!openReaderId) return;
    const previousOverflow = document.body.style.overflow;
    const searchInputNode = searchRef.current;
    document.body.style.overflow = "hidden";
    closeReaderRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setReader(null);
        if (targetId) router.replace("/notifications", { scroll: false });
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      ) || []);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
      if (returnFocusRef.current?.isConnected) returnFocusRef.current.focus();
      else searchInputNode?.focus();
    };
  }, [openReaderId, targetId, router]);

  useEffect(() => {
    if (confirmClear) confirmClearRef.current?.focus();
  }, [confirmClear]);

  const closeReader = () => {
    setReader(null);
    if (targetId) router.replace("/notifications", { scroll: false });
  };

  const notifyChanged = () => window.dispatchEvent(new Event(NOTIFICATION_CHANGED_EVENT));

  const markOneRead = async (id: string, inReader = false) => {
    const epoch = accountEpochRef.current;
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const body = await response.json().catch(() => ({}));
      if (epoch !== accountEpochRef.current) return;
      if (!response.ok) throw new Error(body.error || "Could not mark notification read.");
      setItems((previous) => previous.map((item) => item.id === id ? { ...item, is_read: true } : item));
      setReader((previous) => previous?.id === id ? { ...previous, is_read: true } : previous);
      // Even if another tab already marked this ID read, the server's exact
      // account-wide count remains the source of truth for this page/badge.
      if (body.changed === true) setUnreadCount((previous) => previous === null ? null : Math.max(0, previous - 1));
      notifyChanged();
      void load(true);
    } catch (error) {
      if (epoch !== accountEpochRef.current) return;
      const message = error instanceof Error ? error.message : "Could not mark notification read.";
      if (inReader) setReaderError(message);
      else setActionError(message);
    }
  };

  const openReader = (item: Notification, origin?: HTMLElement) => {
    returnFocusRef.current = origin || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setReader(item);
    setReaderError("");
    if (!item.is_read) void markOneRead(item.id, true);
  };

  const runAction = async (url: string, method: "PATCH" | "DELETE", payload?: object) => {
    setActionLoading(true);
    setActionError("");
    try {
      const response = await fetch(url, {
        method,
        ...(payload ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) } : {}),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not update notifications. Please retry.");
      notifyChanged();
      await load();
      return true;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not update notifications. Please retry.");
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const deleteOne = async (item: Notification) => {
    setBusyId(item.id);
    setActionError("");
    try {
      const response = await fetch(`/api/notifications?id=${encodeURIComponent(item.id)}`, { method: "DELETE" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not delete notification.");
      if (reader?.id === item.id) closeReader();
      notifyChanged();
      await load();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not delete notification.");
    } finally {
      setBusyId(null);
    }
  };

  const applyFilter = (next: NotificationFilter) => { setFilter(next); setPage(0); setActionError(""); };
  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parseNotificationListQuery(new URLSearchParams({ q: searchInput }));
    if (!parsed || parsed.kind !== "list") {
      setSearchError("Search using words, numbers, spaces or an order/case reference. Maximum 80 characters.");
      return;
    }
    setSearchError("");
    setSearch(parsed.search);
    setPage(0);
  };
  const clearSearch = () => { setSearchInput(""); setSearch(""); setSearchError(""); setPage(0); };
  const readCount = inboxTotal !== null && unreadCount !== null ? Math.max(0, inboxTotal - unreadCount) : 0;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-7 pb-28 sm:px-6 sm:py-10 sm:pb-10 lg:px-8">
      <header className="flex flex-col justify-between gap-4 border-b border-sx-border pb-6 sm:flex-row sm:items-end">
        <div>
          <span className="mb-2 inline-flex items-center gap-2 rounded-full border border-sx-green-border bg-sx-green-tint px-3 py-1 text-xs font-semibold text-sx-green-text">
            <Bell className="h-4 w-4" /> Private account activity
          </span>
          <h1 className="font-display text-2xl font-bold text-sx-ink sm:text-3xl">Notifications Center</h1>
          <p className="mt-2 max-w-2xl text-sm text-sx-muted">
            Review messages, support replies, orders, payouts and marketplace updates. Alerts summarize activity; check your Order Room and provider receipt for financial decisions.
          </p>
          {status === "ready" && unreadCount !== null && (
            <p className="mt-2 text-xs font-semibold text-sx-ink-soft" aria-live="polite">
              {unreadCount === 0 ? "No unread alerts" : `${unreadCount} unread ${unreadCount === 1 ? "alert" : "alerts"}`} across your entire inbox.
            </p>
          )}
        </div>
        {status === "ready" && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => void load()} disabled={actionLoading}>
              <RefreshCw className="h-4 w-4" /> Refresh
            </Button>
            {unreadCount !== null && unreadCount > 0 && (
              <Button size="sm" variant="secondary" onClick={() => void runAction("/api/notifications", "PATCH", { markAll: true })} disabled={actionLoading}>
                <CheckCheck className="h-4 w-4" /> Mark all read ({unreadCount})
              </Button>
            )}
            {readCount > 0 && (
              <Button ref={clearTriggerRef} size="sm" variant="outline" onClick={() => setConfirmClear(true)} disabled={actionLoading}>
                <Trash2 className="h-4 w-4" /> Clear read ({readCount})
              </Button>
            )}
          </div>
        )}
      </header>

      {actionError && <div role="alert" className="rounded-xl border border-sx-red-border bg-sx-red-tint p-4 text-sm text-sx-red-text">
        {actionError} <button type="button" className="ml-2 font-semibold underline" onClick={() => setActionError("")}>Dismiss</button>
      </div>}

      {confirmClear && <div role="region" aria-label="Confirm clearing read notifications" className="rounded-2xl border border-sx-amber-border bg-sx-amber-tint p-4 text-sm text-sx-ink">
        <p className="font-bold">Clear {readCount} read {readCount === 1 ? "alert" : "alerts"}?</p>
        <p className="mt-1 text-xs text-sx-muted">This permanently removes read alerts from your entire inbox, including older pages. It does not cancel orders, transfers or support cases.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button ref={confirmClearRef} size="sm" variant="danger" isLoading={actionLoading} onClick={async () => { if (await runAction("/api/notifications?clearRead=true", "DELETE")) { setConfirmClear(false); searchRef.current?.focus(); } }}>Permanently clear read</Button>
          <Button size="sm" variant="outline" disabled={actionLoading} onClick={() => { setConfirmClear(false); clearTriggerRef.current?.focus(); }}>Cancel</Button>
        </div>
      </div>}

      {status === "guest" && <div className="rounded-2xl border border-sx-amber-border bg-sx-amber-tint p-6">
        <h2 className="text-base font-bold text-sx-ink">Sign in to see your private alerts</h2>
        <p className="mt-1 text-sm text-sx-muted">Notifications are visible only to the account that received them. You can still browse the marketplace without signing in.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/login?redirect=/notifications" className="inline-flex min-h-10 items-center rounded-full bg-sx-green px-4 text-xs font-bold text-white">Sign in</Link>
          <Link href="/register?redirect=/notifications" className="inline-flex min-h-10 items-center rounded-full border border-sx-border-strong px-4 text-xs font-bold text-sx-ink">Create an account</Link>
        </div>
      </div>}

      {status === "error" && <div role="alert" className="space-y-3 rounded-2xl border border-sx-red-border bg-sx-red-tint p-6 text-center">
        <AlertCircle className="mx-auto h-7 w-7 text-sx-red-text" />
        <p className="font-semibold text-sx-ink">{loadError || "Notifications are unavailable, not empty."}</p>
        <Button size="sm" variant="secondary" onClick={() => void load()}><RefreshCw className="h-4 w-4" /> Retry</Button>
      </div>}

      {(status === "ready" || status === "loading") && <>
        <form onSubmit={submitSearch} className="flex flex-col gap-2 sm:flex-row" role="search" aria-label="Search private notifications">
          <label className="relative flex-1">
            <span className="sr-only">Search notifications</span>
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sx-muted" />
            <input ref={searchRef} type="search" maxLength={80} value={searchInput} onChange={(e) => { setSearchInput(e.target.value); setSearchError(""); }}
              placeholder="Search alerts or order references" className="min-h-11 w-full rounded-xl border border-sx-border bg-pitch-surface pl-10 pr-4 text-sm text-sx-ink placeholder:text-sx-muted focus:outline-none focus:ring-2 focus:ring-sx-green" />
          </label>
          <div className="flex gap-2">
            <Button type="submit" size="sm" className="min-h-11"><Search className="h-4 w-4" /> Search</Button>
            {search && <Button size="sm" variant="outline" className="min-h-11" onClick={clearSearch}>Clear search</Button>}
          </div>
        </form>
        {searchError && <p role="alert" className="text-xs text-sx-red-text">{searchError}</p>}
        <nav aria-label="Filter notifications" className="flex gap-2 overflow-x-auto pb-2">
          {NOTIFICATION_FILTERS.map((option) => (
            <button type="button" key={option} onClick={() => applyFilter(option)} aria-pressed={filter === option}
              className={`min-h-10 shrink-0 rounded-xl px-3 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-sx-green ${filter === option ? "bg-sx-green text-white" : "border border-sx-border bg-pitch-surface text-sx-ink-soft hover:text-sx-ink"}`}>
              {FILTER_LABELS[option]} {option === "all" && inboxTotal !== null ? `(${inboxTotal})` : option === "unread" && unreadCount !== null ? `(${unreadCount})` : ""}
            </button>
          ))}
        </nav>
      </>}

      {status === "loading" && <div role="status" className="flex items-center justify-center gap-3 py-16 text-sm text-sx-muted"><Loader2 className="h-5 w-5 animate-spin" /> Loading private notifications…</div>}

      {status === "ready" && (items.length > 0 ? <>
        <div className="space-y-3" aria-label="Notification results">
          {items.map((item) => {
            const category = notificationCategory(item.type);
            return <article key={item.id} className={`flex flex-col gap-3 rounded-2xl border bg-pitch-surface p-4 sm:flex-row sm:items-center sm:p-5 ${item.is_read ? "border-sx-border" : "border-sx-amber-border shadow-sm"}`}>
              <button type="button" className="flex min-w-0 flex-1 items-start gap-3 rounded-xl text-left focus:outline-none focus:ring-2 focus:ring-sx-green"
                onClick={(event) => openReader(item, event.currentTarget)} aria-label={`Read notification: ${item.title}`}>
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${category === "messages" ? "border-sx-info-border bg-sx-info-tint text-sx-info-text" : category === "orders" ? "border-sx-green-border bg-sx-green-tint text-sx-green-text" : category === "marketplace" ? "border-sx-amber-border bg-sx-amber-tint text-sx-amber-text" : "border-sx-red-border bg-sx-red-tint text-sx-red-text"}`}>
                  <CategoryIcon type={item.type} />
                </span>
                <span className="min-w-0 space-y-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-sx-muted">
                    <span className="font-semibold text-sx-ink-soft">{notificationCategoryLabel(item.type)}</span>
                    {!item.is_read && <span className="rounded-full bg-sx-amber-tint px-2 py-0.5 font-bold text-sx-amber-text">Unread</span>}
                    <time dateTime={item.created_at}>{timeLabel(item.created_at)}</time>
                  </span>
                  <span className="block break-words text-sm font-bold text-sx-ink">{item.title}</span>
                  <span className="block break-words text-xs leading-relaxed text-sx-muted line-clamp-2">{item.message}</span>
                </span>
              </button>
              <div className="flex shrink-0 gap-2 self-end sm:self-center">
                <Button size="sm" variant="outline" onClick={(event) => openReader(item, event.currentTarget)} aria-label={`Read details: ${item.title}`}>Read details <ArrowRight className="h-3.5 w-3.5" /></Button>
                <button type="button" disabled={busyId === item.id || actionLoading} onClick={() => void deleteOne(item)}
                  className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-xl text-sx-muted hover:bg-sx-red-tint hover:text-sx-red-text focus:outline-none focus:ring-2 focus:ring-sx-red disabled:opacity-50"
                  aria-label={`Delete notification: ${item.title}`} title="Delete notification"><Trash2 className="h-4 w-4" /></button>
              </div>
            </article>;
          })}
        </div>
        <nav aria-label="Notification pages" className="flex flex-wrap items-center justify-between gap-3 border-t border-sx-border pt-5 text-xs text-sx-muted">
          <p>Showing {page * NOTIFICATION_PAGE_SIZE + 1}–{Math.min((page + 1) * NOTIFICATION_PAGE_SIZE, total)} of {total} {search ? "matching" : ""} notifications. Page {page + 1} of {Math.max(1, Math.ceil(total / NOTIFICATION_PAGE_SIZE))}.</p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={page === 0 || actionLoading} onClick={() => setPage((current) => current - 1)}><ChevronLeft className="h-4 w-4" /> Previous</Button>
            <Button size="sm" variant="outline" disabled={(page + 1) * NOTIFICATION_PAGE_SIZE >= total || actionLoading} onClick={() => setPage((current) => current + 1)}>Next <ChevronRight className="h-4 w-4" /></Button>
          </div>
        </nav>
      </> : <div className="rounded-2xl border border-sx-border bg-pitch-surface p-8 text-center sm:p-12">
        <Inbox className="mx-auto h-9 w-9 text-sx-muted" />
        <h2 className="mt-3 text-base font-bold text-sx-ink">{inboxTotal === 0 ? "No notifications yet" : "No alerts match this view"}</h2>
        <p className="mx-auto mt-2 max-w-sm text-xs text-sx-muted">{inboxTotal === 0 ? "Account, order and support updates will appear here when they happen." : "Try another category or search. Older alerts remain available on the other pages."}</p>
        {(filter !== "all" || search) && <Button size="sm" variant="outline" className="mt-4" onClick={() => { applyFilter("all"); clearSearch(); }}>Show all alerts</Button>}
      </div>)}

      {reader && <div role="dialog" aria-modal="true" aria-labelledby="notification-reader-title" className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) closeReader(); }}>
        <div ref={dialogRef} className="max-h-[calc(100dvh-2rem)] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-sx-border bg-pitch-surface p-5 shadow-2xl sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div className="text-xs font-semibold text-sx-muted">{notificationCategoryLabel(reader.type)} · <time dateTime={reader.created_at}>{timeLabel(reader.created_at)}</time></div>
            <button ref={closeReaderRef} type="button" onClick={closeReader} className="rounded-lg p-2 text-sx-ink hover:bg-pitch-card focus:outline-none focus:ring-2 focus:ring-sx-green" aria-label="Close notification"><X className="h-5 w-5" /></button>
          </div>
          <h2 id="notification-reader-title" className="break-words font-display text-lg font-bold text-sx-ink">{reader.title}</h2>
          <p className="whitespace-pre-line break-words rounded-xl border border-sx-border bg-pitch-card p-4 text-sm leading-relaxed text-sx-ink-soft">{reader.message}</p>
          {readerError && <p role="alert" className="rounded-lg bg-sx-red-tint p-3 text-xs text-sx-red-text">{readerError} Your alert remains unread. You can retry from the inbox.</p>}
          <div className="flex flex-wrap justify-end gap-2 border-t border-sx-border pt-4">
            <Button size="sm" variant="outline" onClick={closeReader}>Close</Button>
            {notificationActionPath(reader.action_url) && <Button size="sm" variant="primary" onClick={() => { const path = notificationActionPath(reader.action_url); if (path) { closeReader(); router.push(path); } }}>
              {notificationActionLabel(reader)} <ArrowRight className="h-4 w-4" />
            </Button>}
          </div>
        </div>
      </div>}
    </div>
  );
}

export default function NotificationsPage() {
  return <Suspense fallback={<div role="status" className="mx-auto max-w-5xl p-12 text-center text-sm text-sx-muted">Opening private Notifications Center…</div>}>
    <NotificationsContent />
  </Suspense>;
}

"use client";

import { Button } from "@/components/ui/Button";
import { useAuth } from "@/hooks/useAuth";
import { Notification } from "@/types/database";
import {
  Bell,
  Check,
  CheckCheck,
  Clock,
  Coins,
  ExternalLink,
  Filter,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Trash2,
  Trophy,
  AlertCircle,
  Inbox,
  ArrowRight,
  Shield,
  MessageSquare,
  AlertTriangle,
  Newspaper,
  X,
  ChevronRight,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useCallback, Suspense } from "react";

function formatRelativeTime(dateString: string): string {
  try {
    const date = new Date(dateString);
    const now = new Date();
    const diffSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (diffSeconds < 60) return "Just now";
    if (diffSeconds < 3600) return `${Math.floor(diffSeconds / 60)} minutes ago`;
    if (diffSeconds < 86400) return `${Math.floor(diffSeconds / 3600)} hours ago`;
    if (diffSeconds < 604800) return `${Math.floor(diffSeconds / 86400)} days ago`;
    return date.toLocaleDateString("en-KE", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return "Recently";
  }
}

function getNotificationBadge(type: string) {
  switch (type) {
    case "scammer_alert":
      return {
        icon: <AlertTriangle className="w-5 h-5 text-sx-red-text" />,
        color: "bg-sx-red-tint border-sx-red-border text-sx-red-text",
        label: "Security Alert",
      };
    case "news_broadcast":
    case "news_alert":
      return {
        icon: <Newspaper className="w-5 h-5 text-sx-amber-text" />,
        color: "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text",
        label: "Official Bulletin",
      };
    case "funds_released":
    case "escrow_welcome":
    case "escrow":
      return {
        icon: <ShieldCheck className="w-5 h-5 text-sx-green-text" />,
        color: "bg-sx-green-tint border-sx-green-border text-sx-green-text",
        label: "Escrow & Payout",
      };
    case "order":
    case "order_status":
      return {
        icon: <ShoppingCart className="w-5 h-5 text-sx-info-text" />,
        color: "bg-sx-info-tint border-sx-info-border text-sx-info-text",
        label: "Order Status",
      };
    case "seller_verification":
      return {
        icon: <Trophy className="w-5 h-5 text-sx-amber-text" />,
        color: "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text",
        label: "Merchant Badge",
      };
    case "mpesa_payment":
      return {
        icon: <Coins className="w-5 h-5 text-sx-green-text" />,
        color: "bg-sx-green-tint border-sx-green-border text-sx-green-text",
        label: "M-Pesa Deposit",
      };
    case "new_message":
    case "message":
      return {
        icon: <MessageSquare className="w-5 h-5 text-sx-info-text" />,
        color: "bg-sx-info-tint border-sx-info-border text-sx-info-text",
        label: "Direct Chat",
      };
    default:
      return {
        icon: <Sparkles className="w-5 h-5 text-sx-green-text" />,
        color: "bg-sx-green-tint border-sx-green-border text-sx-green-text",
        label: "System Alert",
      };
  }
}

function getActionLabel(item: Notification) {
  if (item.type.includes("message")) {
    return "Open Chat";
  }
  if (item.type === "scammer_alert" || item.type.includes("news")) {
    return "Read Alert";
  }
  if (item.type.includes("order") || item.type.includes("escrow") || item.type.includes("funds") || item.type === "payment_received") {
    return "Go to Escrow";
  }
  if (item.action_url?.includes("/browse")) {
    return "Browse Accounts";
  }
  if (item.action_url?.includes("/dashboard")) {
    return "Dashboard";
  }
  if (item.action_url?.includes("/earnings")) {
    return "Earnings";
  }
  return item.action_url ? "View Page" : "Read";
}

function NotificationsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const targetId = searchParams.get("id");
  const { isAuthenticated, loading: authLoading } = useAuth();

  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [activeTab, setActiveTab] = useState<"all" | "unread" | "messages" | "escrow" | "orders">("all");
  const [notificationSearch, setNotificationSearch] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [readingNotification, setReadingNotification] = useState<Notification | null>(null);

  useEffect(() => {
    if (!readingNotification) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setReadingNotification(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [readingNotification]);

  const markNotificationRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));

    fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(console.warn);
  }, []);

  const handleOpenNotification = useCallback((item: Notification) => {
    if (!item.is_read) {
      markNotificationRead(item.id);
    }

    if (item.action_url) {
      let dest = item.action_url.trim();
      if (dest.startsWith("/seller/orders/")) {
        dest = dest.replace("/seller/orders/", "/orders/");
      } else if (dest === "/seller/orders" || dest === "/seller") {
        dest = "/dashboard/seller";
      }
      if (dest.startsWith("/") && !dest.startsWith("//")) {
        router.push(dest);
        return;
      }
    }
    setReadingNotification(item);
  }, [markNotificationRead, router]);

  const fetchNotifications = useCallback(async () => {
    if (authLoading) return;
    if (!isAuthenticated) {
      setNotifications([]);
      setUnreadCount(0);
      setLoadError("");
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError("");
    try {
      const res = await fetch("/api/notifications");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Could not load notifications.");
      }
      if (data.notifications) {
        setNotifications(data.notifications);
        setUnreadCount(data.unreadCount || 0);

        // Auto-open requested notification from URL query
        if (targetId) {
          const match = data.notifications.find((n: Notification) => n.id === targetId);
          if (match) {
            handleOpenNotification(match);
          }
        }
      }
    } catch (err: any) {
      setLoadError(err?.message || "Failed to load notifications.");
    } finally {
      setLoading(false);
    }
  }, [authLoading, isAuthenticated, targetId, handleOpenNotification]);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const handleMarkAllRead = async () => {
    setActionLoading(true);
    setActionError("");
    const previousNotifications = notifications;
    const previousUnread = unreadCount;
    try {
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);

      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAll: true }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Could not mark notifications as read.");
      }
    } catch (err: any) {
      setNotifications(previousNotifications);
      setUnreadCount(previousUnread);
      setActionError(err?.message || "Could not mark notifications as read.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleClearRead = async () => {
    setActionLoading(true);
    setActionError("");
    const previousNotifications = notifications;
    try {
      setNotifications((prev) => prev.filter((n) => !n.is_read));

      const res = await fetch("/api/notifications?clearRead=true", {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Could not clear read notifications.");
      }
    } catch (err: any) {
      setNotifications(previousNotifications);
      setActionError(err?.message || "Could not clear read notifications.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteOne = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setActionError("");
    const target = notifications.find((n) => n.id === id);
    const previousNotifications = notifications;
    const previousUnread = unreadCount;
    try {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      if (target && !target.is_read) {
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
      if (readingNotification?.id === id) {
        setReadingNotification(null);
      }
      const res = await fetch(`/api/notifications?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Could not delete notification.");
      }
    } catch (err: any) {
      setNotifications(previousNotifications);
      setUnreadCount(previousUnread);
      setActionError(err?.message || "Could not delete notification.");
    }
  };

  // Filter list by selected tab
  const filteredNotifications = notifications.filter((item) => {
    const query = notificationSearch.trim().toLowerCase();
    const matchesSearch = !query || [item.title, item.message, item.type]
      .some((value) => value?.toLowerCase().includes(query));
    if (!matchesSearch) return false;
    const typeLower = (item.type || "").toLowerCase();
    if (activeTab === "unread") return !item.is_read;
    if (activeTab === "messages") return typeLower.includes("message");
    if (activeTab === "escrow") {
      return (
        typeLower.includes("escrow") ||
        typeLower.includes("funds") ||
        typeLower.includes("withdrawal") ||
        typeLower.includes("payout") ||
        typeLower.includes("recall")
      );
    }
    if (activeTab === "orders") {
      return (
        typeLower.includes("order") ||
        typeLower.includes("payment") ||
        typeLower.includes("delivery")
      );
    }
    return true;
  });

  return (
    <div className="max-w-4xl mx-auto w-full px-4 py-6 pb-28 sm:px-6 sm:py-10 sm:pb-10 lg:px-8 space-y-5 sm:space-y-8">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-pitch-border/60 pb-6">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text text-xs font-semibold mb-2">
            <Bell className="w-3.5 h-3.5" />
            <span>Activity &amp; Escrow Alerts</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-sx-ink font-display">Notifications Center</h1>
          <p className="text-xs sm:text-sm text-sx-muted mt-1">
            Real-time alerts for M-Pesa escrow transfers, buyer/seller messages, and security bulletins.
          </p>
        </div>

        {/* Global Actions */}
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
          <Button
            variant="secondary"
            size="sm"
            onClick={fetchNotifications}
            disabled={loading}
            className="flex-1 text-xs sm:flex-none"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>

          {unreadCount > 0 && (
            <Button
              variant="gold"
              size="sm"
              onClick={handleMarkAllRead}
              disabled={actionLoading}
              className="flex-1 text-xs font-semibold shadow-md sm:flex-none"
            >
              <CheckCheck className="w-3.5 h-3.5 mr-1.5" />
              Mark all read ({unreadCount})
            </Button>
          )}

          {notifications.some((n) => n.is_read) && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleClearRead}
              disabled={actionLoading}
              className="flex-1 text-xs text-sx-muted hover:text-sx-ink sm:flex-none"
            >
              <Trash2 className="w-3.5 h-3.5 mr-1.5" />
              Clear read
            </Button>
          )}
        </div>
      </div>

      {/* Guest Guidance Banner if unauthenticated */}
      {!isAuthenticated && !authLoading && (
        <div className="p-5 rounded-2xl bg-sx-amber-tint border border-sx-amber-border flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-sx-amber-tint border border-sx-amber-border flex items-center justify-center text-sx-amber-text shrink-0 mt-0.5">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-sx-amber-text">
                Log in to View Your Personalized Account Notifications
              </h3>
              <p className="text-xs text-sx-ink-soft mt-0.5">
                Sign in to track real-time M-Pesa escrow confirmations, buyer messages, and order deliveries.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/login?redirect=/notifications"
              className="inline-flex items-center justify-center min-h-9 px-4 rounded-full bg-sx-contrast text-sx-contrast-fg text-xs font-semibold"
            >
              Log In
            </Link>
            <Link
              href="/register?redirect=/notifications"
              className="inline-flex items-center justify-center min-h-9 px-4 rounded-full bg-sx-green text-white text-xs font-semibold shadow-sm"
            >
              Create Account
            </Link>
          </div>
        </div>
      )}

      {/* Search and quick filters */}
      <label className="relative block">
        <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-sx-muted" />
        <input
          type="search"
          value={notificationSearch}
          onChange={(event) => setNotificationSearch(event.target.value)}
          placeholder="Search notifications, order IDs, or details..."
          aria-label="Search notifications"
          className="min-h-11 w-full rounded-xl border border-pitch-border bg-pitch-surface pl-10 pr-4 text-sm text-sx-ink placeholder:text-sx-muted outline-none transition focus:border-sx-green-border focus:ring-2 focus:ring-sx-green/20"
        />
      </label>

      <div className="flex items-center justify-between border-b border-pitch-border/80 pb-3 gap-2 overflow-x-auto">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab("all")}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              activeTab === "all"
                ? "bg-sx-green text-white shadow-sm"
                : "bg-pitch-surface text-sx-muted hover:text-sx-ink hover:bg-pitch-card"
            }`}
          >
            All ({notifications.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("unread")}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 ${
              activeTab === "unread"
                ? "bg-sx-green text-white shadow-sm"
                : "bg-pitch-surface text-sx-muted hover:text-sx-ink hover:bg-pitch-card"
            }`}
          >
            <span>Unread</span>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-sx-amber-tint text-sx-amber-text border border-sx-amber-border font-bold text-[10px]">
                {unreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("messages")}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              activeTab === "messages"
                ? "bg-sx-green text-white shadow-sm"
                : "bg-pitch-surface text-sx-muted hover:text-sx-ink hover:bg-pitch-card"
            }`}
          >
            Messages
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("escrow")}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              activeTab === "escrow"
                ? "bg-sx-green text-white shadow-sm"
                : "bg-pitch-surface text-sx-muted hover:text-sx-ink hover:bg-pitch-card"
            }`}
          >
            Escrow & Payouts
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("orders")}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              activeTab === "orders"
                ? "bg-sx-green text-white shadow-sm"
                : "bg-pitch-surface text-sx-muted hover:text-sx-ink hover:bg-pitch-card"
            }`}
          >
            Orders & Purchases
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 text-xs text-sx-green-text font-medium bg-sx-green-tint border border-sx-green-border px-3 py-1 rounded-full">
          <Shield className="w-3.5 h-3.5" />
          <span>M-Pesa Escrow Ledger Synced</span>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-xl bg-sx-red-tint border border-sx-red-border px-4 py-3 flex items-center justify-between gap-3 text-xs text-sx-red-text"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </span>
          <button
            type="button"
            onClick={() => setActionError("")}
            className="p-1 rounded hover:bg-sx-stone text-sx-red-text"
            aria-label="Dismiss notification error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Notifications List */}
      {loading || authLoading ? (
        <div className="py-20 flex flex-col items-center justify-center space-y-3">
          <Loader2 className="w-8 h-8 text-sx-green-text animate-spin" />
          <p className="text-xs text-sx-muted">Loading your notification activity...</p>
        </div>
      ) : !isAuthenticated ? null : loadError ? (
        <div className="rounded-2xl bg-sx-red-tint border border-sx-red-border p-6 text-center space-y-3">
          <AlertCircle className="w-7 h-7 text-sx-red-text mx-auto" />
          <p className="text-sm font-bold text-sx-ink">{loadError}</p>
          <Button variant="secondary" size="sm" onClick={fetchNotifications}>
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            Retry
          </Button>
        </div>
      ) : filteredNotifications.length > 0 ? (
        <div className="space-y-3">
          {filteredNotifications.map((item) => {
            const badge = getNotificationBadge(item.type);

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => handleOpenNotification(item)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleOpenNotification(item);
                  }
                }}
                className={`p-4 sm:p-5 rounded-2xl border transition duration-200 cursor-pointer focus:outline-none focus:ring-2 focus:ring-sx-green/30 flex flex-col sm:flex-row items-start justify-between gap-4 ${
                  !item.is_read
                    ? "bg-pitch-surface border-sx-amber-border shadow-raised hover:border-amber-400"
                    : "bg-pitch-surface border-pitch-border hover:border-sx-border-strong"
                }`}
              >
                <div className="flex items-start gap-4 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-pitch-card border border-pitch-border flex items-center justify-center shrink-0 mt-0.5 shadow-md">
                    {badge.icon}
                  </div>

                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider ${badge.color}`}>
                        {badge.label}
                      </span>

                      {!item.is_read && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sx-amber-text">
                          <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                          New
                        </span>
                      )}

                      <span className="text-[11px] text-sx-muted flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatRelativeTime(item.created_at)}
                      </span>
                    </div>

                    <h3 className="text-sm font-bold text-sx-ink leading-snug">
                      {item.title}
                    </h3>

                    <p className="text-xs text-sx-ink-soft leading-relaxed whitespace-pre-line line-clamp-2">
                      {item.message}
                    </p>
                  </div>
                </div>

                {/* Right Action Buttons */}
                <div className="flex items-center gap-2 self-end sm:self-center shrink-0 pt-2 sm:pt-0">
                  <Button
                    type="button"
                    variant="gold"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenNotification(item);
                    }}
                    className="text-xs font-semibold shadow-sm"
                  >
                    <span>{getActionLabel(item)}</span>
                    <ArrowRight className="w-3 h-3 ml-1" />
                  </Button>

                  <button
                    type="button"
                    onClick={(e) => handleDeleteOne(item.id, e)}
                    className="p-2 rounded-xl text-sx-muted hover:text-sx-red-text hover:bg-sx-red-tint transition-colors"
                    title="Delete notification"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Empty State */
        <div className="bg-pitch-surface border border-pitch-border rounded-2xl p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-pitch-card border border-pitch-border flex items-center justify-center text-sx-muted mx-auto">
            <Inbox className="w-7 h-7 stroke-[1.5]" />
          </div>
          <div>
            <h3 className="text-base font-bold text-sx-ink">No notifications found</h3>
            <p className="text-xs text-sx-muted max-w-sm mx-auto mt-1">
              {activeTab === "unread"
                ? "You're all caught up! There are no unread notifications right now."
                : "You have no activity records under this filter yet. When an escrow trade executes or an order is created, updates will appear here."}
            </p>
          </div>

          <div className="flex items-center justify-center gap-3 pt-2">
            <Link href="/browse">
              <Button variant="primary" size="sm" className="font-semibold text-xs">
                Browse Accounts
              </Button>
            </Link>
            <Link href="/seller/create-listing">
              <Button variant="secondary" size="sm" className="text-xs">
                Sell an Account
              </Button>
            </Link>
          </div>
        </div>
      )}

      {/* FULL NOTIFICATION READER MODAL */}
      {readingNotification && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="notification-reader-title"
          onClick={() => setReadingNotification(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-pitch-surface border border-pitch-border rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-2xl space-y-5 animate-in zoom-in-95"
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 border-b border-pitch-border/60 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-pitch-card border border-pitch-border flex items-center justify-center shrink-0 shadow-inner">
                  {getNotificationBadge(readingNotification.type).icon}
                </div>
                <div>
                  <span
                    className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider mb-1 ${
                      getNotificationBadge(readingNotification.type).color
                    }`}
                  >
                    {getNotificationBadge(readingNotification.type).label}
                  </span>
                  <div className="flex items-center gap-1.5 text-xs text-sx-muted">
                    <Clock className="w-3 h-3" />
                    <span>{formatRelativeTime(readingNotification.created_at)}</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setReadingNotification(null)}
                className="p-2 rounded-xl text-sx-muted hover:text-sx-ink hover:bg-pitch-card transition-colors"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Notification Title & Full Body Message */}
            <div className="space-y-3">
              <h2 id="notification-reader-title" className="text-lg font-bold text-sx-ink font-display">
                {readingNotification.title}
              </h2>

              <div className="p-4 rounded-2xl bg-pitch-card/70 border border-pitch-border/80 text-sm text-sx-ink-soft leading-relaxed whitespace-pre-line font-sans">
                {readingNotification.message}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-end gap-3 border-t border-pitch-border/60">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setReadingNotification(null)}
                className="w-full sm:w-auto text-xs"
              >
                Close
              </Button>

              {readingNotification.action_url ? (
                <Button
                  type="button"
                  variant="gold"
                  size="md"
                  onClick={() => {
                    const dest = readingNotification.action_url!;
                    const normalizedDest = dest.startsWith("/seller/orders/")
                      ? dest.replace("/seller/orders/", "/orders/")
                      : dest === "/seller/orders" || dest === "/seller"
                      ? "/dashboard/seller"
                      : dest;
                    setReadingNotification(null);
                    router.push(normalizedDest);
                  }}
                  className="w-full sm:w-auto text-xs font-bold shadow-lg flex items-center justify-center gap-1.5"
                >
                  <span>{getActionLabel(readingNotification)}</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function NotificationsPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-4xl mx-auto w-full px-4 py-20 text-center space-y-3">
          <Loader2 className="w-8 h-8 text-sx-green-text animate-spin mx-auto" />
          <p className="text-xs text-sx-muted">Opening Notification Center...</p>
        </div>
      }
    >
      <NotificationsContent />
    </Suspense>
  );
}

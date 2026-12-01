"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { AdminActionInbox } from "@/components/admin/AdminActionInbox";
import { AdminAvailabilityPingsPanel } from "@/components/admin/AdminAvailabilityPingsPanel";
import { AdminAuditLogsTab } from "@/components/admin/AdminAuditLogsTab";
import { AdminBloggerStudio } from "@/components/admin/AdminBloggerStudio";
import { AdminDisputesTab } from "@/components/admin/AdminDisputesTab";
import {
  AdminListingsTab,
  type ListingStatusFilter,
} from "@/components/admin/AdminListingsTab";
import { AdminOrdersTab } from "@/components/admin/AdminOrdersTab";
import { AdminPaymentsTab } from "@/components/admin/AdminPaymentsTab";
import { AdminReportsTab } from "@/components/admin/AdminReportsTab";
import { AdminScammerTab } from "@/components/admin/AdminScammerTab";
import { AdminSupportCasesTab } from "@/components/admin/AdminSupportCasesTab";
import { AdminSettingsTab } from "@/components/admin/AdminSettingsTab";
import { AdminTournamentsTab } from "@/components/admin/AdminTournamentsTab";
import { AdminUsersTab } from "@/components/admin/AdminUsersTab";
import { AdminWhatsAppChannelQueue } from "@/components/admin/AdminWhatsAppChannelQueue";
import { AdminWithdrawalsTab } from "@/components/admin/AdminWithdrawalsTab";
import { useAuth } from "@/hooks/useAuth";
import { isSuperAdminEmail, isUserAdmin } from "@/lib/security/adminAuth";
import { formatWhatsAppPhone } from "@/lib/utils/phone";
import { NewsArticle } from "@/types/database";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Crown,
  PlusCircle,
  ShieldAlert,
  X,
  XCircle,
} from "lucide-react";

const VALID_TABS = new Set([
  "inbox",
  "listings",
  "availability",
  "tournaments",
  "orders",
  "withdrawals",
  "payments",
  "disputes",
  "support",
  "reports",
  "scammers",
  "users",
  "news",
  "whatsapp",
  "audit",
  "settings",
]);

type AdminTab =
  | "inbox"
  | "listings"
  | "availability"
  | "tournaments"
  | "orders"
  | "withdrawals"
  | "payments"
  | "disputes"
  | "support"
  | "reports"
  | "scammers"
  | "users"
  | "news"
  | "whatsapp"
  | "audit"
  | "settings";

function AdminControlCenterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, profile, isAuthenticated, loading: authLoading } = useAuth();
  const tabParam = searchParams.get("tab");

  const resolvedTab: AdminTab =
    tabParam && VALID_TABS.has(tabParam) ? (tabParam as AdminTab) : "inbox";

  const [activeTab, setActiveTab] = useState<AdminTab>(resolvedTab);

  useEffect(() => {
    setActiveTab(resolvedTab);
  }, [resolvedTab]);

  // Tab datasets (loaded lazily per active tab)
  const [listings, setListings] = useState<any[]>([]);
  const [disputes, setDisputes] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [articles, setArticles] = useState<NewsArticle[]>([]);
  const [newsLoadError, setNewsLoadError] = useState("");
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [b2cConfigured, setB2cConfigured] = useState(false);

  const [tabLoading, setTabLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Listings tab filters & modals
  const [listingSearch, setListingSearch] = useState("");
  const [listingStatusFilter, setListingStatusFilter] =
    useState<ListingStatusFilter>("pending_review");
  const [listingRejectTarget, setListingRejectTarget] = useState<any | null>(null);
  const [listingRejectReason, setListingRejectReason] = useState("");
  const [listingWhatsAppDraft, setListingWhatsAppDraft] = useState<{
    title: string;
    message: string;
    url: string | null;
  } | null>(null);
  const [copiedListingMessage, setCopiedListingMessage] = useState(false);
  const [takedownTarget, setTakedownTarget] = useState<any | null>(null);
  const [takedownReason, setTakedownReason] = useState("");

  // Disputes tab filters & zoom
  const [disputeFilter, setDisputeFilter] = useState<"all" | "open" | "resolved">("open");
  const [resolvingDisputeId, setResolvingDisputeId] = useState<string | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState("");
  const [adminZoomImage, setAdminZoomImage] = useState<string | null>(null);
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);

  // Users search
  const [userSearch, setUserSearch] = useState("");

  const isSuperAdmin = !profile?.is_suspended && isSuperAdminEmail(user?.email);
  const isAdmin = isUserAdmin(user?.email, profile?.role, profile?.is_suspended);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push("/login?redirect=/admin");
    }
  }, [authLoading, isAuthenticated, router]);

  const emitRefresh = () => {
    window.dispatchEvent(new CustomEvent("efm:admin-refresh"));
  };

  const loadListings = useCallback(async () => {
    setTabLoading(true);
    try {
      const res = await fetch("/api/admin/listings", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setListings(data.listings || []);
      }
    } finally {
      setTabLoading(false);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setTabLoading(true);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setUsers(data.users || []);
      }
    } finally {
      setTabLoading(false);
    }
  }, []);

  const loadNews = useCallback(async () => {
    setTabLoading(true);
    try {
      const res = await fetch("/api/news?mode=staff", { cache: "no-store" });
      if (!res.ok) throw new Error("Editorial library is unavailable. Refresh before editing or publishing.");
      const data = await res.json();
      if (!Array.isArray(data.articles)) throw new Error("Editorial library response was incomplete.");
      setArticles(data.articles);
      setNewsLoadError("");
    } catch (err) {
      setNewsLoadError(err instanceof Error ? err.message : "Could not load the editorial library.");
    } finally {
      setTabLoading(false);
    }
  }, []);

  const loadWithdrawals = useCallback(async () => {
    setTabLoading(true);
    try {
      const res = await fetch("/api/admin/withdrawals", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setWithdrawals(data.withdrawals || []);
        setB2cConfigured(Boolean(data.b2cConfigured));
      }
    } finally {
      setTabLoading(false);
    }
  }, []);

  const loadDisputes = useCallback(async () => {
    setTabLoading(true);
    try {
      const res = await fetch("/api/admin/disputes", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setDisputes(data.disputes || []);
      }
    } finally {
      setTabLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    setFeedback(null);
    if (activeTab === "listings") void loadListings();
    else if (activeTab === "users") void loadUsers();
    else if (activeTab === "news") void loadNews();
    else if (activeTab === "withdrawals") void loadWithdrawals();
    else if (activeTab === "disputes") void loadDisputes();
  }, [activeTab, isAdmin, loadDisputes, loadListings, loadNews, loadUsers, loadWithdrawals]);

  // Realtime sync ONLY when actively viewing withdrawals
  useEffect(() => {
    if (!isAdmin || activeTab !== "withdrawals") return;

    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadWithdrawals();
      }
    }, 15000);

    let supabaseClient: any = null;
    let channel: any = null;
    try {
      import("@/lib/supabase/client").then(({ createClient }) => {
        supabaseClient = createClient();
        channel = supabaseClient
          .channel(`admin:seller_withdrawals:${Math.random().toString(36).slice(2, 6)}`)
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "seller_withdrawals" },
            () => {
              void loadWithdrawals();
              emitRefresh();
            }
          )
          .subscribe();
      });
    } catch {
      // non-blocking
    }

    return () => {
      clearInterval(interval);
      if (channel && supabaseClient) {
        supabaseClient.removeChannel(channel).catch(() => {});
      }
    };
  }, [activeTab, isAdmin, loadWithdrawals]);

  const handleModerateListing = async (
    listingId: string,
    action: "take_down" | "reinstate" | "delete",
    reason?: string
  ) => {
    setActionLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/listings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId, action, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to moderate listing");

      setTakedownTarget(null);
      setTakedownReason("");
      await loadListings();
      emitRefresh();
      setFeedback({ type: "success", message: data.message || "Listing updated." });
    } catch (err: any) {
      setFeedback({ type: "error", message: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  const handleListingReviewDecision = async (listing: any, action: "approve" | "reject") => {
    const reason = listingRejectReason.trim();
    if (action === "reject" && reason.length < 10) {
      setFeedback({
        type: "error",
        message: "Enter a clear rejection reason of at least 10 characters.",
      });
      return;
    }

    setActionLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/listings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listingId: listing.id,
          action,
          reason: action === "reject" ? reason : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success !== true) {
        throw new Error(data.error || "Could not save the review decision.");
      }

      setListingRejectTarget(null);
      setListingRejectReason("");
      if (action === "reject") {
        const phone = formatWhatsAppPhone(listing.seller?.phone_number || "");
        setListingWhatsAppDraft({
          title: listing.title,
          message: data.whatsappMessage || "",
          url:
            phone && data.whatsappMessage
              ? `https://wa.me/${phone}?text=${encodeURIComponent(data.whatsappMessage)}`
              : null,
        });
        setCopiedListingMessage(false);
      } else {
        setListingWhatsAppDraft(null);
      }

      await loadListings();
      emitRefresh();
      const delivery = [
        data.notificationSent
          ? "in-app notification sent"
          : "in-app notification could not be saved",
        data.emailSent
          ? "email accepted by the mail provider"
          : "email could not be sent (check seller email and Resend setup)",
      ].join("; ");
      setFeedback({
        type: data.notificationSent || data.emailSent ? "success" : "error",
        message: `${
          action === "approve"
            ? "Listing approved and published"
            : "Listing rejected with your reason"
        }; ${delivery}.`,
      });
    } catch (err: any) {
      setFeedback({ type: "error", message: err.message || "Could not save the review decision." });
    } finally {
      setActionLoading(false);
    }
  };

  const copyListingWhatsAppMessage = async () => {
    if (!listingWhatsAppDraft?.message) return;
    try {
      await navigator.clipboard.writeText(listingWhatsAppDraft.message);
      setCopiedListingMessage(true);
    } catch {
      setFeedback({
        type: "error",
        message: "Clipboard access failed. Select and copy the WhatsApp message manually.",
      });
    }
  };

  const handleUserAction = async (
    targetUserId: string,
    action:
      | "grant_admin"
      | "dismiss_admin"
      | "ban_user"
      | "unban_user"
      | "verify_seller"
      | "unverify_seller",
    reason?: string
  ) => {
    setActionLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId, action, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to execute action");

      setFeedback({ type: "success", message: data.message });
      await loadUsers();
      emitRefresh();
    } catch (err: any) {
      setFeedback({ type: "error", message: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  const handleWithdrawalAction = async (
    withdrawalId: string,
    status: "processing" | "completed" | "rejected",
    failureReason?: string,
    manualReference?: string
  ) => {
    setActionLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/withdrawals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ withdrawalId, status, failureReason, manualReference }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update withdrawal status");

      setFeedback({ type: "success", message: data.message || `Withdrawal updated.` });
      await loadWithdrawals();
      emitRefresh();
    } catch (err: any) {
      setFeedback({ type: "error", message: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  const handleCopyPhone = (phone: string) => {
    navigator.clipboard?.writeText(phone).catch(() => {});
    setCopiedPhone(phone);
    setTimeout(() => setCopiedPhone(null), 2000);
  };

  const handleResolveDispute = async (
    disputeId: string,
    orderId: string,
    action: "release_to_seller" | "refund_buyer" | "dismiss",
    notes: string
  ) => {
    if (!notes || notes.trim().length < 3) {
      setFeedback({
        type: "error",
        message: "Provide arbitration rationale notes (at least 3 characters).",
      });
      return;
    }
    setActionLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/disputes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ disputeId, orderId, action, notes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to arbitrate dispute");
      setFeedback({
        type: "success",
        message: data.message || "Dispute ruling executed successfully!",
      });
      setResolvingDisputeId(null);
      setResolutionNotes("");
      await loadDisputes();
      emitRefresh();
    } catch (err: any) {
      setFeedback({ type: "error", message: err.message || "Arbitration error" });
    } finally {
      setActionLoading(false);
    }
  };

  if (authLoading) {
    return (
      <div className="py-24 text-center space-y-3">
        <div className="w-8 h-8 rounded-full border-2 border-sx-green border-t-transparent animate-spin mx-auto" />
        <p className="text-xs text-sx-muted">Verifying administrative credentials...</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto my-20 p-8 rounded-3xl bg-sx-card border border-sx-red-border text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-sx-red-tint border border-sx-red-border flex items-center justify-center text-sx-red-text mx-auto">
          <ShieldAlert className="w-7 h-7" />
        </div>
        <h1 className="text-xl font-bold text-sx-ink">Administrative Access Restricted</h1>
        <p className="text-xs text-sx-muted leading-relaxed">
          This portal is reserved strictly for verified eFootballMarket Kenya administrators and escrow moderators.
        </p>
        <Link href="/">
          <Button variant="secondary" size="sm" className="w-full mt-2">
            Return to Marketplace Home
          </Button>
        </Link>
      </div>
    );
  }

  const pendingListings = listings.filter((l) => l.status === "pending_review" && !l.deleted_at);
  const pendingReviewCount = pendingListings.length;
  const filteredListings = listings.filter((l) => {
    const isDeleted = Boolean(l.deleted_at);
    const matchesStatus =
      (listingStatusFilter === "deleted" && isDeleted) ||
      (listingStatusFilter === "pending_review" && !isDeleted && l.status === "pending_review") ||
      (listingStatusFilter === "published" &&
        !isDeleted &&
        ["published", "active"].includes(l.status)) ||
      (listingStatusFilter === "other" &&
        !isDeleted &&
        !["pending_review", "published", "active"].includes(l.status)) ||
      (listingStatusFilter === "all" && !isDeleted);

    if (!matchesStatus) return false;
    if (!listingSearch.trim()) return true;
    const q = listingSearch.toLowerCase();
    return (
      l.title?.toLowerCase().includes(q) ||
      l.seller?.username?.toLowerCase().includes(q) ||
      l.platform?.toLowerCase().includes(q)
    );
  });

  const filteredUsers = users.filter((u) => {
    if (!userSearch.trim()) return true;
    const q = userSearch.toLowerCase();
    return (
      u.username?.toLowerCase().includes(q) ||
      u.email?.toLowerCase().includes(q) ||
      u.phone_number?.toLowerCase().includes(q)
    );
  });

  const pendingWithdrawalsCount = withdrawals.filter((w) =>
    ["pending", "processing"].includes(w.status)
  ).length;

  const openDisputesCount = disputes.filter((d) =>
    ["open", "under_review"].includes(d.status)
  ).length;
  const filteredDisputes = disputes.filter((d) => {
    const open = ["open", "under_review"].includes(d.status);
    if (disputeFilter === "open") return open;
    if (disputeFilter === "resolved") return !open;
    return true;
  });

  return (
    <div className="w-full space-y-6">
      {/* Compact Admin Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sx-border pb-5">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text text-[11px] font-bold mb-1.5">
            <Crown className="w-3.5 h-3.5" />
            <span>
              {isSuperAdmin ? "Primary Super Administrator" : "Platform Administrator"}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-sx-ink font-display">
            Admin Console
          </h1>
          <p className="mt-0.5 text-xs text-sx-muted">
            Signed in as{" "}
            <strong className="text-sx-ink-soft font-mono">{user?.email || "Administrator"}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/admin?tab=inbox">
            <Button type="button" variant="outline" size="sm">
              Action Inbox
            </Button>
          </Link>
          <Link href="/seller/create-listing">
            <Button type="button" variant="primary" size="sm">
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Direct Post</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`p-4 rounded-2xl border text-xs flex items-center justify-between gap-3 ${
            feedback.type === "success"
              ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
              : "bg-sx-red-tint border-sx-red-border text-sx-red-text"
          }`}
        >
          <div className="flex items-center gap-2 flex-wrap">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-sx-muted hover:text-sx-ink"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Lazy Console Views */}
      {activeTab === "inbox" && <AdminActionInbox />}

      {activeTab === "listings" && (
        tabLoading && listings.length === 0 ? (
          <div className="p-10 text-center text-xs text-sx-muted">Loading squad listings...</div>
        ) : (
          <AdminListingsTab
            listings={listings}
            pendingListings={pendingListings}
            pendingReviewCount={pendingReviewCount}
            filteredListings={filteredListings}
            listingSearch={listingSearch}
            onChangeSearch={setListingSearch}
            listingStatusFilter={listingStatusFilter}
            onChangeStatusFilter={setListingStatusFilter}
            listingWhatsAppDraft={listingWhatsAppDraft}
            copiedListingMessage={copiedListingMessage}
            onCopyListingWhatsAppMessage={() => void copyListingWhatsAppMessage()}
            actionLoading={actionLoading}
            onReviewDecision={(l, decision) => void handleListingReviewDecision(l, decision)}
            onOpenRejectModal={(l) => {
              setListingRejectTarget(l);
              setListingRejectReason("");
            }}
            onOpenTakedownModal={setTakedownTarget}
            onModerateListing={(id, action, reason) =>
              void handleModerateListing(id, action, reason)
            }
          />
        )
      )}

      {activeTab === "availability" && <AdminAvailabilityPingsPanel />}

      {activeTab === "tournaments" && <AdminTournamentsTab onFeedback={setFeedback} />}

      {activeTab === "orders" && <AdminOrdersTab onFeedback={setFeedback} />}

      {activeTab === "withdrawals" && (
        tabLoading && withdrawals.length === 0 ? (
          <div className="p-10 text-center text-xs text-sx-muted">Loading payout queue...</div>
        ) : (
          <AdminWithdrawalsTab
            withdrawals={withdrawals}
            pendingWithdrawalsCount={pendingWithdrawalsCount}
            b2cConfigured={b2cConfigured}
            actionLoading={actionLoading}
            onWithdrawalAction={(id, status, reason, ref) =>
              void handleWithdrawalAction(id, status, reason, ref)
            }
            onReload={() => void loadWithdrawals()}
          />
        )
      )}

      {activeTab === "payments" && <AdminPaymentsTab onFeedback={setFeedback} />}

      {activeTab === "disputes" && (
        tabLoading && disputes.length === 0 ? (
          <div className="p-10 text-center text-xs text-sx-muted">Loading dispute cases...</div>
        ) : (
          <AdminDisputesTab
            disputes={disputes}
            filteredDisputes={filteredDisputes}
            openDisputesCount={openDisputesCount}
            disputeFilter={disputeFilter}
            onChangeFilter={setDisputeFilter}
            resolvingDisputeId={resolvingDisputeId}
            resolutionNotes={resolutionNotes}
            onChangeResolutionNotes={(id, notes) => {
              setResolvingDisputeId(id);
              setResolutionNotes(notes);
            }}
            copiedPhone={copiedPhone}
            onCopyPhone={handleCopyPhone}
            onZoomImage={setAdminZoomImage}
            actionLoading={actionLoading}
            onResolveDispute={(dId, oId, ruling, notes) =>
              void handleResolveDispute(dId, oId, ruling, notes)
            }
          />
        )
      )}

      {activeTab === "support" && <AdminSupportCasesTab />}

      {activeTab === "reports" && <AdminReportsTab onFeedback={setFeedback} />}

      {activeTab === "scammers" && <AdminScammerTab onFeedback={setFeedback} />}

      {activeTab === "users" && (
        tabLoading && users.length === 0 ? (
          <div className="p-10 text-center text-xs text-sx-muted">Loading user directory...</div>
        ) : (
          <AdminUsersTab
            filteredUsers={filteredUsers}
            userSearch={userSearch}
            onChangeSearch={setUserSearch}
            isSuperAdmin={isSuperAdmin}
            actionLoading={actionLoading}
            onUserAction={(id, action, reason) => void handleUserAction(id, action, reason)}
          />
        )
      )}

      {activeTab === "news" && (newsLoadError ? (
        <div role="alert" className="rounded-xl border border-sx-red-border bg-sx-red-tint p-5 text-sm text-sx-red-text">
          {newsLoadError} <button type="button" onClick={() => void loadNews()} className="ml-2 font-bold underline">Retry</button>
        </div>
      ) : tabLoading ? (
        <p className="p-6 text-sm text-sx-muted">Loading the editorial library…</p>
      ) : (
        <AdminBloggerStudio articles={articles} onRefresh={() => void loadNews()} onFeedback={setFeedback} />
      ))}

      {activeTab === "whatsapp" && <AdminWhatsAppChannelQueue />}

      {activeTab === "audit" && <AdminAuditLogsTab onFeedback={setFeedback} />}

      {activeTab === "settings" && <AdminSettingsTab onFeedback={setFeedback} />}

      {/* Modal: Reject pending listing with seller-actionable reason */}
      {listingRejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="relative w-full max-w-lg bg-sx-card border border-sx-border rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sx-red-text">
                <XCircle className="w-5 h-5" />
                <h3 className="text-base font-bold text-sx-ink">
                  Reject listing with clear feedback
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setListingRejectTarget(null)}
                className="text-sx-muted hover:text-sx-ink"
                aria-label="Close rejection form"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-sx-ink-soft">
              <strong className="text-sx-ink">{listingRejectTarget.title}</strong> will be archived off the marketplace. Your reason is sent by notification and email, with a prefilled WhatsApp draft.
            </p>
            <div className="space-y-1.5">
              <label
                htmlFor="listing-rejection-reason"
                className="block text-xs font-semibold text-sx-ink-soft"
              >
                Reason seller can act on (required)
              </label>
              <textarea
                id="listing-rejection-reason"
                value={listingRejectReason}
                onChange={(e) => setListingRejectReason(e.target.value)}
                placeholder="Explain clearly what needs fixing..."
                rows={4}
                maxLength={1000}
                className="w-full rounded-xl bg-sx-canvas border border-sx-border p-3 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-red"
              />
              <p className="text-[11px] text-sx-muted">
                {listingRejectReason.trim().length}/1000 characters · at least 10 required
              </p>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setListingRejectTarget(null)}
                className="text-xs"
              >
                Keep in review
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => void handleListingReviewDecision(listingRejectTarget, "reject")}
                disabled={actionLoading || listingRejectReason.trim().length < 10}
                isLoading={actionLoading}
                className="text-xs font-bold"
              >
                Reject &amp; notify seller
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Takedown Listing with Reason */}
      {takedownTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="relative w-full max-w-md bg-sx-card border border-sx-border rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sx-red-text">
                <Ban className="w-5 h-5" />
                <h3 className="text-base font-bold text-sx-ink">Bring Down Listing</h3>
              </div>
              <button
                type="button"
                onClick={() => setTakedownTarget(null)}
                className="text-sx-muted hover:text-sx-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-sx-ink-soft">
              Taking down <strong className="text-sx-ink">&quot;{takedownTarget.title}&quot;</strong> alerts the seller with your explanation.
            </p>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-sx-ink-soft">
                Violation Explanation (Sent to Seller)
              </label>
              <textarea
                value={takedownReason}
                onChange={(e) => setTakedownReason(e.target.value)}
                placeholder="e.g. Inaccurate player card proof or suspected circumvention."
                rows={3}
                className="w-full rounded-xl bg-sx-canvas border border-sx-border p-3 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-red"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setTakedownTarget(null)}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() =>
                  void handleModerateListing(takedownTarget.id, "take_down", takedownReason)
                }
                isLoading={actionLoading}
                className="text-xs font-bold"
              >
                Confirm Takedown
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Zoom Modal for Dispute Evidence */}
      {adminZoomImage && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setAdminZoomImage(null)}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between pb-3 text-white">
              <span className="text-xs font-bold">Dispute Evidence Inspection</span>
              <div className="flex items-center gap-3">
                <a
                  href={adminZoomImage}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs underline"
                >
                  Open Original
                </a>
                <button
                  type="button"
                  onClick={() => setAdminZoomImage(null)}
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={adminZoomImage}
              alt="Evidence high resolution"
              className="max-w-full max-h-[80vh] object-contain rounded-xl border border-sx-border"
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminControlCenterPage() {
  return (
    <Suspense
      fallback={
        <div className="py-24 text-center text-xs text-sx-muted">
          Loading Admin Console...
        </div>
      }
    >
      <AdminControlCenterContent />
    </Suspense>
  );
}

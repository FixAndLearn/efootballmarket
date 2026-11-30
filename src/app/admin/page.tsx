"use client";

import { Button } from "@/components/ui/Button";
import { AdminBloggerStudio } from "@/components/admin/AdminBloggerStudio";
import { AdminDisputesTab } from "@/components/admin/AdminDisputesTab";
import { AdminListingsTab } from "@/components/admin/AdminListingsTab";
import { AdminPaymentsTab } from "@/components/admin/AdminPaymentsTab";
import { AdminWithdrawalsTab } from "@/components/admin/AdminWithdrawalsTab";
import { AdminReportsTab } from "@/components/admin/AdminReportsTab";
import { AdminScammerTab } from "@/components/admin/AdminScammerTab";
import { AdminUsersTab } from "@/components/admin/AdminUsersTab";
import { AdminWhatsAppChannelQueue } from "@/components/admin/AdminWhatsAppChannelQueue";
import { useAuth } from "@/hooks/useAuth";
import { isSuperAdminEmail, isUserAdmin } from "@/lib/security/adminAuth";
import { formatCurrency } from "@/lib/utils";
import { formatWhatsAppPhone } from "@/lib/utils/phone";
import { NewsArticle, NewsCategory } from "@/types/database";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Crown,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  X,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useCallback, Suspense } from "react";

function AdminControlCenterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, profile, isAuthenticated, loading: authLoading } = useAuth();
  const tabParam = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState<"listings" | "disputes" | "users" | "news" | "withdrawals" | "payments" | "reports" | "scammers" | "whatsapp">(
    ["listings", "disputes", "users", "withdrawals", "news", "payments", "reports", "scammers", "whatsapp"].includes(tabParam || "")
      ? (tabParam as any)
      : "listings"
  );

  // Synchronize active tab whenever URL ?tab= updates from sidebar clicks
  useEffect(() => {
    if (tabParam && ["listings", "disputes", "users", "withdrawals", "news", "payments", "reports", "scammers", "whatsapp"].includes(tabParam)) {
      setActiveTab(tabParam as any);
    }
  }, [tabParam]);

  const switchTab = (tab: "listings" | "disputes" | "users" | "news" | "withdrawals" | "payments" | "reports" | "scammers" | "whatsapp") => {
    setActiveTab(tab);
    router.push(`/admin?tab=${tab}`, { scroll: false });
  };

  // Data states
  const [listings, setListings] = useState<any[]>([]);
  const [disputes, setDisputes] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [articles, setArticles] = useState<NewsArticle[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Dispute Arbitration State
  const [disputeFilter, setDisputeFilter] = useState<"all" | "open" | "resolved">("open");
  const [resolvingDisputeId, setResolvingDisputeId] = useState<string | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState("");
  const [adminZoomImage, setAdminZoomImage] = useState<string | null>(null);

  // Search filters
  const [listingSearch, setListingSearch] = useState("");
  const [listingStatusFilter, setListingStatusFilter] = useState<"pending_review" | "all" | "published" | "other">("pending_review");
  const [listingRejectTarget, setListingRejectTarget] = useState<any | null>(null);
  const [listingRejectReason, setListingRejectReason] = useState("");
  const [listingWhatsAppDraft, setListingWhatsAppDraft] = useState<{ title: string; message: string; url: string | null } | null>(null);
  const [copiedListingMessage, setCopiedListingMessage] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);

  // Post News Form state
  const [newsTitle, setNewsTitle] = useState("");
  const [newsCategory, setNewsCategory] = useState<NewsCategory>("scammer_alert");
  const [newsSummary, setNewsSummary] = useState("");
  const [newsContent, setNewsContent] = useState("");
  const [newsCoverImage, setNewsCoverImage] = useState("");
  const [broadcastNotif, setBroadcastNotif] = useState(true);

  // Modal for Takedown Reason
  const [takedownTarget, setTakedownTarget] = useState<any | null>(null);
  const [takedownReason, setTakedownReason] = useState("");

  // Modal for Withdrawal Rejection
  const [rejectModalTarget, setRejectModalTarget] = useState<any | null>(null);
  const [rejectModalReason, setRejectModalReason] = useState("");

  const isSuperAdmin = !profile?.is_suspended && isSuperAdminEmail(user?.email);
  const isAdmin = isUserAdmin(user?.email, profile?.role, profile?.is_suspended);

  // Auth gate check
  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push("/login?redirect=/admin");
    }
  }, [authLoading, isAuthenticated, router]);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setFeedback(null);

    try {
      // 1. Load Listings
      const listingsRes = await fetch("/api/admin/listings");
      if (listingsRes.ok) {
        const data = await listingsRes.json();
        setListings(data.listings || []);
      }

      // 2. Load Users
      const usersRes = await fetch("/api/admin/users");
      if (usersRes.ok) {
        const data = await usersRes.json();
        setUsers(data.users || []);
      }

      // 3. Load News Articles
      const newsRes = await fetch("/api/news");
      if (newsRes.ok) {
        const data = await newsRes.json();
        setArticles(data.articles || []);
      }

      // 4. Load Withdrawals
      const withdrawalsRes = await fetch("/api/admin/withdrawals");
      if (withdrawalsRes.ok) {
        const data = await withdrawalsRes.json();
        setWithdrawals(data.withdrawals || []);
      } else {
        const err = await withdrawalsRes.json().catch(() => ({}));
        console.warn("Withdrawals fetch note:", err);
      }

      // 5. Load Disputes
      const disputesRes = await fetch("/api/admin/disputes");
      if (disputesRes.ok) {
        const data = await disputesRes.json();
        setDisputes(data.disputes || []);
      }
    } catch (err: any) {
      console.warn("Error loading admin data:", err);
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  const reloadWithdrawals = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/withdrawals");
      if (res.ok) {
        const data = await res.json();
        setWithdrawals(data.withdrawals || []);
      }
    } catch {
      // non-blocking
    }
  }, []);

  // Realtime withdrawal updates & polling
  useEffect(() => {
    if (!isAdmin) return;

    // Fast 6s background poll when viewing withdrawals
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        reloadWithdrawals();
      }
    }, 6000);

    // Supabase Realtime WebSocket listener for instant push
    let supabaseClient: any = null;
    let channel: any = null;

    try {
      import("@/lib/supabase/client").then(({ createClient }) => {
        supabaseClient = createClient();
        channel = supabaseClient
          .channel(`admin:seller_withdrawals:${Math.random().toString(36).slice(2, 6)}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "seller_withdrawals",
            },
            () => {
              reloadWithdrawals();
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
  }, [isAdmin, reloadWithdrawals]);

  useEffect(() => {
    if (isAdmin) {
      loadAdminData();
    }
  }, [isAdmin, loadAdminData]);

  const handleModerateListing = async (listingId: string, action: "take_down" | "reinstate", reason?: string) => {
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
      await loadAdminData();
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
      setFeedback({ type: "error", message: "Enter a clear rejection reason of at least 10 characters." });
      return;
    }

    setActionLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/listings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId: listing.id, action, reason: action === "reject" ? reason : undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success !== true) throw new Error(data.error || "Could not save the review decision.");

      setListingRejectTarget(null);
      setListingRejectReason("");
      if (action === "reject") {
        const phone = formatWhatsAppPhone(listing.seller?.phone_number || "");
        setListingWhatsAppDraft({
          title: listing.title,
          message: data.whatsappMessage || "",
          url: phone && data.whatsappMessage
            ? `https://wa.me/${phone}?text=${encodeURIComponent(data.whatsappMessage)}`
            : null,
        });
        setCopiedListingMessage(false);
      } else {
        setListingWhatsAppDraft(null);
      }

      await loadAdminData();
      const delivery = [
        data.notificationSent ? "in-app notification sent" : "in-app notification could not be saved",
        data.emailSent ? "email accepted by the mail provider" : "email could not be sent (check seller email and Resend setup)",
      ].join("; ");
      setFeedback({
        type: data.notificationSent || data.emailSent ? "success" : "error",
        message: `${action === "approve" ? "Listing approved and published" : "Listing rejected with your reason"}; ${delivery}.`,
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
      setFeedback({ type: "error", message: "Clipboard access failed. Select and copy the WhatsApp message manually." });
    }
  };

  // Handle User Privilege / Ban Actions
  const handleUserAction = async (
    targetUserId: string,
    action:
      | "grant_admin"
      | "dismiss_admin"
      | "ban_user"
      | "unban_user"
      | "verify_seller"
      | "unverify_seller"
  ) => {
    setActionLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId, action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to execute action");

      setFeedback({ type: "success", message: data.message });
      loadAdminData();
    } catch (err: any) {
      setFeedback({ type: "error", message: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  // Handle Create News
  const handleCreateNews = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/news", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newsTitle,
          category: newsCategory,
          summary: newsSummary,
          content: newsContent,
          cover_image_url: newsCoverImage || undefined,
          broadcastNotification: broadcastNotif,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to publish news bulletin");

      setFeedback({
        type: "success",
        message: "Bulletin published successfully and alerts broadcasted!",
      });

      // Reset form
      setNewsTitle("");
      setNewsSummary("");
      setNewsContent("");
      setNewsCoverImage("");
      loadAdminData();
    } catch (err: any) {
      setFeedback({ type: "error", message: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  // Handle Delete News
  const handleDeleteNews = async (id: string) => {
    if (!confirm("Are you sure you want to delete this bulletin?")) return;
    try {
      const res = await fetch(`/api/news?id=${id}`, { method: "DELETE" });
      if (res.ok) {
        setFeedback({ type: "success", message: "Article removed." });
        loadAdminData();
      }
    } catch (err: any) {
      setFeedback({ type: "error", message: err.message });
    }
  };

  // Handle Withdrawal Approval / Rejection
  const handleWithdrawalAction = async (
    withdrawalId: string,
    status: "completed" | "rejected",
    failureReason?: string
  ) => {
    setActionLoading(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/withdrawals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ withdrawalId, status, failureReason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update withdrawal status");

      setFeedback({
        type: "success",
        message: data.message || `Withdrawal marked as ${status}.`,
      });
      setRejectModalTarget(null);
      setRejectModalReason("");
      loadAdminData();
    } catch (err: any) {
      setFeedback({ type: "error", message: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  const handleCopyPhone = (phone: string) => {
    navigator.clipboard.writeText(phone);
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
      alert("Please provide arbitration rationale notes before submitting a ruling.");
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
      setFeedback({ type: "success", message: data.message || "Dispute ruling executed successfully!" });
      setResolvingDisputeId(null);
      setResolutionNotes("");
      loadAdminData();
    } catch (err: any) {
      setFeedback({ type: "error", message: err.message || "Arbitration error" });
    } finally {
      setActionLoading(false);
    }
  };


  if (authLoading) {
    return (
      <div className="py-24 text-center space-y-3">
        <div className="w-8 h-8 rounded-full border-2 border-brand-400 border-t-transparent animate-spin mx-auto" />
        <p className="text-xs text-sx-muted">Verifying administrative credentials...</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto my-20 p-8 rounded-3xl bg-pitch-surface border border-sx-red-border text-center space-y-4 shadow-2xl">
        <div className="w-14 h-14 rounded-2xl bg-sx-red-tint border border-sx-red-border flex items-center justify-center text-sx-red-text mx-auto">
          <ShieldAlert className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold text-sx-ink">Administrative Access Restricted</h2>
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

  const pendingListings = listings.filter((l) => l.status === "pending_review");
  const pendingReviewCount = pendingListings.length;
  const filteredListings = listings.filter((l) => {
    const matchesStatus = listingStatusFilter === "all"
      || (listingStatusFilter === "pending_review" && l.status === "pending_review")
      || (listingStatusFilter === "published" && ["published", "active"].includes(l.status))
      || (listingStatusFilter === "other" && !["pending_review", "published", "active"].includes(l.status));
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

  const pendingWithdrawals = withdrawals.filter((w) => ["pending", "processing"].includes(w.status));
  const pendingWithdrawalsCount = pendingWithdrawals.length;
  const pendingWithdrawalsSum = pendingWithdrawals.reduce(
    (sum, w) => sum + Number(w.amount || 0),
    0
  );

  const openDisputesCount = disputes.filter((d) => d.status === "open").length;
  const filteredDisputes = disputes.filter((d) => {
    if (disputeFilter === "open") return d.status === "open";
    if (disputeFilter === "resolved") return d.status !== "open";
    return true;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 w-full">
      {/* Super Admin Top Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-pitch-border/80 pb-6 mb-8">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text text-xs font-bold mb-2">
            <Crown className="w-3.5 h-3.5 text-sx-amber-text" />
            <span>
              {isSuperAdmin
                ? "Primary Super Administrator Active"
                : "Platform Administrator Active"}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-sx-ink font-display">
            Admin Console
          </h1>
          <p className="mt-1 flex max-w-full flex-wrap items-center gap-x-1 text-[11px] text-sx-muted sm:text-xs">
            <span>Signed in as</span>
            <strong className="max-w-[70vw] truncate text-sx-ink-soft sm:max-w-none">{user?.email || "Platform Administrator"}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {pendingReviewCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setListingStatusFilter("pending_review");
                switchTab("listings");
              }}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-sx-amber-border bg-sx-amber-tint px-3 py-2 text-xs font-bold text-sx-amber-text transition hover:bg-sx-amber-tint/80"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Review queue <span className="rounded-full bg-sx-amber-text px-1.5 py-0.5 text-[10px] text-white">{pendingReviewCount}</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadAdminData}
            disabled={loading}
            className="inline-flex items-center justify-center px-4 py-2 rounded-xl text-xs font-semibold border border-sx-info-border text-sx-info-text hover:bg-sx-info-tint transition-colors disabled:opacity-50 cursor-pointer shadow-sm"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh Data
          </button>
          <Link href="/seller/create-listing">
            <button
              type="button"
              className="inline-flex items-center justify-center px-4 py-2 rounded-xl text-xs font-bold bg-yellow-500 hover:bg-yellow-400 text-slate-900 transition-colors shadow-md active:scale-95 cursor-pointer"
            >
              <PlusCircle className="w-3.5 h-3.5 mr-1.5" />
              Direct Post
            </button>
          </Link>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl border text-xs flex items-center justify-between gap-3 animate-in fade-in mb-8 ${
            feedback.type === "success"
              ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
              : "bg-sx-red-tint border-sx-red-border text-sx-red-text"
          }`}
        >
          <div className="flex items-center gap-2 flex-wrap">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-sx-green-text shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-sx-red-text shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-sx-muted hover:text-sx-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Key Metric Overview Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 mb-6 sm:mb-8">
        <button
          type="button"
          onClick={() => switchTab("users")}
          className="text-left p-3 sm:p-5 rounded-2xl bg-pitch-surface border border-pitch-border space-y-1.5 sm:space-y-2 shadow-sm hover:border-cyan-500/50 hover:bg-pitch-surface/80 transition cursor-pointer group"
        >
          <span className="text-[10px] sm:text-xs font-semibold text-sx-muted uppercase tracking-wider block group-hover:text-sx-ink-soft transition-colors">
            TOTAL ACCOUNTS
          </span>
          <p className="text-2xl sm:text-3xl font-black text-sx-ink font-display">{users.length}</p>
          <span className="text-[10px] sm:text-xs text-sx-muted block font-mono">
            Registered platform members
          </span>
        </button>

        <button
          type="button"
          onClick={() => switchTab("listings")}
          className="text-left p-3 sm:p-5 rounded-2xl bg-pitch-surface border border-pitch-border space-y-1.5 sm:space-y-2 shadow-sm hover:border-cyan-500/50 hover:bg-pitch-surface/80 transition cursor-pointer group"
        >
          <span className="text-[10px] sm:text-xs font-semibold text-sx-muted uppercase tracking-wider block group-hover:text-sx-ink-soft transition-colors">
            TOTAL LISTINGS
          </span>
          <p className="text-2xl sm:text-3xl font-black text-sx-ink font-display">{listings.length}</p>
          <span className="text-[10px] sm:text-xs text-sx-green-text block font-mono">
            Active in catalog
          </span>
        </button>

        <button
          type="button"
          onClick={() => switchTab("disputes")}
          className="text-left p-3 sm:p-5 rounded-2xl bg-pitch-surface border border-pitch-border space-y-1.5 sm:space-y-2 shadow-sm hover:border-sx-red-border hover:bg-pitch-surface/80 transition cursor-pointer group"
        >
          <span className="text-[10px] sm:text-xs font-semibold text-red-400 uppercase tracking-wider flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true"></span>
              <span>ESCROW DISPUTES</span>
            </span>
            {openDisputesCount > 0 && (
              <span className="w-2.5 h-2.5 rounded-full bg-red-400 animate-pulse" />
            )}
          </span>
          <p className="text-2xl sm:text-3xl font-black text-sx-ink font-display">{openDisputesCount}</p>
          <span className="text-[10px] sm:text-xs text-sx-muted block font-mono">
            {disputes.length} total cases
          </span>
        </button>

        <button
          type="button"
          onClick={() => switchTab("withdrawals")}
          className="text-left p-3 sm:p-5 rounded-2xl bg-pitch-surface border border-pitch-border space-y-1.5 sm:space-y-2 shadow-sm hover:border-sx-amber-border hover:bg-pitch-surface/80 transition cursor-pointer group"
        >
          <span className="text-[10px] sm:text-xs font-semibold text-sx-amber-text uppercase tracking-wider flex items-center justify-between">
            <span>WITHDRAWALS TO REVIEW</span>
            {pendingWithdrawalsCount > 0 && (
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse" />
            )}
          </span>
          <p className="text-2xl sm:text-3xl font-black text-sx-ink font-display">
            {pendingWithdrawalsCount}
          </p>
          <span className="text-[10px] sm:text-xs text-sx-muted block font-mono">
            {formatCurrency(pendingWithdrawalsSum)} queued
          </span>
        </button>

        <button
          type="button"
          onClick={() => switchTab("users")}
          className="text-left p-3 sm:p-5 rounded-2xl bg-pitch-surface border border-pitch-border space-y-1.5 sm:space-y-2 shadow-sm hover:border-sx-red-border hover:bg-pitch-surface/80 transition cursor-pointer group"
        >
          <span className="text-[10px] sm:text-xs font-semibold text-sx-muted uppercase tracking-wider block group-hover:text-sx-ink-soft transition-colors">
            ACTIVE BANS
          </span>
          <p className="text-2xl sm:text-3xl font-black text-sx-ink font-display">
            {users.filter((u) => u.is_suspended).length}
          </p>
          <span className="text-[10px] sm:text-xs text-sx-muted block font-mono">
            Suspended user accounts
          </span>
        </button>

        <button
          type="button"
          onClick={() => switchTab("news")}
          className="text-left p-3 sm:p-5 rounded-2xl bg-pitch-surface border border-pitch-border space-y-1.5 sm:space-y-2 shadow-sm hover:border-cyan-500/50 hover:bg-pitch-surface/80 transition cursor-pointer group"
        >
          <span className="text-[10px] sm:text-xs font-semibold text-sx-muted uppercase tracking-wider block group-hover:text-sx-ink-soft transition-colors">
            NEWS &amp; ALERTS
          </span>
          <p className="text-2xl sm:text-3xl font-black text-sx-ink font-display">{articles.length}</p>
          <span className="text-[10px] sm:text-xs text-sx-muted block font-mono">
            Community broadcasts
          </span>
        </button>
      </div>

      {/* SECTION 1: SQUAD LISTINGS */}
      {activeTab === "listings" && (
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
          onOpenRejectModal={(l) => { setListingRejectTarget(l); setListingRejectReason(""); }}
          onOpenTakedownModal={setTakedownTarget}
          onModerateListing={handleModerateListing}
        />
      )}

      {activeTab === "disputes" && (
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
          onResolveDispute={handleResolveDispute}
        />
      )}

      {activeTab === "users" && (
        <AdminUsersTab
          filteredUsers={filteredUsers}
          userSearch={userSearch}
          onChangeSearch={setUserSearch}
          isSuperAdmin={isSuperAdmin}
          actionLoading={actionLoading}
          onUserAction={handleUserAction}
        />
      )}

      {/* TAB 3: BLOGGER & GUIDES STUDIO */}
      {activeTab === "news" && (
        <AdminBloggerStudio
          articles={articles}
          onRefresh={loadAdminData}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === "whatsapp" && <AdminWhatsAppChannelQueue />}

      {/* SECTION 4: SELLER WITHDRAWALS (M-PESA PAYOUTS) */}
      {activeTab === "withdrawals" && (
        <AdminWithdrawalsTab
          withdrawals={withdrawals}
          pendingWithdrawalsCount={pendingWithdrawalsCount}
          actionLoading={actionLoading}
          onWithdrawalAction={handleWithdrawalAction}
          onReload={reloadWithdrawals}
        />
      )}
      {activeTab === "payments" && <AdminPaymentsTab onFeedback={setFeedback} />}

      {/* TAB: BUYER LISTING REPORTS */}
      {activeTab === "reports" && <AdminReportsTab onFeedback={setFeedback} />}
      {activeTab === "scammers" && <AdminScammerTab onFeedback={setFeedback} />}

      {/* Modal: Reject a pending listing with a reason sent to the seller */}
      {listingRejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-lg bg-pitch-surface border border-pitch-border rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sx-red-text">
                <XCircle className="w-5 h-5" />
                <h3 className="text-base font-bold text-sx-ink">Reject listing with clear feedback</h3>
              </div>
              <button type="button" onClick={() => setListingRejectTarget(null)} className="text-sx-muted hover:text-sx-ink" aria-label="Close rejection form">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-sx-ink-soft">
              <strong className="text-sx-ink">{listingRejectTarget.title}</strong> will be archived and stay off the marketplace. Your reason is sent as an in-app notification and an email; a WhatsApp message will be prepared for you to review and send.
            </p>
            <div className="space-y-1.5">
              <label htmlFor="listing-rejection-reason" className="block text-xs font-semibold text-sx-ink-soft">Reason seller can act on (required)</label>
              <textarea
                id="listing-rejection-reason"
                value={listingRejectReason}
                onChange={(e) => setListingRejectReason(e.target.value)}
                placeholder="Explain exactly what needs correcting—for example, missing proof, unclear account transfer status, or details that do not match the screenshots."
                rows={5}
                maxLength={1000}
                className="w-full rounded-xl bg-pitch-card border border-pitch-border p-3 text-sm text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-rose-500"
              />
              <p className="text-[11px] text-sx-muted">{listingRejectReason.trim().length}/1000 characters · at least 10 required</p>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setListingRejectTarget(null)} className="text-xs">Keep in review</Button>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-md bg-pitch-surface border border-pitch-border rounded-3xl p-6 shadow-2xl space-y-4">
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
              You are taking down <strong className="text-sx-ink">&quot;{takedownTarget.title}&quot;</strong>.
              The seller will be notified with your explanation.
            </p>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-sx-ink-soft">
                Violation Explanation (Sent to Seller)
              </label>
              <textarea
                value={takedownReason}
                onChange={(e) => setTakedownReason(e.target.value)}
                placeholder="e.g. Listing removed: Inaccurate player card proof or suspected circumvention attempt."
                rows={3}
                className="w-full rounded-xl bg-pitch-card border border-pitch-border p-3 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-rose-500"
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
                onClick={() => handleModerateListing(takedownTarget.id, "take_down", takedownReason)}
                isLoading={actionLoading}
                className="text-xs font-bold"
              >
                Confirm Takedown
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Reject Withdrawal with Reason */}
      {rejectModalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-md bg-pitch-surface border border-pitch-border rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sx-red-text">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="text-base font-bold text-sx-ink">Reject Withdrawal &amp; Restore Balance</h3>
              </div>
              <button
                type="button"
                onClick={() => setRejectModalTarget(null)}
                className="text-sx-muted hover:text-sx-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-sx-ink-soft">
              You are rejecting the withdrawal of{" "}
              <strong className="text-sx-green-text font-mono">
                {formatCurrency(rejectModalTarget.amount)}
              </strong>{" "}
              for{" "}
              <strong className="text-sx-ink">
                {rejectModalTarget.seller?.username || rejectModalTarget.phone_number}
              </strong>
              . The reserved amount is restored to their available balance in the same database transaction as the rejection; if restoration fails, the status change is rolled back.
            </p>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-sx-ink-soft">
                Rejection Reason (Sent to Seller)
              </label>
              <textarea
                value={rejectModalReason}
                onChange={(e) => setRejectModalReason(e.target.value)}
                placeholder="e.g. Invalid phone number format, M-Pesa name mismatch, or network bounce."
                rows={3}
                className="w-full rounded-xl bg-pitch-card border border-pitch-border p-3 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRejectModalTarget(null)}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() =>
                  handleWithdrawalAction(
                    rejectModalTarget.id,
                    "rejected",
                    rejectModalReason || "Declined by platform administrator. Funds refunded."
                  )
                }
                isLoading={actionLoading}
                className="text-xs font-bold"
              >
                Confirm Rejection &amp; Refund
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Zoom Modal for Dispute Evidence Locker */}
      {adminZoomImage && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setAdminZoomImage(null)}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between pb-3 text-sx-ink">
              <span className="text-xs font-bold text-sx-ink-soft">
                Dispute Evidence Inspection Lightbox
              </span>
              <div className="flex items-center gap-3">
                <a
                  href={adminZoomImage}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-sx-green-text hover:underline"
                >
                  Open Original
                </a>
                <button
                  type="button"
                  onClick={() => setAdminZoomImage(null)}
                  className="p-1 rounded-lg bg-sx-stone hover:bg-sx-elevated text-sx-ink-soft hover:text-sx-ink"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={adminZoomImage}
              alt="Evidence high resolution"
              className="max-w-full max-h-[80vh] object-contain rounded-xl border border-pitch-border shadow-2xl"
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

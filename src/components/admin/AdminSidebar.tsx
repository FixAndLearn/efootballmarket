"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Banknote,
  BellRing,
  ChevronDown,
  Crown,
  FileSearch,
  Flag,
  Inbox,
  Layers,
  MessageCircle,
  Newspaper,
  PackageCheck,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trophy,
  Users,
} from "lucide-react";

interface AdminSidebarProps {
  userEmail: string;
}

interface SidebarCounts {
  pendingReviews: number;
  openDisputes: number;
  openSupportCases: number;
  pendingWithdrawals: number;
  pendingPayments: number;
  refundPending: number;
  openRecallClaims: number;
  pendingReports: number;
  pendingScammers: number;
  pendingVerifications: number;
  pendingAvailabilityPings: number;
  readyWaPosts: number;
  totalUsers: number;
  activeEscrowOrders: number;
  tournamentsCount: number;
}

const DEFAULT_COUNTS: SidebarCounts = {
  pendingReviews: 0,
  openDisputes: 0,
  openSupportCases: 0,
  pendingWithdrawals: 0,
  pendingPayments: 0,
  refundPending: 0,
  openRecallClaims: 0,
  pendingReports: 0,
  pendingScammers: 0,
  pendingVerifications: 0,
  pendingAvailabilityPings: 0,
  readyWaPosts: 0,
  totalUsers: 0,
  activeEscrowOrders: 0,
  tournamentsCount: 0,
};

export function AdminSidebar({ userEmail }: AdminSidebarProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const activeTab = searchParams.get("tab") || "inbox";
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [counts, setCounts] = useState<SidebarCounts>(DEFAULT_COUNTS);
  const [totalActionNeeded, setTotalActionNeeded] = useState(0);
  const [summaryError, setSummaryError] = useState(false);

  const loadSummaryCounts = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/summary", { cache: "no-store" });
      if (res.status === 403) {
        const body = await res.json().catch(() => null);
        if (body?.code === "ADMIN_MFA_REQUIRED") {
          router.replace("/mfa");
          return;
        }
      }
      if (!res.ok) throw new Error("Summary unavailable");
      const data = await res.json();
      if (!data?.counts || typeof data.totalActionNeeded !== "number") throw new Error("Incomplete summary");
      setCounts({ ...DEFAULT_COUNTS, ...data.counts });
      setTotalActionNeeded(data.totalActionNeeded);
      setSummaryError(false);
    } catch {
      // Do not leave stale, misleading zero badges or silently hide an outage.
      setCounts(DEFAULT_COUNTS);
      setTotalActionNeeded(0);
      setSummaryError(true);
    }
  }, [router]);

  useEffect(() => {
    void loadSummaryCounts();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadSummaryCounts();
      }
    }, 45000);

    const onRefreshEvent = () => {
      void loadSummaryCounts();
    };
    window.addEventListener("efm:admin-refresh", onRefreshEvent);
    return () => {
      clearInterval(interval);
      window.removeEventListener("efm:admin-refresh", onRefreshEvent);
    };
  }, [loadSummaryCounts]);

  const navGroups = [
    {
      heading: "Command",
      items: [
        {
          id: "inbox",
          label: "Action Inbox",
          icon: Inbox,
          badge: totalActionNeeded > 0 ? `${totalActionNeeded}` : null,
          badgeTone: "amber",
        },
      ],
    },
    {
      heading: "Marketplace & Events",
      items: [
        {
          id: "listings",
          label: "Listings & Catalog",
          icon: Layers,
          badge: counts.pendingReviews > 0 ? `${counts.pendingReviews} review` : null,
          badgeTone: "amber",
        },
        {
          id: "availability",
          label: "Buyer Availability",
          icon: BellRing,
          badge: counts.pendingAvailabilityPings > 0 ? `${counts.pendingAvailabilityPings}` : null,
          badgeTone: "green",
        },
        {
          id: "tournaments",
          label: "Tournaments",
          icon: Trophy,
          badge: counts.tournamentsCount > 0 ? `${counts.tournamentsCount}` : null,
          badgeTone: "neutral",
        },
      ],
    },
    {
      heading: "Escrow & Finance",
      items: [
        {
          id: "orders",
          label: "Orders & Escrow",
          icon: PackageCheck,
          badge:
            counts.refundPending > 0
              ? `${counts.refundPending} refund`
              : counts.activeEscrowOrders > 0
              ? `${counts.activeEscrowOrders} live`
              : null,
          badgeTone: counts.refundPending > 0 ? "red" : "sky",
        },
        {
          id: "withdrawals",
          label: "M-Pesa Payouts",
          icon: Banknote,
          badge: counts.pendingWithdrawals > 0 ? `${counts.pendingWithdrawals}` : null,
          badgeTone: "amber",
        },
        {
          id: "payments",
          label: "Payments & Till",
          icon: Smartphone,
          badge: counts.pendingPayments > 0 ? `${counts.pendingPayments}` : null,
          badgeTone: "amber",
        },
      ],
    },
    {
      heading: "Trust & Safety",
      items: [
        {
          id: "disputes",
          label: "Escrow Disputes",
          icon: AlertTriangle,
          badge: counts.openDisputes > 0 ? `${counts.openDisputes}` : null,
          badgeTone: "red",
        },
        {
          id: "support",
          label: "Support Cases",
          icon: MessageCircle,
          badge: counts.openSupportCases > 0 ? `${counts.openSupportCases}` : null,
          badgeTone: "amber",
        },
        {
          id: "recall-claims",
          label: "Recall Claims",
          icon: ShieldAlert,
          badge: counts.openRecallClaims > 0 ? `${counts.openRecallClaims}` : null,
          badgeTone: "red",
        },
        {
          id: "reports",
          label: "Listing Reports",
          icon: Flag,
          badge: counts.pendingReports > 0 ? `${counts.pendingReports}` : null,
          badgeTone: "red",
        },
        {
          id: "scammers",
          label: "Scammer Reports",
          icon: ShieldAlert,
          badge: counts.pendingScammers > 0 ? `${counts.pendingScammers}` : null,
          badgeTone: "amber",
        },
        {
          id: "verifications",
          label: "EFM Trust Checks",
          icon: BadgeCheck,
          badge: counts.pendingVerifications > 0 ? `${counts.pendingVerifications}` : null,
          badgeTone: "green",
        },
      ],
    },
    {
      heading: "Users & Content",
      items: [
        {
          id: "users",
          label: "User Directory",
          icon: Users,
          badge: counts.totalUsers > 0 ? `${counts.totalUsers}` : null,
          badgeTone: "neutral",
        },
        {
          id: "news",
          label: "Editorial Studio",
          icon: Newspaper,
          badge: null,
          badgeTone: "neutral",
        },
        {
          id: "whatsapp",
          label: "WhatsApp Channel",
          icon: MessageCircle,
          badge: counts.readyWaPosts > 0 ? `${counts.readyWaPosts}` : null,
          badgeTone: "green",
        },
      ],
    },
    {
      heading: "Governance & System",
      items: [
        {
          id: "security",
          label: "Security (MFA)",
          icon: ShieldCheck,
          badge: null,
          badgeTone: "green",
        },
        {
          id: "audit",
          label: "Audit Logs",
          icon: FileSearch,
          badge: null,
          badgeTone: "neutral",
        },
        {
          id: "settings",
          label: "Settings & Health",
          icon: Settings,
          badge: null,
          badgeTone: "neutral",
        },
      ],
    },
  ];

  const badgeToneClass = (tone: string) => {
    if (tone === "red") return "bg-sx-red-tint text-sx-red-text border-sx-red-border";
    if (tone === "amber") return "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border";
    if (tone === "green") return "bg-sx-green-tint text-sx-green-text border-sx-green-border";
    if (tone === "sky") return "bg-sx-info-tint text-sx-info-text border-sx-info-border";
    return "bg-sx-stone text-sx-ink-soft border-sx-border";
  };

  const handleNavClick = (tabId: string) => {
    if (tabId === "recall-claims") {
      router.push("/admin/recall-claims");
      return;
    }
    if (tabId === "verifications") {
      router.push("/admin/verifications");
      return;
    }
    if (tabId === "security") {
      router.push("/mfa");
      return;
    }
    router.push(`/admin?tab=${tabId}`, { scroll: false });
  };

  const isSelected = (tabId: string) =>
    tabId === "recall-claims"
      ? pathname.startsWith("/admin/recall-claims")
      : tabId === "verifications"
      ? pathname.startsWith("/admin/verifications")
      : tabId === "security"
      ? pathname.startsWith("/mfa")
      : !pathname.startsWith("/admin/recall-claims") &&
        !pathname.startsWith("/admin/verifications") &&
        !pathname.startsWith("/mfa") &&
        activeTab === tabId;

  const allItems = navGroups.flatMap((g) => g.items);
  const currentNavItem = allItems.find((item) => isSelected(item.id)) || allItems[0];
  const CurrentNavIcon = currentNavItem.icon;

  return (
    <aside className="w-full lg:w-64 bg-sx-subtle border-b lg:border-b-0 lg:border-r border-sx-border flex flex-col shrink-0 lg:sticky lg:top-14 lg:h-[calc(100vh-3.5rem)] lg:overflow-y-auto">
      {/* Admin Identity Header */}
      <div className="p-4 border-b border-sx-border flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text flex items-center justify-center shrink-0">
            <Crown className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className="font-extrabold text-sm tracking-tight text-sx-ink block truncate">
              Control Center
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-sx-green-text">
              <Activity className="w-3 h-3" />
              RBAC ENFORCED
            </span>
          </div>
        </div>
      </div>

      <nav className="p-3 space-y-4 flex-1 overflow-y-auto" aria-label="Admin sections">
        {summaryError && (
          <p role="status" className="rounded-lg border border-sx-red-border bg-sx-red-tint px-3 py-2 text-xs font-semibold text-sx-red-text">
            Queue counts unavailable — open Action Inbox to retry. A missing badge does not mean zero cases.
          </p>
        )}
        {/* Mobile jump menu */}
        <div className="lg:hidden space-y-2">
          <button
            type="button"
            aria-expanded={mobileNavOpen}
            aria-controls="admin-mobile-navigation"
            onClick={() => setMobileNavOpen((open) => !open)}
            className="w-full flex items-center justify-between gap-3 rounded-xl border border-sx-green-border bg-sx-green-tint px-3 py-2.5 text-left"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sx-green-border bg-sx-canvas text-sx-green-text">
                <CurrentNavIcon className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-[10px] font-bold uppercase tracking-wide text-sx-muted">
                  Current console
                </span>
                <span className="block truncate text-sm font-bold text-sx-ink">
                  {currentNavItem.label}
                </span>
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-sx-green-text">
              {mobileNavOpen ? "Close" : "Menu"}
              <ChevronDown className={`h-4 w-4 transition-transform ${mobileNavOpen ? "rotate-180" : ""}`} />
            </span>
          </button>

          {mobileNavOpen && (
            <div
              id="admin-mobile-navigation"
              className="space-y-3 rounded-xl border border-sx-border bg-sx-canvas p-3"
            >
              {navGroups.map((group) => (
                <div key={group.heading} className="space-y-1">
                  <div className="px-1 text-[10px] font-mono font-bold uppercase tracking-wider text-sx-muted">
                    {group.heading}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const selected = isSelected(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            handleNavClick(item.id);
                            setMobileNavOpen(false);
                          }}
                          aria-current={selected ? "page" : undefined}
                          className={`flex min-h-10 items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-semibold transition ${
                            selected
                              ? "border-sx-green-border bg-sx-green-tint text-sx-green-text"
                              : "border-transparent bg-sx-subtle text-sx-ink-soft hover:border-sx-border hover:text-sx-ink"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Icon className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.badge && (
                            <span
                              className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-bold ${badgeToneClass(
                                item.badgeTone
                              )}`}
                            >
                              {item.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Desktop grouped sidebar */}
        <div className="hidden lg:block space-y-4">
          {navGroups.map((group) => (
            <div key={group.heading} className="space-y-1">
              <div className="px-2.5 py-1 text-[10px] font-mono font-bold uppercase tracking-wider text-sx-muted">
                {group.heading}
              </div>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const selected = isSelected(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavClick(item.id)}
                      aria-current={selected ? "page" : undefined}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition border text-left cursor-pointer ${
                        selected
                          ? "bg-sx-green-tint border-sx-green-border text-sx-ink"
                          : "border-transparent text-sx-ink-soft hover:text-sx-ink hover:bg-sx-card hover:border-sx-border"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                            selected
                              ? "bg-sx-canvas text-sx-green-text border border-sx-green-border"
                              : "bg-sx-stone text-sx-muted"
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        <span className={`truncate ${selected ? "font-bold text-sx-ink" : "font-medium"}`}>
                          {item.label}
                        </span>
                      </span>

                      {item.badge && (
                        <span
                          className={`text-[9px] px-2 py-0.5 rounded-full font-mono font-bold uppercase tracking-wider border shrink-0 ${badgeToneClass(
                            item.badgeTone
                          )}`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </nav>

      {/* Footer status */}
      <div className="p-3.5 border-t border-sx-border space-y-2 bg-sx-canvas">
        <div className="flex items-center gap-2 text-xs text-sx-muted">
          <ShieldCheck className="w-4 h-4 text-sx-green-text shrink-0" />
          <span className="truncate font-mono text-[11px] text-sx-ink-soft">{userEmail}</span>
        </div>
        <Link
          href="/"
          className="flex items-center gap-2 text-xs text-sx-muted hover:text-sx-green-text transition-colors font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Marketplace</span>
        </Link>
      </div>
    </aside>
  );
}

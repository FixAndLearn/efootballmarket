"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { AlertTriangle, ArrowLeft, Banknote, BadgeCheck, ChevronDown, Crown, Flag, Layers, MessageCircle, Newspaper, ShieldAlert, ShieldCheck, Smartphone, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

interface AdminSidebarProps {
  userEmail: string;
}

export function AdminSidebar({ userEmail }: AdminSidebarProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const rawTab = searchParams.get("tab") || "listings";
  const activeTab = rawTab;
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Real-time badge counts
  const [counts, setCounts] = useState({
    pendingWithdrawals: 0,
    pendingReviews: 0,
    pendingVerifications: 0,
    openDisputes: 0,
    pendingReports: 0,
    pendingScammers: 0,
    openRecallClaims: 0,
    totalListings: 0,
    totalUsers: 0,
  });

  useEffect(() => {
    const supabase = createClient();

    async function fetchBadgeCounts() {
      try {
        const [
          { count: disputesCount },
          { count: withdrawalsCount },
          { count: listingsCount },
          { count: usersCount },
          { count: pendingReviewsCount },
        ] = await Promise.all([
          supabase.from("disputes").select("*", { count: "exact", head: true }).eq("status", "open"),
          supabase.from("seller_withdrawals").select("*", { count: "exact", head: true }).eq("status", "pending"),
          supabase.from("listings").select("*", { count: "exact", head: true }),
          supabase.from("profiles").select("id", { count: "exact", head: true }),
          supabase.from("listings").select("id", { count: "exact", head: true }).eq("status", "pending_review").is("deleted_at", null),
        ]);

        // Reports are RLS-locked to service role, so the count comes from the
        // admin API instead of the browser client.
        let pendingReports = 0;
        let pendingScammers = 0;
        try {
          const res = await fetch("/api/admin/reports?count=true");
          if (res.ok) {
            const data = await res.json();
            pendingReports = data.pendingReports || 0;
          }
        } catch {
          // non-blocking
        }

        try {
          const sres = await fetch("/api/admin/scammers?count=true");
          if (sres.ok) {
            const sdata = await sres.json();
            pendingScammers = sdata.pendingScammerReports || 0;
          }
        } catch {
          // non-blocking
        }

        let openRecallClaims = 0;
        try {
          const recallRes = await fetch("/api/admin/recall-claims", { cache: "no-store" });
          if (recallRes.ok) {
            const recallData = await recallRes.json();
            openRecallClaims = (recallData.claims || []).filter((claim: any) => ["open", "investigating"].includes(claim.status)).length;
          }
        } catch {
          // non-blocking
        }

        let pendingVerifications = 0;
        try {
          const verificationRes = await fetch("/api/admin/seller-verifications?count=true", { cache: "no-store" });
          if (verificationRes.ok) {
            const verificationData = await verificationRes.json();
            pendingVerifications = Number(verificationData.pendingVerifications || 0);
          }
        } catch {
          // non-blocking
        }

        setCounts({
          openDisputes: disputesCount || 0,
          pendingReports,
          pendingScammers,
          openRecallClaims,
          pendingWithdrawals: withdrawalsCount || 0,
          pendingReviews: pendingReviewsCount || 0,
          pendingVerifications,
          totalListings: listingsCount || 0,
          totalUsers: usersCount || 0,
        });
      } catch (err) {
        // non-blocking
      }
    }

    fetchBadgeCounts();
    const interval = setInterval(fetchBadgeCounts, 12000);
    return () => clearInterval(interval);
  }, []);

  const navItems = [
    {
      id: "listings",
      label: "Review & Publish",
      icon: Layers,
      href: "/admin?tab=listings",
      badge: counts.pendingReviews > 0 ? `${counts.pendingReviews} to review` : null,
      badgeColor: "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border", 
    },
    {
      id: "recall-claims",
      label: "Account Recovery Claims",
      icon: ShieldAlert,
      href: "/admin/recall-claims",
      badge: counts.openRecallClaims > 0 ? `${counts.openRecallClaims} to review` : null,
      badgeColor: "bg-sx-red-tint text-sx-red-text border-sx-red-border animate-pulse",
    },
    {
      id: "disputes",
      label: "Escrow Disputes",
      icon: AlertTriangle,
      href: "/admin?tab=disputes",
      badge: counts.openDisputes > 0 ? `${counts.openDisputes} open` : null,
      badgeColor: "bg-sx-red-tint text-sx-red-text border-sx-red-border animate-pulse",
    },
    {
      id: "reports",
      label: "Listing Reports",
      icon: Flag,
      href: "/admin?tab=reports",
      badge: counts.pendingReports > 0 ? `${counts.pendingReports} to review` : null,
      badgeColor: "bg-sx-red-tint text-sx-red-text border-sx-red-border",
    },
    {
      id: "scammers",
      label: "Scammer Reports",
      icon: ShieldAlert,
      href: "/admin?tab=scammers",
      badge: counts.pendingScammers > 0 ? `${counts.pendingScammers} to verify` : null,
      badgeColor: "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border",
    },
    {
      id: "verifications",
      label: "EFM Trust Checks",
      icon: BadgeCheck,
      href: "/admin/verifications",
      badge: counts.pendingVerifications > 0 ? `${counts.pendingVerifications} pending` : null,
      badgeColor: "bg-sx-green-tint text-sx-green-text border-sx-green-border",
    },
    {
      id: "payments",
      label: "Till 1572931 Payments",
      icon: Smartphone,
      href: "/admin?tab=payments",
      badge: null,
      badgeColor: "",
    },
    {
      id: "withdrawals",
      label: "M-Pesa Payouts",
      icon: Banknote,
      href: "/admin?tab=withdrawals",
      badge: counts.pendingWithdrawals > 0 ? `${counts.pendingWithdrawals} pending` : null,
      badgeColor: "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border animate-pulse",
    },
    {
      id: "users",
      label: "User Directory",
      icon: Users,
      href: "/admin?tab=users",
      badge: counts.totalUsers > 0 ? `${counts.totalUsers}` : null,
      badgeColor: "bg-sx-stone text-sx-ink-soft border-sx-border-strong",
    },
    {
      id: "news",
      label: "Market Bulletins",
      icon: Newspaper,
      href: "/admin?tab=news",
      badge: null,
      badgeColor: "",
    },
    {
      id: "whatsapp",
      label: "WhatsApp Channel Queue",
      icon: MessageCircle,
      href: "/admin?tab=whatsapp",
      badge: null,
      badgeColor: "",
    },
  ];

  const handleNavClick = (tabId: string) => {
    if (tabId === "recall-claims") {
      router.push("/admin/recall-claims");
      return;
    }
    if (tabId === "verifications") {
      router.push("/admin/verifications");
      return;
    }
    router.push(`/admin?tab=${tabId}`, { scroll: false });
  };

  const isSelected = (tabId: string) =>
    tabId === "recall-claims"
      ? pathname.startsWith("/admin/recall-claims")
      : tabId === "verifications"
        ? pathname.startsWith("/admin/verifications")
        : activeTab === tabId;
  const currentNavItem = navItems.find((item) => isSelected(item.id)) || navItems[0];
  const CurrentNavIcon = currentNavItem.icon;

  return (
    <aside className="w-full lg:w-64 bg-sx-stone border-b lg:border-b-0 lg:border-r border-sx-border flex flex-col shrink-0 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto">
      {/* Brand Header */}
      <div className="p-4 sm:p-5 border-b border-sx-border flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-amber-400 to-amber-500 text-slate-950 flex items-center justify-center shrink-0 shadow-lg shadow-amber-500/20 font-black">
            <Crown className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div>
            <span className="font-black text-sm tracking-tight text-sx-ink block">
              eFootball Admin
            </span>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_#10B981]" />
              <span className="text-[10px] text-sx-green-text font-mono font-bold tracking-wider">
                RBAC ENFORCED
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Section */}
      <nav className="p-3 space-y-1.5 flex-1 overflow-y-auto">
        <div className="px-3 py-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-sx-muted">
          OPERATIONS &amp; SECURITY
        </div>

        {/* Mobile: one clear current-section control, then an easy-to-scan menu */}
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
                <span className="block text-[10px] font-bold uppercase tracking-wide text-sx-muted">Current section</span>
                <span className="block truncate text-sm font-bold text-sx-ink">{currentNavItem.label}</span>
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-sx-green-text">
              {mobileNavOpen ? "Close menu" : "Jump to"}
              <ChevronDown className={`h-4 w-4 transition-transform ${mobileNavOpen ? "rotate-180" : ""}`} />
            </span>
          </button>
          {mobileNavOpen && (
            <div id="admin-mobile-navigation" className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-sx-border bg-sx-canvas p-2">
              {navItems.map((item) => {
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
                    className={`flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
                      selected
                        ? "border-sx-green-border bg-sx-green-tint text-sx-green-text"
                        : "border-transparent bg-sx-stone text-sx-ink-soft hover:border-sx-border-strong hover:text-sx-ink"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge && (
                      <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] ${item.badgeColor || "bg-sx-stone text-sx-ink-soft border-sx-border-strong"}`}>
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop: Full interactive sidebar list */}
        <div className="hidden lg:block space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const selected = isSelected(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition border text-left cursor-pointer ${
                  selected
                    ? "bg-sx-green-tint border-emerald-500/60 text-sx-ink shadow-[0_0_20px_rgba(16,185,129,0.15)] ring-1 ring-emerald-500/40"
                    : "border-transparent text-sx-ink-soft hover:text-sx-ink hover:bg-sx-stone hover:border-sx-border"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      selected
                        ? "bg-sx-green-tint text-sx-green-text border border-sx-green-border"
                        : "bg-sx-stone text-sx-muted"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <span className={`truncate ${selected ? "font-bold text-sx-ink" : "font-medium"}`}>
                    {item.label}
                  </span>
                </div>

                {item.badge ? (
                  <span
                    className={`text-[9px] px-2 py-0.5 rounded-full font-mono font-bold uppercase tracking-wider border shrink-0 ${
                      item.badgeColor || "bg-sx-stone text-sx-ink-soft border-sx-border-strong"
                    }`}
                  >
                    {item.badge}
                  </span>
                ) : selected ? (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#10B981] shrink-0" />
                ) : null}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Administrator Status & Return to Site */}
      <div className="p-4 border-t border-sx-border space-y-2.5 bg-sx-canvas">
        <div className="flex items-center gap-2 text-xs text-sx-muted">
          <ShieldCheck className="w-4 h-4 text-sx-green-text shrink-0" />
          <span className="truncate font-mono text-[11px] text-sx-ink-soft">{userEmail}</span>
        </div>
        <Link
          href="/"
          className="flex items-center gap-2 text-xs text-sx-muted hover:text-sx-green-text pt-1 transition-colors font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Return to Marketplace</span>
        </Link>
      </div>
    </aside>
  );
}

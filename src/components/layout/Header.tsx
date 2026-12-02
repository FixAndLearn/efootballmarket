"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { isUserAdmin } from "@/lib/security/adminAuth";
import { getPublicStorefrontPath } from "@/lib/security/publicSanitizer";
import { Logo } from "@/components/brand/Logo";
import { NotificationBell } from "@/components/layout/NotificationBell";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { HeaderMobileMenu } from "@/components/layout/HeaderMobileMenu";
import { SmartSearchBar } from "@/components/marketplace/SmartSearchBar";
import { useCompareSquads } from "@/lib/compare/compareStore";
import { normalizeAppPathname } from "@/lib/layout/footerVisibility";
import {
  ChevronDown,
  ExternalLink,
  LogOut,
  Menu,
  Scale,
  Settings,
  ShieldAlert,
  ShoppingBag,
  Store,
  Wallet,
  X,
} from "lucide-react";

const CATEGORY_STRIP = [
  { name: "All Squads", href: "/browse", matchParam: null },
  { name: "Epic Rosters", href: "/browse?minStrength=3150", matchParam: ["minStrength", "3150"] },
  { name: "Android", href: "/browse?platform=android", matchParam: ["platform", "android"] },
  { name: "iOS", href: "/browse?platform=ios", matchParam: ["platform", "ios"] },
  { name: "PS5 & PC", href: "/browse?platform=playstation_5", matchParam: ["platform", "playstation_5"] },
  { name: "Blog & Guides", href: "/news", matchParam: null },
  { name: "Tournaments", href: "/tournaments", matchParam: null },
  { name: "Scammer Check", href: "/scammer-check", matchParam: null },
] as const;

function CategoryStripLinks({ pathname }: { pathname: string | null }) {
  const searchParams = useSearchParams();
  const activePlatform = searchParams.get("platform");
  const activeStrength = searchParams.get("minStrength");

  return (
    <>
      {CATEGORY_STRIP.map((item) => {
        const baseHref = item.href.split("?")[0];
        let isActive = false;

        if (item.href === "/browse") {
          isActive =
            pathname === "/browse" &&
            !activePlatform &&
            activeStrength !== "3150";
        } else if (item.matchParam) {
          const [key, val] = item.matchParam;
          isActive =
            pathname === "/browse" && searchParams.get(key) === val;
        } else {
          isActive = Boolean(pathname?.startsWith(baseHref));
        }

        return (
          <Link
            key={item.name}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={`relative h-full inline-flex items-center whitespace-nowrap text-[13px] font-medium transition-colors ${
              isActive
                ? "text-sx-green-text font-semibold"
                : "text-sx-muted hover:text-sx-ink"
            }`}
          >
            <span>{item.name}</span>
            {isActive && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-sx-green-text" />
            )}
          </Link>
        );
      })}
    </>
  );
}

function CategoryStripFallback({ pathname }: { pathname: string | null }) {
  return (
    <>
      {CATEGORY_STRIP.map((item) => {
        const baseHref = item.href.split("?")[0];
        const isActive =
          item.href === "/browse"
            ? pathname === "/browse"
            : baseHref !== "/browse" && Boolean(pathname?.startsWith(baseHref));
        return (
          <Link
            key={item.name}
            href={item.href}
            className={`relative h-full inline-flex items-center whitespace-nowrap text-[13px] font-medium transition-colors ${
              isActive
                ? "text-sx-green-text font-semibold"
                : "text-sx-muted hover:text-sx-ink"
            }`}
          >
            <span>{item.name}</span>
            {isActive && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-sx-green-text" />
            )}
          </Link>
        );
      })}
    </>
  );
}

export function Header() {
  const pathname = normalizeAppPathname(usePathname());
  const { user, profile, signOut, signOutError } = useAuth();
  const { count: compareCount } = useCompareSquads();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const mobileMenuToggleRef = useRef<HTMLButtonElement>(null);
  const menuReturnFocusRef = useRef<HTMLElement | null>(null);

  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);
  const dismissMobileMenu = useCallback(() => {
    setMobileMenuOpen(false);
    // Wait for the dialog's inert/scroll-lock cleanup before restoring focus.
    requestAnimationFrame(() => {
      const trigger = menuReturnFocusRef.current;
      (trigger?.isConnected ? trigger : mobileMenuToggleRef.current)?.focus({ preventScroll: true });
    });
  }, []);
  const openMobileMenu = useCallback((trigger: HTMLElement | null) => {
    menuReturnFocusRef.current = trigger;
    window.dispatchEvent(new Event("efm:close-support-widget"));
    setMobileMenuOpen(true);
  }, []);

  useEffect(() => {
    closeMobileMenu();
    setProfileDropdownOpen(false);
  }, [pathname, closeMobileMenu]);

  // Keep every entry point (including the compact shortcut on pages without
  // the bottom bar) in sync with the one viewport-level dialog.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("efm:mobile-menu-state", {
      detail: { open: mobileMenuOpen },
    }));
  }, [mobileMenuOpen]);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const trigger = (event as CustomEvent<{ trigger: HTMLElement }>).detail?.trigger;
      openMobileMenu(trigger?.isConnected ? trigger : mobileMenuToggleRef.current);
    };
    window.addEventListener("efm:open-mobile-menu", onOpen);
    window.addEventListener("efm:close-mobile-menu", closeMobileMenu);
    return () => {
      window.removeEventListener("efm:open-mobile-menu", onOpen);
      window.removeEventListener("efm:close-mobile-menu", closeMobileMenu);
    };
  }, [openMobileMenu, closeMobileMenu]);

  const toggleMobileMenu = () => {
    if (mobileMenuOpen) dismissMobileMenu();
    else openMobileMenu(mobileMenuToggleRef.current);
  };

  const isAdminRoute = Boolean(pathname?.startsWith("/admin"));
  const isAdmin = isUserAdmin(user?.email, profile?.role, profile?.is_suspended);
  const isSeller =
    !profile?.is_suspended &&
    (profile?.role === "seller" || profile?.role === "admin" || isAdmin);

  return (
    <header className="sticky top-0 z-50 w-full max-w-full bg-sx-canvas/95 backdrop-blur-md border-b border-sx-border">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className={`flex items-center justify-between gap-2 sm:gap-4 lg:gap-6 ${isAdminRoute ? "h-14" : "h-14 sm:h-16"} min-w-0`}>
          <div className="flex items-center gap-3 min-w-0 shrink">
            <div className="min-w-0 shrink">
              <div className="sm:hidden">
                <Logo size="sm" />
              </div>
              <div className="hidden sm:block">
                <Logo size="md" />
              </div>
            </div>
            {isAdminRoute && (
              <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text">
                Admin Operations
              </span>
            )}
          </div>

          {!isAdminRoute && (
            <div className="hidden lg:block flex-1 max-w-md xl:max-w-lg min-w-0">
              <SmartSearchBar variant="header" />
            </div>
          )}

          <div className="hidden lg:flex items-center gap-3 xl:gap-5 shrink-0">
            {!isAdminRoute ? (
              <nav
                aria-label="Primary"
                className="hidden xl:flex items-center gap-5 text-[13px] font-medium text-sx-muted"
              >
                <Link
                  href="/browse"
                  className="text-sx-ink font-semibold hover:text-sx-green-text transition-colors"
                >
                  Browse Squads
                </Link>
                <Link
                  href="/escrow-guarantee"
                  className="hover:text-sx-ink transition-colors"
                >
                  How Escrow Works
                </Link>
                <Link href="/news" className="hover:text-sx-ink transition-colors">
                  Guides
                </Link>
              </nav>
            ) : (
              <nav aria-label="Admin Shortcuts" className="flex items-center gap-4 text-xs font-semibold text-sx-muted">
                <Link href="/browse" className="hover:text-sx-ink transition-colors">
                  Marketplace
                </Link>
                <Link href="/tournaments" className="hover:text-sx-ink transition-colors">
                  Tournaments
                </Link>
              </nav>
            )}

            <div className="flex items-center gap-2">
              {!isAdminRoute && compareCount > 0 && (
                <Link
                  href="/compare"
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-sx-green-tint border border-sx-green-border text-xs font-bold text-sx-green-text transition-colors"
                  title="Compare selected squads side by side"
                >
                  <Scale className="w-3.5 h-3.5" />
                  <span>Compare ({compareCount})</span>
                </Link>
              )}

              <ThemeToggle />

              {!isAdminRoute && (
                <Link
                  href="/seller/create-listing"
                  className="inline-flex items-center justify-center h-9 px-4 rounded-full bg-sx-green hover:bg-sx-green-hover text-xs font-bold text-white transition-colors"
                >
                  Sell Your Squad
                </Link>
              )}

              {user ? (
                <>
                  <NotificationBell userId={user.id} />
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setProfileDropdownOpen(!profileDropdownOpen)}
                      aria-expanded={profileDropdownOpen}
                      aria-haspopup="menu"
                      className="flex items-center gap-2 h-9 pl-2 pr-3 rounded-full bg-sx-stone hover:bg-sx-elevated border border-sx-border transition-colors cursor-pointer"
                    >
                      <div className="w-6 h-6 rounded-full bg-sx-green flex items-center justify-center text-white font-mono font-bold text-[11px]">
                        {profile?.username
                          ? profile.username.slice(0, 2).toUpperCase()
                          : "ME"}
                      </div>
                      <span className="text-xs font-semibold text-sx-ink max-w-[96px] truncate">
                        {profile?.username || "Account"}
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 text-sx-muted" />
                    </button>

                    {profileDropdownOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-10"
                          onClick={() => setProfileDropdownOpen(false)}
                        />
                        <div
                          role="menu"
                          className="absolute right-0 mt-2 w-56 rounded-xl bg-sx-canvas border border-sx-border shadow-xl py-1.5 z-20 text-sm"
                        >
                          <div className="px-4 py-2.5 border-b border-sx-border">
                            <p className="font-bold text-sx-ink text-xs truncate">
                              {profile?.username || user.email}
                            </p>
                            <p className="text-[11px] text-sx-muted capitalize mt-0.5">
                              {isAdmin
                                ? "Administrator"
                                : `${profile?.role || "Verified"} Member`}
                            </p>
                          </div>

                          <div className="py-1">
                            <Link
                              href="/dashboard/buyer"
                              onClick={() => setProfileDropdownOpen(false)}
                              className="flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-sx-ink hover:bg-sx-stone"
                            >
                              <ShoppingBag className="w-3.5 h-3.5 text-sx-muted" />
                              <span>Buying &amp; Orders</span>
                            </Link>

                            <Link
                              href="/dashboard/seller"
                              onClick={() => setProfileDropdownOpen(false)}
                              className="flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-sx-ink hover:bg-sx-stone"
                            >
                              <Store className="w-3.5 h-3.5 text-sx-muted" />
                              <span>Selling Portfolio</span>
                            </Link>

                            <Link
                              href={getPublicStorefrontPath(
                                profile?.id || user.id,
                                profile?.username ||
                                  user.user_metadata?.username ||
                                  user.id
                              )}
                              onClick={() => setProfileDropdownOpen(false)}
                              className="flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-sx-ink hover:bg-sx-stone"
                            >
                              <ExternalLink className="w-3.5 h-3.5 text-sx-muted" />
                              <span>Public Storefront</span>
                            </Link>

                            {isSeller && (
                              <Link
                                href="/seller/earnings"
                                onClick={() => setProfileDropdownOpen(false)}
                                className="flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-sx-ink hover:bg-sx-stone"
                              >
                                <Wallet className="w-3.5 h-3.5 text-sx-muted" />
                                <span>Payouts &amp; Earnings</span>
                              </Link>
                            )}

                            <Link
                              href="/profile"
                              onClick={() => setProfileDropdownOpen(false)}
                              className="flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-sx-ink hover:bg-sx-stone"
                            >
                              <Settings className="w-3.5 h-3.5 text-sx-muted" />
                              <span>Profile Settings</span>
                            </Link>

                            {isAdmin && (
                              <Link
                                href="/admin"
                                onClick={() => setProfileDropdownOpen(false)}
                                className="flex items-center gap-2.5 px-4 py-2 text-xs font-semibold text-sx-green-text hover:bg-sx-green-tint"
                              >
                                <ShieldAlert className="w-3.5 h-3.5" />
                                <span>Admin Console</span>
                              </Link>
                            )}
                          </div>

                          <div className="border-t border-sx-border pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setProfileDropdownOpen(false);
                                signOut();
                              }}
                              className="flex w-full items-center gap-2.5 px-4 py-2 text-xs font-medium text-sx-red-text hover:bg-sx-red-tint cursor-pointer"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>Log Out</span>
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <Link
                    href="/login"
                    className="inline-flex items-center justify-center h-9 px-3.5 rounded-full border border-sx-border-strong text-xs font-semibold text-sx-ink hover:border-sx-ink transition-colors"
                  >
                    Log In
                  </Link>
                  <Link
                    href="/register"
                    className="inline-flex items-center justify-center h-9 px-4 rounded-full bg-sx-contrast text-xs font-semibold text-sx-contrast-fg hover:bg-sx-contrast-hover transition-colors"
                  >
                    Sign Up
                  </Link>
                </>
              )}
            </div>
          </div>

          {/* Keep the mobile masthead calm: inbox + menu only. Account, theme,
              and sign-in controls are grouped in the drawer below. */}
          <div className="flex items-center gap-2 lg:hidden shrink-0">
            {user && <NotificationBell userId={user.id} />}
            <button
              ref={mobileMenuToggleRef}
              type="button"
              onClick={toggleMobileMenu}
              className="w-10 h-10 inline-flex items-center justify-center rounded-xl bg-sx-stone hover:bg-sx-elevated border border-sx-border text-sx-ink transition-colors shrink-0"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-controls="mobile-site-menu"
              aria-haspopup="dialog"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Category Strip with Accurate Active Route/Param Highlight (hidden inside /admin) */}
      {!isAdminRoute && (
        <div className="hidden md:block border-t border-sx-border bg-sx-subtle">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <nav
              aria-label="Product Categories"
              className="flex items-center lg:justify-between gap-6 lg:gap-4 h-10 overflow-x-auto no-scrollbar"
            >
              <Suspense fallback={<CategoryStripFallback pathname={pathname} />}>
                <CategoryStripLinks pathname={pathname} />
              </Suspense>
            </nav>
          </div>
        </div>
      )}

      {signOutError && (
        <div role="alert" className="mx-auto max-w-7xl px-4 py-2 text-xs font-semibold text-sx-red-text bg-sx-red-tint border-t border-sx-red-border">
          {signOutError}
        </div>
      )}

      {/* Mobile & Tablet (< lg) Drawer Menu */}
      {mobileMenuOpen && (
        <HeaderMobileMenu
          user={user}
          profile={profile}
          isAdmin={isAdmin}
          onClose={closeMobileMenu}
          onDismiss={dismissMobileMenu}
          onSignOut={signOut}
        />
      )}
    </header>
  );
}

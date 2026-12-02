"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Copy,
  Filter,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Listing } from "@/types/database";
import {
  MAX_COMPARE_SQUADS,
  buildCompareUrlPath,
  clearCompareSquads,
  listingToCompareSnapshot,
  readCompareSquads,
  replaceCompareListings,
  replaceCompareSnapshots,
  toggleCompareListing,
  type CompareSquadSnapshot,
} from "@/lib/compare/compareStore";
import {
  computeBestValuePick,
  computeCompareSnapshotValuation,
  computeCompareWinners,
  type EnrichedCompareMetrics,
} from "@/lib/compare/compareUtils";
import {
  formatCompactNumber,
  formatCurrency,
  formatSmartListingTitle,
  getKonamiIdStatusInfo,
  getPlatformLabel,
  getPlaystyleLabel,
  getShortPlatformLabel,
} from "@/lib/utils";
import {
  getPublicStorefrontPath,
  sanitizePublicUsername,
} from "@/lib/security/publicSanitizer";
import { groupDuplicateReposts } from "@/lib/marketplace/listingFilters";

interface CompareSquadsWorkspaceProps {
  initialRequestedListings: Listing[];
  hasExplicitIds: boolean;
  requestedIdsMissingCount: number;
  initialCatalog: Listing[];
  duplicateCollapsedCount: number;
}

type PickerDeviceFilter = "all" | "android" | "ios" | "console";

function canOptimizeImageUrl(url?: string | null): boolean {
  if (!url) return false;
  return (
    url.startsWith("/") ||
    url.includes(".supabase.co") ||
    url.includes("images.unsplash.com")
  );
}

function allEqual(values: string[]): boolean {
  if (values.length < 2) return false;
  return values.every((v) => v === values[0]);
}

export function CompareSquadsWorkspace({
  initialRequestedListings,
  hasExplicitIds,
  requestedIdsMissingCount,
  initialCatalog,
  duplicateCollapsedCount,
}: CompareSquadsWorkspaceProps) {
  const initialSnapshots = useMemo(
    () =>
      hasExplicitIds && initialRequestedListings.length > 0
        ? initialRequestedListings.map(listingToCompareSnapshot)
        : [],
    [hasExplicitIds, initialRequestedListings]
  );

  const [items, setItems] = useState<CompareSquadSnapshot[]>(initialSnapshots);
  const [catalog, setCatalog] = useState<Listing[]>(initialCatalog);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [copiedLink, setCopiedLink] = useState(false);
  const [onlyDifferences, setOnlyDifferences] = useState(false);

  // Picker filters
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerDevice, setPickerDevice] = useState<PickerDeviceFilter>("all");

  const syncBrowserUrl = useCallback((nextItems: CompareSquadSnapshot[]) => {
    if (typeof window === "undefined") return;
    const nextPath = buildCompareUrlPath(nextItems.map((i) => i.id));
    const currentPath = `${window.location.pathname}${window.location.search}`;
    if (currentPath !== nextPath) {
      window.history.replaceState(null, "", nextPath);
    }
  }, []);

  const initialRequestedKey = initialRequestedListings.map((l) => l.id).join(",");

  // Hydrate URL ?ids= into localStorage, or hydrate localStorage snapshots + enrich with live catalog
  useEffect(() => {
    let active = true;

    if (hasExplicitIds) {
      if (initialRequestedListings.length > 0) {
        const next = replaceCompareListings(initialRequestedListings);
        setItems(next);
        syncBrowserUrl(next);
      } else {
        setItems([]);
      }
      return;
    }

    const stored = readCompareSquads();
    if (stored.length > 0) {
      const byId = new Map(initialCatalog.map((l) => [l.id, l]));
      const enriched = stored.map((snap) => {
        const live = byId.get(snap.id);
        return live ? listingToCompareSnapshot(live) : snap;
      });
      setItems(enriched);
      replaceCompareSnapshots(enriched);
      syncBrowserUrl(enriched);

      // Fetch any stored IDs missing from the initial catalog page so Value Index & images stay live
      const missingIds = stored
        .filter((s) => !byId.has(s.id))
        .map((s) => s.id);
      if (missingIds.length > 0) {
        fetch(`/api/listings?ids=${encodeURIComponent(missingIds.join(","))}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (!active || !Array.isArray(data?.listings)) return;
            const liveMap = new Map<string, Listing>(
              data.listings.map((l: Listing) => [l.id, l])
            );
            const updated = stored.map((snap) => {
              const live = liveMap.get(snap.id) || byId.get(snap.id);
              return live ? listingToCompareSnapshot(live) : snap;
            });
            setItems(updated);
            replaceCompareSnapshots(updated);
          })
          .catch(() => {});
      }
    }

    return () => {
      active = false;
    };
  }, [hasExplicitIds, initialRequestedKey, initialRequestedListings, initialCatalog, syncBrowserUrl]);

  // Listen for compare-tray updates triggered elsewhere on the site
  useEffect(() => {
    const onCompareSync = () => {
      const next = readCompareSquads();
      setItems(next);
    };
    window.addEventListener("efm:compare-updated", onCompareSync);
    window.addEventListener("storage", onCompareSync);
    return () => {
      window.removeEventListener("efm:compare-updated", onCompareSync);
      window.removeEventListener("storage", onCompareSync);
    };
  }, []);

  const refreshCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError("");
    try {
      const res = await fetch("/api/listings?limit=48&sortBy=newest");
      if (!res.ok) throw new Error("Could not load live squad catalog.");
      const data = await res.json();
      const raw = Array.isArray(data?.listings) ? data.listings : [];
      setCatalog(groupDuplicateReposts(raw).primary);
    } catch (err: any) {
      setCatalogError(err?.message || "Could not load live squad catalog.");
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  const handleToggleSquad = (listing: Listing) => {
    const res = toggleCompareListing(listing);
    setItems(res.items);
    syncBrowserUrl(res.items);
  };

  const handleRemoveSquad = (id: string) => {
    const next = items.filter((i) => i.id !== id);
    replaceCompareSnapshots(next);
    setItems(next);
    syncBrowserUrl(next);
  };

  const handleClearAll = () => {
    clearCompareSquads();
    setItems([]);
    setOnlyDifferences(false);
    syncBrowserUrl([]);
  };

  const applyPresetMatchup = (mode: "ovr" | "budget" | "coins" | "unlinked") => {
    if (catalog.length === 0) return;
    let sorted = [...catalog];
    if (mode === "ovr") {
      sorted.sort(
        (a, b) => (b.overall_team_strength || 0) - (a.overall_team_strength || 0)
      );
    } else if (mode === "budget") {
      const underBudget = sorted.filter(
        (l) => Number(l.price || 0) > 0 && Number(l.price) <= 3500
      );
      sorted = (underBudget.length >= 2 ? underBudget : sorted).sort(
        (a, b) => a.price - b.price
      );
    } else if (mode === "coins") {
      sorted.sort((a, b) => (b.coin_balance || 0) - (a.coin_balance || 0));
    } else if (mode === "unlinked") {
      const unlinked = sorted.filter((l) => l.konami_id_status === "unlinked");
      sorted = (unlinked.length >= 2 ? unlinked : sorted).sort(
        (a, b) => (b.overall_team_strength || 0) - (a.overall_team_strength || 0)
      );
    }
    const chosen = sorted.slice(0, 3);
    const next = replaceCompareListings(chosen);
    setItems(next);
    syncBrowserUrl(next);
  };

  // Market comparable pool for Value Index & Fair Value computation
  const comparablesPool = useMemo(() => {
    const map = new Map<string, Listing>();
    for (const l of initialRequestedListings) map.set(l.id, l);
    for (const l of catalog) map.set(l.id, l);
    return Array.from(map.values()).map((l) => ({
      price: Number(l.price || 0),
      overall_team_strength: Number(l.overall_team_strength || 0),
      epic_players_count: Number(l.epic_players_count || 0),
      big_time_players_count: Number(l.big_time_players_count || 0),
      coin_balance: Number(l.coin_balance || 0),
      platform: l.platform,
      konami_id_status: l.konami_id_status,
    }));
  }, [initialRequestedListings, catalog]);

  const valuationsById = useMemo(() => {
    const out: Record<string, EnrichedCompareMetrics> = {};
    for (const sq of items) {
      out[sq.id] = computeCompareSnapshotValuation(sq, comparablesPool);
    }
    return out;
  }, [items, comparablesPool]);

  const winners = useMemo(
    () => computeCompareWinners(items, valuationsById),
    [items, valuationsById]
  );

  const bestValuePick = useMemo(
    () => computeBestValuePick(items, valuationsById),
    [items, valuationsById]
  );

  const catalogValuations = useMemo(() => {
    const out: Record<string, EnrichedCompareMetrics> = {};
    for (const l of catalog) {
      out[l.id] = computeCompareSnapshotValuation(
        listingToCompareSnapshot(l),
        comparablesPool
      );
    }
    return out;
  }, [catalog, comparablesPool]);

  const filteredCatalog = useMemo(() => {
    const selectedIds = new Set(items.map((i) => i.id));
    const q = pickerSearch.trim().toLowerCase();

    return catalog.filter((l) => {
      if (selectedIds.has(l.id)) return false;

      if (pickerDevice === "android" && l.platform !== "android") return false;
      if (pickerDevice === "ios" && l.platform !== "ios") return false;
      if (
        pickerDevice === "console" &&
        l.platform !== "playstation_4" &&
        l.platform !== "playstation_5" &&
        l.platform !== "xbox_one" &&
        l.platform !== "xbox_series_x" &&
        l.platform !== "pc_steam"
      ) {
        return false;
      }

      if (q) {
        const hay = [
          formatSmartListingTitle(l),
          l.title,
          l.manager_name || "",
          l.seller?.username || "",
          String(l.overall_team_strength),
          ...(Array.isArray(l.key_players_list) ? l.key_players_list : []),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [catalog, items, pickerSearch, pickerDevice]);

  const sharePath = buildCompareUrlPath(items.map((i) => i.id));
  const absoluteShareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}${sharePath}`
      : `https://www.efootballmarket.co.ke${sharePath}`;

  const handleCopyCompareLink = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(absoluteShareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    }
  };

  const whatsappClanHref = `https://api.whatsapp.com/send?text=${encodeURIComponent(
    `Help me pick on eFootballMarket:\n${items
      .map(
        (sq, idx) =>
          `${idx + 1}. ${sq.overall_team_strength} OVR · ${
            sq.epic_players_count + sq.big_time_players_count
          } Epics · ${formatCurrency(sq.price, sq.currency)} (Value ${
            valuationsById[sq.id]?.valueIndex.score ?? "-"
          }/100)`
      )
      .join("\n")}\nCompare side-by-side: ${absoluteShareUrl}`
  )}`;

  // Row equality flags for "Only Show Differences"
  const stickyLabelClass =
    "sticky left-0 z-10 p-3.5 font-semibold text-sx-muted bg-sx-canvas [box-shadow:inset_-1px_0_0_var(--sx-border)]";
  const rowHidden = useMemo(() => {
    if (!onlyDifferences || items.length < 2) {
      return {
        ovr: false,
        epics: false,
        perEpic: false,
        players: false,
        coins: false,
        platform: false,
        division: false,
        handover: false,
        seller: false,
      };
    }

    return {
      ovr: allEqual(items.map((i) => String(i.overall_team_strength))),
      epics: allEqual(
        items.map((i) => `${i.epic_players_count}:${i.big_time_players_count}`)
      ),
      perEpic: allEqual(
        items.map((i) => {
          const t = i.epic_players_count + i.big_time_players_count;
          return t > 0 && i.price > 0 ? String(Math.round(i.price / t)) : "-";
        })
      ),
      players: allEqual(
        items.map((i) =>
          (Array.isArray(i.key_players_list) ? i.key_players_list : [])
            .slice(0, 5)
            .join("|")
        )
      ),
      coins: allEqual(items.map((i) => `${i.coin_balance}:${i.gp_balance}`)),
      platform: allEqual(
        items.map(
          (i) => `${i.platform}:${i.primary_playstyle}:${i.manager_name || ""}`
        )
      ),
      division: allEqual(
        items.map((i) =>
          String(Math.min(i.highest_division || 10, i.current_division || 10))
        )
      ),
      handover: allEqual(
        items.map((i) => `${i.konami_id_status}:${Boolean(i.allows_swap)}`)
      ),
      seller: allEqual(
        items.map(
          (i) =>
            `${i.sellerUsername || ""}:${Boolean(i.isVerifiedSeller)}:${
              i.completedSalesCount || 0
            }`
        )
      ),
    };
  }, [onlyDifferences, items]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-8 pb-24 w-full space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-sx-border pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-sx-green-text font-bold">
            <Scale className="w-3.5 h-3.5" />
            <span>Side-by-Side Squad Comparison</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-sx-ink font-display tracking-tight">
            Compare Squads ({items.length}/{MAX_COMPARE_SQUADS})
          </h1>
          <p className="text-xs sm:text-sm text-sx-muted max-w-2xl">
            Prices are set by sellers. Value Index blends live Kenya market comps, OVR, Epics, Coins, and Konami ID readiness; green highlights show column leaders.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {items.length >= 1 && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyCompareLink}
              >
                {copiedLink ? (
                  <Check className="w-3.5 h-3.5 text-sx-green-text" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedLink ? "Link Copied" : "Copy Link"}</span>
              </Button>
              <a
                href={whatsappClanHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-sx-green-tint hover:bg-sx-green text-sx-green-text hover:text-white border border-sx-green-border text-xs font-bold transition-colors"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Ask Clan</span>
              </a>
              <Button type="button" variant="ghost" size="sm" onClick={handleClearAll}>
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear All</span>
              </Button>
            </>
          )}
          <Link href="/browse">
            <Button variant="outline" size="sm">
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Browse</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* Missing URL Squad Notice */}
      {requestedIdsMissingCount > 0 && (
        <div className="p-3.5 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-amber-text flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>
            {requestedIdsMissingCount === 1
              ? "1 linked squad from this comparison URL has already been sold or removed."
              : `${requestedIdsMissingCount} linked squads from this comparison URL have already been sold or removed.`}
          </span>
        </div>
      )}

      {/* Best Value Pick + Presets & Differences Controls */}
      {items.length >= 2 && (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 rounded-2xl bg-sx-green-tint border border-sx-green-border">
          {bestValuePick ? (
            <div className="flex items-start gap-2.5 text-xs">
              <Award className="w-5 h-5 text-sx-green-text shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-sx-green-text block">
                  Highest Value Index Leader
                </span>
                <p className="text-sm font-extrabold text-sx-ink font-display leading-snug">
                  {bestValuePick.snapshot.title}{" "}
                  <span className="font-mono text-sx-green-text">
                    ({formatCurrency(bestValuePick.snapshot.price, bestValuePick.snapshot.currency)})
                  </span>
                </p>
                <p className="text-xs text-sx-ink-soft">
                  {bestValuePick.reasons.join(" · ")}
                </p>
              </div>
            </div>
          ) : (
            <div />
          )}

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setOnlyDifferences((prev) => !prev)}
              aria-pressed={onlyDifferences}
              className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                onlyDifferences
                  ? "bg-sx-contrast text-sx-contrast-fg border-sx-contrast"
                  : "bg-sx-canvas text-sx-ink border-sx-border-strong hover:border-sx-ink"
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Only Show Differences</span>
            </button>
            {bestValuePick && (
              <Link href={`/pay/${bestValuePick.snapshot.id}`}>
                <Button variant="primary" size="sm">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Buy Pick ({formatCurrency(bestValuePick.snapshot.price, bestValuePick.snapshot.currency)})</span>
                </Button>
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Comparison Matrix Table */}
      {items.length > 0 ? (
        <div className="overflow-x-auto rounded-2xl border border-sx-border bg-sx-canvas shadow-panel">
          <table className="w-full min-w-[560px] border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-sx-border bg-sx-subtle">
                <th className="sticky left-0 z-10 w-40 sm:w-44 p-3.5 sm:p-4 align-top bg-sx-canvas [box-shadow:inset_-1px_0_0_var(--sx-border)] font-mono text-[11px] uppercase tracking-wider text-sx-muted">
                  Squad Spec
                </th>
                {items.map((sq) => {
                  const canOptimize = canOptimizeImageUrl(sq.thumbUrl);
                  const imgFailed = Boolean(failedImages[sq.id]);
                  return (
                    <th
                      key={sq.id}
                      className="p-3.5 sm:p-4 align-top min-w-[180px] sm:min-w-[215px] border-l border-sx-border"
                    >
                      <div className="space-y-2.5">
                        <div className="relative aspect-[16/10] rounded-xl overflow-hidden bg-sx-stone border border-sx-border">
                          {sq.thumbUrl && !imgFailed ? (
                            <Image
                              src={sq.thumbUrl}
                              alt={sq.title}
                              fill
                              sizes="240px"
                              unoptimized={!canOptimize}
                              onError={() =>
                                setFailedImages((prev) => ({ ...prev, [sq.id]: true }))
                              }
                              className="object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center font-mono font-bold text-sx-green-text">
                              {sq.overall_team_strength} OVR
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveSquad(sq.id)}
                            title="Remove from comparison"
                            aria-label={`Remove ${sq.title}`}
                            className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-red-600 transition-colors cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="space-y-1">
                          <Link
                            href={`/listings/${sq.id}`}
                            className="font-bold text-sx-ink hover:text-sx-green-text line-clamp-2 leading-snug block font-display"
                          >
                            {sq.title}
                          </Link>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-base font-extrabold font-mono text-sx-ink">
                              {formatCurrency(sq.price, sq.currency)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-sx-border">
              {/* Value Index (0-100) */}
              <tr>
                <td className={stickyLabelClass}>
                  Value Index
                </td>
                {items.map((sq) => {
                  const val = valuationsById[sq.id];
                  const score = val?.valueIndex.score ?? 50;
                  const win =
                    winners.highestValueIndex !== null &&
                    score === winners.highestValueIndex;
                  return (
                    <td
                      key={sq.id}
                      className={`p-3.5 border-l border-sx-border ${
                        win ? "bg-sx-green-tint text-sx-green-text font-bold" : "text-sx-ink"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-mono font-bold">
                        <Award className="w-3.5 h-3.5 shrink-0 text-sx-green-text" />
                        <span>{score}/100</span>
                        {win && <Trophy className="w-3.5 h-3.5 shrink-0" />}
                      </div>
                      <span className="block text-[11px] font-medium text-sx-ink-soft mt-0.5">
                        {val?.valueIndex.grade}
                        {val?.fairValue.verdictLabel ? ` · ${val.fairValue.verdictLabel}` : ""}
                      </span>
                    </td>
                  );
                })}
              </tr>

              {/* Purchase Price */}
              <tr>
                <td className={stickyLabelClass}>
                  Seller Ask (KES)
                </td>
                {items.map((sq) => {
                  const win =
                    winners.lowestPrice !== null && sq.price === winners.lowestPrice;
                  const fv = valuationsById[sq.id]?.fairValue;
                  return (
                    <td
                      key={sq.id}
                      className={`p-3.5 border-l border-sx-border font-mono font-bold ${
                        win ? "bg-sx-green-tint text-sx-green-text" : "text-sx-ink"
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span>{formatCurrency(sq.price, sq.currency)}</span>
                        {win && <Trophy className="w-3.5 h-3.5 shrink-0" />}
                      </div>
                      {fv && (
                        <span className="block font-sans text-[11px] font-medium text-sx-muted mt-0.5">
                          Est. Market ~{formatCurrency(fv.fairPriceKes, sq.currency)}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>

              {/* Collective OVR */}
              {!rowHidden.ovr && (
                <tr>
                  <td className={stickyLabelClass}>
                    Collective Strength
                  </td>
                  {items.map((sq) => {
                    const win =
                      winners.highestOvr !== null &&
                      sq.overall_team_strength === winners.highestOvr;
                    return (
                      <td
                        key={sq.id}
                        className={`p-3.5 border-l border-sx-border font-mono font-bold ${
                          win ? "bg-sx-green-tint text-sx-green-text" : "text-sx-ink"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span>{sq.overall_team_strength} OVR</span>
                          {win && <Trophy className="w-3.5 h-3.5 shrink-0" />}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              )}

              {/* Epic + Big Time Stack */}
              {!rowHidden.epics && (
                <tr>
                  <td className={stickyLabelClass}>
                    Epic + Big Time Cards
                  </td>
                  {items.map((sq) => {
                    const total = sq.epic_players_count + sq.big_time_players_count;
                    const win =
                      winners.mostStackedCards !== null &&
                      total === winners.mostStackedCards;
                    return (
                      <td
                        key={sq.id}
                        className={`p-3.5 border-l border-sx-border font-mono font-bold ${
                          win ? "bg-sx-green-tint text-sx-green-text" : "text-sx-ink"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-sx-amber-text shrink-0" />
                          <span>
                            {total} ({sq.epic_players_count}E / {sq.big_time_players_count}BT)
                          </span>
                          {win && <Trophy className="w-3.5 h-3.5 shrink-0" />}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              )}

              {/* KES per Epic/Big Time Card */}
              {!rowHidden.perEpic && (
                <tr>
                  <td className={stickyLabelClass}>
                    Cost per Epic/BT
                  </td>
                  {items.map((sq) => {
                    const total = sq.epic_players_count + sq.big_time_players_count;
                    const perEpic =
                      total > 0 && sq.price > 0 ? Math.round(sq.price / total) : null;
                    const win =
                      perEpic !== null &&
                      winners.lowestKesPerEpic !== null &&
                      perEpic === winners.lowestKesPerEpic;
                    return (
                      <td
                        key={sq.id}
                        className={`p-3.5 border-l border-sx-border font-mono font-semibold ${
                          win ? "bg-sx-green-tint text-sx-green-text" : "text-sx-ink"
                        }`}
                      >
                        {perEpic !== null ? (
                          <div className="flex items-center gap-1.5">
                            <span>KES {perEpic.toLocaleString("en-KE")} / card</span>
                            {win && <Trophy className="w-3.5 h-3.5 shrink-0" />}
                          </div>
                        ) : (
                          <span className="text-xs text-sx-muted font-sans">&mdash;</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              )}

              {/* Reported Key Players */}
              {!rowHidden.players && (
                <tr>
                  <td className={stickyLabelClass}>
                    Key Players (Seller)
                  </td>
                  {items.map((sq) => {
                    const players = Array.isArray(sq.key_players_list)
                      ? sq.key_players_list.filter(Boolean)
                      : [];
                    return (
                      <td key={sq.id} className="p-3.5 border-l border-sx-border">
                        {players.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {players.slice(0, 5).map((p, idx) => (
                              <span
                                key={idx}
                                className="px-2 py-0.5 rounded bg-sx-stone border border-sx-border text-[11px] font-medium text-sx-ink-soft"
                              >
                                {p}
                              </span>
                            ))}
                            {players.length > 5 && (
                              <span className="px-1.5 py-0.5 text-[11px] text-sx-muted font-mono">
                                +{players.length - 5}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-sx-muted">Not listed</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              )}

              {/* Coins & GP */}
              {!rowHidden.coins && (
                <tr>
                  <td className={stickyLabelClass}>
                    Coins &amp; GP Balance
                  </td>
                  {items.map((sq) => {
                    const win =
                      winners.mostCoins !== null && sq.coin_balance === winners.mostCoins;
                    return (
                      <td
                        key={sq.id}
                        className={`p-3.5 border-l border-sx-border font-mono ${
                          win ? "bg-sx-green-tint text-sx-green-text font-bold" : "text-sx-ink"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span>
                            {formatCompactNumber(sq.coin_balance)} Coins &middot;{" "}
                            {formatCompactNumber(sq.gp_balance)} GP
                          </span>
                          {win && <Trophy className="w-3.5 h-3.5 shrink-0" />}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              )}

              {/* Platform & Playstyle */}
              {!rowHidden.platform && (
                <tr>
                  <td className={stickyLabelClass}>
                    Platform &amp; Playstyle
                  </td>
                  {items.map((sq) => (
                    <td key={sq.id} className="p-3.5 border-l border-sx-border text-sx-ink">
                      <span className="font-semibold block">
                        {getPlatformLabel(sq.platform)}
                      </span>
                      <span className="text-xs text-sx-muted">
                        {getPlaystyleLabel(sq.primary_playstyle)}
                        {sq.manager_name ? ` · ${sq.manager_name}` : ""}
                      </span>
                    </td>
                  ))}
                </tr>
              )}

              {/* Peak Division */}
              {!rowHidden.division && (
                <tr>
                  <td className={stickyLabelClass}>
                    Peak Division
                  </td>
                  {items.map((sq) => {
                    const peak = Math.min(
                      sq.highest_division || 10,
                      sq.current_division || 10
                    );
                    const win = winners.bestDiv !== null && peak === winners.bestDiv;
                    return (
                      <td
                        key={sq.id}
                        className={`p-3.5 border-l border-sx-border font-mono font-semibold ${
                          win ? "bg-sx-green-tint text-sx-green-text" : "text-sx-ink"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span>Division {peak}</span>
                          {win && <Trophy className="w-3.5 h-3.5 shrink-0" />}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              )}

              {/* Konami ID & Swap */}
              {!rowHidden.handover && (
                <tr>
                  <td className={stickyLabelClass}>
                    Handover &amp; Swap
                  </td>
                  {items.map((sq) => {
                    const k = getKonamiIdStatusInfo(sq.konami_id_status);
                    const isUnlinked = sq.konami_id_status === "unlinked";
                    return (
                      <td key={sq.id} className="p-3.5 border-l border-sx-border space-y-1">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            isUnlinked ? "text-sx-green-text" : "text-sx-amber-text"
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          {k.label}
                        </span>
                        <span className="block text-[11px] text-sx-muted">
                          {sq.allows_swap
                            ? "Historical Swap Preference (Paused)"
                            : "Cash Sale Only"}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              )}

              {/* Seller & ID Verification */}
              {!rowHidden.seller && (
                <tr>
                  <td className={stickyLabelClass}>
                    Seller Status
                  </td>
                  {items.map((sq) => {
                    const username = sanitizePublicUsername(sq.sellerUsername);
                    const profileHref =
                      sq.publicStorefrontPath ||
                      (sq.sellerId
                        ? getPublicStorefrontPath(sq.sellerId, sq.sellerUsername)
                        : "/browse");
                    const sales = Number(sq.completedSalesCount || 0);
                    return (
                      <td key={sq.id} className="p-3.5 border-l border-sx-border space-y-1">
                        <Link
                          href={profileHref}
                          className="block text-xs font-bold text-sx-ink hover:text-sx-green-text hover:underline"
                        >
                          @{username}
                        </Link>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                            sales > 0 || sq.isVerifiedSeller
                              ? "text-sx-green-text"
                              : "text-sx-muted"
                          }`}
                        >
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                          {sales > 0
                            ? `Proven (${sales} Escrow Sales)`
                            : sq.isVerifiedSeller
                            ? "ID & Phone Checked"
                            : "Escrow Protected"}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              )}

              {/* Action Row */}
              <tr className="bg-sx-subtle">
                <td className="sticky left-0 z-10 p-4 font-semibold text-sx-ink bg-sx-canvas [box-shadow:inset_-1px_0_0_var(--sx-border)]">
                  Escrow Checkout
                  <span className="block text-[11px] font-normal text-sx-muted mt-0.5">
                    KES 0 Buyer Fee · Till 1572931
                  </span>
                </td>
                {items.map((sq) => (
                  <td key={sq.id} className="p-4 border-l border-sx-border space-y-2">
                    <Link href={`/pay/${sq.id}`} className="block">
                      <Button variant="primary" size="sm" className="w-full">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Buy {formatCurrency(sq.price, sq.currency)}</span>
                      </Button>
                    </Link>
                    <Link href={`/listings/${sq.id}`} className="block">
                      <Button variant="outline" size="sm" className="w-full">
                        <span>Inspect Full Roster</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Button>
                    </Link>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-2xl bg-sx-subtle border border-sx-border p-6 sm:p-8 text-center space-y-4">
          <Scale className="w-8 h-8 text-sx-green-text mx-auto" />
          <h2 className="text-lg font-bold text-sx-ink font-display">
            Pick 2 to 4 Squads Below to Compare Side-by-Side
          </h2>
          <p className="text-xs sm:text-sm text-sx-muted max-w-md mx-auto">
            Tap <strong>+ Add to Compare</strong> on any live squad below, or load an instant 3-squad matchup in one tap:
          </p>
          {catalog.length >= 2 && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => applyPresetMatchup("ovr")}
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>Compare Top OVR Squads</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => applyPresetMatchup("budget")}
              >
                <span>Compare Lowest Price</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => applyPresetMatchup("coins")}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Compare Most Coins</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => applyPresetMatchup("unlinked")}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Unlinked Clean IDs</span>
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Deduplicated Live Catalog Picker right on /compare */}
      {items.length < MAX_COMPARE_SQUADS && (
        <section className="space-y-4 pt-2">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-sx-ink font-display">
                {items.length === 0
                  ? "Select Live Squads to Compare"
                  : `Add Another Squad (${MAX_COMPARE_SQUADS - items.length} slot${
                      MAX_COMPARE_SQUADS - items.length === 1 ? "" : "s"
                    } left)`}
              </h2>
              {duplicateCollapsedCount > 0 && (
                <p className="text-[11px] text-sx-muted">
                  Showing {catalog.length} distinct squads ({duplicateCollapsedCount} identical seller repost{duplicateCollapsedCount === 1 ? "" : "s"} collapsed).
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-sx-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="compare-picker-search"
                  type="search"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Search player, manager, OVR..."
                  className="h-9 pl-8 pr-3 rounded-lg bg-sx-stone border border-sx-border-strong focus:bg-sx-canvas focus:border-sx-ink text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none w-52 sm:w-60"
                />
              </div>

              {(
                [
                  { id: "all", label: "All" },
                  { id: "android", label: "Android" },
                  { id: "ios", label: "iOS" },
                  { id: "console", label: "Console / PC" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPickerDevice(tab.id)}
                  className={`h-9 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    pickerDevice === tab.id
                      ? "bg-sx-contrast text-sx-contrast-fg border-sx-contrast"
                      : "bg-sx-canvas text-sx-ink border-sx-border hover:border-sx-border-strong"
                  }`}
                >
                  {tab.label}
                </button>
              ))}

              <Link
                href="/browse"
                className="text-xs font-semibold text-sx-green-text hover:underline pl-1"
              >
                Full Marketplace &rarr;
              </Link>
            </div>
          </div>

          {loadingCatalog ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-28 rounded-xl bg-sx-stone animate-pulse" />
              ))}
            </div>
          ) : catalogError ? (
            <div className="rounded-xl bg-sx-red-tint border border-sx-red-border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-sx-red-text font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{catalogError}</span>
              </div>
              <Button variant="secondary" size="sm" onClick={() => void refreshCatalog()}>
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </Button>
            </div>
          ) : filteredCatalog.length === 0 ? (
            <div className="rounded-xl bg-sx-subtle border border-sx-border p-5 text-center space-y-2">
              <p className="text-xs text-sx-muted">
                No additional live squads match that filter right now.
              </p>
              {(pickerSearch || pickerDevice !== "all") && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setPickerSearch("");
                    setPickerDevice("all");
                  }}
                >
                  Reset Picker Filters
                </Button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {filteredCatalog.slice(0, 12).map((sq) => {
                const thumb =
                  sq.images?.find((img) => img.is_primary)?.image_url ||
                  sq.images?.[0]?.image_url;
                const smart = formatSmartListingTitle(sq);
                const canOpt = canOptimizeImageUrl(thumb);
                const thumbFailed = Boolean(failedImages[`pick_${sq.id}`]);
                const val = catalogValuations[sq.id];

                return (
                  <div
                    key={sq.id}
                    className="rounded-xl bg-sx-subtle border border-sx-border p-3 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-center gap-3">
                      <div className="relative w-14 h-12 rounded-lg overflow-hidden bg-sx-stone border border-sx-border shrink-0 flex items-center justify-center">
                        {thumb && !thumbFailed ? (
                          <Image
                            src={thumb}
                            alt={smart}
                            fill
                            sizes="56px"
                            unoptimized={!canOpt}
                            onError={() =>
                              setFailedImages((prev) => ({
                                ...prev,
                                [`pick_${sq.id}`]: true,
                              }))
                            }
                            className="object-cover"
                          />
                        ) : (
                          <span className="text-[10px] font-mono font-bold text-sx-green-text">
                            {sq.overall_team_strength}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-sx-ink line-clamp-2 leading-tight">
                          {smart}
                        </p>
                        <p className="text-[11px] text-sx-muted font-mono mt-0.5">
                          {getShortPlatformLabel(sq.platform)} &middot;{" "}
                          {sq.overall_team_strength} OVR
                          {sq.epic_players_count > 0
                            ? ` · ${sq.epic_players_count} Epics`
                            : ""}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="text-xs font-mono font-extrabold text-sx-green-text">
                            {formatCurrency(sq.price, sq.currency)}
                          </span>
                          {val && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sx-canvas border border-sx-border text-sx-ink">
                              V{val.valueIndex.score}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => handleToggleSquad(sq)}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add to Compare</span>
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

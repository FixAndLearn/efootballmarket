"use client";

import { Button } from "@/components/ui/Button";
import { parseSquadQuery } from "@/lib/search/parseSquadQuery";
import {
  matchesListingFacet,
  type BrowseFacetEntry,
  type BrowseFacetsSummary,
} from "@/lib/marketplace/listingFilters";
import {
  ArrowUpDown,
  Loader2,
  Lock,
  Repeat2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";

export interface ListingFiltersProps {
  facetCatalog?: BrowseFacetEntry[];
  facets?: BrowseFacetsSummary;
  facetCatalogTruncated?: boolean;
}

export function ListingFilters({
  facetCatalog = [],
  facets,
  facetCatalogTruncated = false,
}: ListingFiltersProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const idPrefix = useId();

  const [search, setSearch] = useState(searchParams.get("search") || "");
  const [platform, setPlatform] = useState(searchParams.get("platform") || "all");
  const [playstyle, setPlaystyle] = useState(searchParams.get("playstyle") || "all");
  const [konamiStatus, setKonamiStatus] = useState(searchParams.get("konami") || "");
  const [minStrength, setMinStrength] = useState(searchParams.get("minStrength") || "");
  const [minEpics, setMinEpics] = useState(searchParams.get("minEpics") || "");
  const [minCoins, setMinCoins] = useState(searchParams.get("minCoins") || "");
  const [allowsSwap, setAllowsSwap] = useState(searchParams.get("swap") === "1");
  const [manager, setManager] = useState(searchParams.get("manager") || "");
  const [minPrice, setMinPrice] = useState(searchParams.get("minPrice") || "");
  const [maxPrice, setMaxPrice] = useState(searchParams.get("maxPrice") || "");
  const [sortBy, setSortBy] = useState(searchParams.get("sortBy") || "newest");
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const mobileFilterTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileFilterCloseRef = useRef<HTMLButtonElement>(null);
  const desktopSearchRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);
  const drawerSearchRef = useRef<HTMLInputElement>(null);
  const desktopMinPriceRef = useRef<HTMLInputElement>(null);
  const desktopMaxPriceRef = useRef<HTMLInputElement>(null);
  const desktopManagerRef = useRef<HTMLInputElement>(null);
  const didHydratePreTypedRef = useRef(false);
  const [isHydrated, setIsHydrated] = useState(false);

  useEffect(() => {
    setIsHydrated(true);
  }, []);

  const syncStateFromSearchParams = useCallback(() => {
    setSearch(searchParams.get("search") || "");
    setPlatform(searchParams.get("platform") || "all");
    setPlaystyle(searchParams.get("playstyle") || "all");
    setKonamiStatus(searchParams.get("konami") || "");
    setMinStrength(searchParams.get("minStrength") || "");
    setMinEpics(searchParams.get("minEpics") || "");
    setMinCoins(searchParams.get("minCoins") || "");
    setAllowsSwap(searchParams.get("swap") === "1");
    setManager(searchParams.get("manager") || "");
    setMinPrice(searchParams.get("minPrice") || "");
    setMaxPrice(searchParams.get("maxPrice") || "");
    setSortBy(searchParams.get("sortBy") || "newest");
  }, [searchParams]);

  useEffect(() => {
    if (!didHydratePreTypedRef.current) {
      didHydratePreTypedRef.current = true;
      const preTypedSearch =
        desktopSearchRef.current?.value || mobileSearchRef.current?.value || "";
      const initialSearch = searchParams.get("search") || "";
      if (preTypedSearch && preTypedSearch !== initialSearch) {
        setSearch(preTypedSearch);
        return;
      }
    }
    syncStateFromSearchParams();
  }, [syncStateFromSearchParams, searchParams]);

  const closeMobileDrawerWithoutApply = useCallback(() => {
    syncStateFromSearchParams();
    setIsMobileDrawerOpen(false);
  }, [syncStateFromSearchParams]);

  useEffect(() => {
    if (!isMobileDrawerOpen) return;
    const previousOverflow = document.body.style.overflow;
    const triggerElement = mobileFilterTriggerRef.current;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => mobileFilterCloseRef.current?.focus(), 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMobileDrawerWithoutApply();
        triggerElement?.focus();
        return;
      }
      if (event.key !== "Tab") return;

      const dialog = document.getElementById("mobile-squad-filter-dialog");
      const focusable = dialog?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      triggerElement?.focus();
    };
  }, [isMobileDrawerOpen, closeMobileDrawerWithoutApply]);

  const hasMinPrice = minPrice.trim() !== "" && Number.isFinite(Number(minPrice));
  const hasMaxPrice = maxPrice.trim() !== "" && Number.isFinite(Number(maxPrice));
  const isPriceRangeInvalid =
    hasMinPrice && hasMaxPrice && Number(minPrice) > Number(maxPrice);

  const activeFiltersCount = [
    search.trim() ? 1 : 0,
    platform && platform !== "all" ? 1 : 0,
    playstyle && playstyle !== "all" ? 1 : 0,
    konamiStatus ? 1 : 0,
    minStrength ? 1 : 0,
    minEpics ? 1 : 0,
    minCoins ? 1 : 0,
    allowsSwap ? 1 : 0,
    manager.trim() ? 1 : 0,
    minPrice ? 1 : 0,
    maxPrice ? 1 : 0,
  ].reduce((a, b) => a + b, 0);

  const liveMatchCount = useMemo(() => {
    if (facetCatalogTruncated || facetCatalog.length === 0 || isPriceRangeInvalid) {
      return null;
    }

    let effectiveSearch = search.trim();
    let effectivePlatform = platform;
    let effectiveMinPrice = hasMinPrice ? Number(minPrice) : undefined;
    let effectiveMaxPrice = hasMaxPrice ? Number(maxPrice) : undefined;
    let effectiveMinStrength = minStrength ? Number(minStrength) : undefined;
    let effectiveMinEpics = minEpics ? Number(minEpics) : undefined;
    let effectiveMinCoins = minCoins ? Number(minCoins) : undefined;
    let effectiveSwap = allowsSwap;

    if (effectiveSearch) {
      const parsed = parseSquadQuery(effectiveSearch);
      if (parsed.hasStructuredFilters) {
        effectiveSearch = parsed.searchText;
        if (parsed.platform && effectivePlatform === "all") {
          effectivePlatform = parsed.platform;
        }
        if (parsed.minPrice !== undefined && effectiveMinPrice === undefined) {
          effectiveMinPrice = parsed.minPrice;
        }
        if (parsed.maxPrice !== undefined && effectiveMaxPrice === undefined) {
          effectiveMaxPrice = parsed.maxPrice;
        }
        if (parsed.minStrength !== undefined && effectiveMinStrength === undefined) {
          effectiveMinStrength = parsed.minStrength;
        }
        if (parsed.minEpics !== undefined && effectiveMinEpics === undefined) {
          effectiveMinEpics = parsed.minEpics;
        }
        if (parsed.minCoins !== undefined && effectiveMinCoins === undefined) {
          effectiveMinCoins = parsed.minCoins;
        }
        if (parsed.allowsSwap) {
          effectiveSwap = true;
        }
      }
    }

    let count = 0;
    for (const entry of facetCatalog) {
      if (
        matchesListingFacet(entry, {
          search: effectiveSearch || undefined,
          platform: effectivePlatform,
          playstyle,
          konamiStatus: konamiStatus || undefined,
          minPrice: effectiveMinPrice,
          maxPrice: effectiveMaxPrice,
          minStrength: effectiveMinStrength,
          minEpics: effectiveMinEpics,
          minCoins: effectiveMinCoins,
          allowsSwap: effectiveSwap,
          manager: manager.trim() || undefined,
        })
      ) {
        count += 1;
      }
    }
    return count;
  }, [
    facetCatalogTruncated,
    facetCatalog,
    isPriceRangeInvalid,
    search,
    platform,
    playstyle,
    konamiStatus,
    hasMinPrice,
    minPrice,
    hasMaxPrice,
    maxPrice,
    minStrength,
    minEpics,
    minCoins,
    allowsSwap,
    manager,
  ]);

  const applyFilters = (customOverrides: Record<string, string> = {}) => {
    const isDesktopViewport =
      typeof window !== "undefined" && window.innerWidth >= 1024;
    const domSearch =
      (isMobileDrawerOpen
        ? drawerSearchRef.current?.value
        : isDesktopViewport
        ? desktopSearchRef.current?.value
        : mobileSearchRef.current?.value) || "";
    let finalSearch =
      customOverrides.search !== undefined
        ? customOverrides.search
        : search || domSearch;
    let finalPlatform =
      customOverrides.platform !== undefined ? customOverrides.platform : platform;
    let finalPlaystyle =
      customOverrides.playstyle !== undefined ? customOverrides.playstyle : playstyle;
    const finalKonami =
      customOverrides.konami !== undefined ? customOverrides.konami : konamiStatus;
    let finalMinStrength =
      customOverrides.minStrength !== undefined
        ? customOverrides.minStrength
        : minStrength;
    let finalMinEpics =
      customOverrides.minEpics !== undefined ? customOverrides.minEpics : minEpics;
    let finalMinCoins =
      customOverrides.minCoins !== undefined ? customOverrides.minCoins : minCoins;
    let finalSwap =
      customOverrides.swap !== undefined
        ? customOverrides.swap
        : allowsSwap
        ? "1"
        : "";
    const finalManager =
      customOverrides.manager !== undefined
        ? customOverrides.manager
        : manager ||
          (isDesktopViewport && !isMobileDrawerOpen
            ? desktopManagerRef.current?.value
            : "") ||
          "";
    let finalMinPrice =
      customOverrides.minPrice !== undefined
        ? customOverrides.minPrice
        : minPrice ||
          (isDesktopViewport && !isMobileDrawerOpen
            ? desktopMinPriceRef.current?.value
            : "") ||
          "";
    let finalMaxPrice =
      customOverrides.maxPrice !== undefined
        ? customOverrides.maxPrice
        : maxPrice ||
          (isDesktopViewport && !isMobileDrawerOpen
            ? desktopMaxPriceRef.current?.value
            : "") ||
          "";
    let finalSortBy =
      customOverrides.sortBy !== undefined ? customOverrides.sortBy : sortBy;

    if (finalSearch.trim()) {
      const parsed = parseSquadQuery(finalSearch);
      if (parsed.hasStructuredFilters) {
        finalSearch = parsed.searchText;
        if (parsed.platform && customOverrides.platform === undefined) {
          finalPlatform = parsed.platform;
        }
        if (parsed.minPrice !== undefined && customOverrides.minPrice === undefined) {
          finalMinPrice = String(parsed.minPrice);
        }
        if (parsed.maxPrice !== undefined && customOverrides.maxPrice === undefined) {
          finalMaxPrice = String(parsed.maxPrice);
        }
        if (parsed.minStrength !== undefined && customOverrides.minStrength === undefined) {
          finalMinStrength = String(parsed.minStrength);
        }
        if (parsed.minEpics !== undefined && customOverrides.minEpics === undefined) {
          finalMinEpics = String(parsed.minEpics);
        }
        if (parsed.minCoins !== undefined && customOverrides.minCoins === undefined) {
          finalMinCoins = String(parsed.minCoins);
        }
        if (parsed.allowsSwap && customOverrides.swap === undefined) {
          finalSwap = "1";
        }
        if (parsed.sortBy && customOverrides.sortBy === undefined) {
          finalSortBy = parsed.sortBy;
        }
      }
    }

    if (
      finalMinPrice.trim() &&
      finalMaxPrice.trim() &&
      Number.isFinite(Number(finalMinPrice)) &&
      Number.isFinite(Number(finalMaxPrice)) &&
      Number(finalMinPrice) > Number(finalMaxPrice)
    ) {
      return;
    }

    const params = new URLSearchParams();

    if (finalSearch.trim()) params.set("search", finalSearch.trim());
    if (finalPlatform && finalPlatform !== "all")
      params.set("platform", finalPlatform);
    if (finalPlaystyle && finalPlaystyle !== "all")
      params.set("playstyle", finalPlaystyle);
    if (finalKonami) params.set("konami", finalKonami);
    if (finalMinStrength) params.set("minStrength", finalMinStrength);
    if (finalMinEpics) params.set("minEpics", finalMinEpics);
    if (finalMinCoins) params.set("minCoins", finalMinCoins);
    if (finalSwap === "1") params.set("swap", "1");
    if (finalManager.trim()) params.set("manager", finalManager.trim());
    if (finalMinPrice) params.set("minPrice", finalMinPrice);
    if (finalMaxPrice) params.set("maxPrice", finalMaxPrice);
    if (finalSortBy && finalSortBy !== "newest") params.set("sortBy", finalSortBy);

    setIsMobileDrawerOpen(false);
    const qs = params.toString();
    startTransition(() => {
      router.push(qs ? `/browse?${qs}` : "/browse", { scroll: false });
    });
  };

  const commitIfDesktop = (overrides: Record<string, string>) => {
    if (!isMobileDrawerOpen && typeof window !== "undefined" && window.innerWidth >= 1024) {
      applyFilters(overrides);
    }
  };

  const resetFilters = () => {
    setSearch("");
    setPlatform("all");
    setPlaystyle("all");
    setKonamiStatus("");
    setMinStrength("");
    setMinEpics("");
    setMinCoins("");
    setAllowsSwap(false);
    setManager("");
    setMinPrice("");
    setMaxPrice("");
    setSortBy("newest");
    setIsMobileDrawerOpen(false);
    startTransition(() => {
      router.push("/browse", { scroll: false });
    });
  };

  const toggleQuickFilter = (key: string, value: string) => {
    const currentVal = searchParams.get(key);
    applyFilters({ [key]: currentVal === value ? "" : value });
  };

  const ovrPresets = ["3100", "3150", "3200", "3250"];
  const epicPresets = ["1", "3", "6", "10"];
  const notablePlayers =
    facets && facets.topPlayers.length > 0
      ? facets.topPlayers
      : [
          { label: "Messi", value: "Messi", count: 0 },
          { label: "Mbappe", value: "Mbappe", count: 0 },
          { label: "Del Piero", value: "Del Piero", count: 0 },
          { label: "Yamal", value: "Yamal", count: 0 },
          { label: "Sneijder", value: "Sneijder", count: 0 },
          { label: "Vitinha", value: "Vitinha", count: 0 },
        ];
  const notableManagers = facets?.topManagers || [];
  const priceCapPresets = [
    { label: "Under 1.5K", val: "1500" },
    { label: "Under 3K", val: "3000" },
    { label: "Under 5K", val: "5000" },
    { label: "Under 10K", val: "10000" },
  ];

  const mobileQuickChips = [
    {
      key: "maxPrice",
      val: "1500",
      label: "Under KES 1.5K",
      count: facets?.presetCounts.under1500,
    },
    {
      key: "maxPrice",
      val: "3000",
      label: "Under KES 3K",
      count: facets?.presetCounts.under3000,
    },
    {
      key: "minStrength",
      val: "3200",
      label: "3200+ OVR",
      count: facets?.presetCounts.ovr3200,
    },
    {
      key: "konami",
      val: "unlinked",
      label: "Unlinked ID",
      count: facets?.presetCounts.unlinked,
    },
    {
      key: "platform",
      val: "android",
      label: "Android",
      count: facets?.presetCounts.android,
    },
    {
      key: "platform",
      val: "ios",
      label: "iOS",
      count: facets?.presetCounts.ios,
    },
    {
      key: "swap",
      val: "1",
      label: "Swaps Paused",
      count: facets?.presetCounts.swap,
    },
  ].filter((chip) => chip.count === undefined || chip.count > 0 || searchParams.get(chip.key) === chip.val);

  const renderFilterFormFields = (scope: "desktop" | "drawer") => {
    const fieldId = (name: string) => `${idPrefix}-${scope}-${name}`;

    return (
      <div className="space-y-5 text-xs">
        {/* 1. Live Inventory Players & Smart Search */}
        <div>
          <label
            htmlFor={fieldId("search")}
            className="block text-[11px] font-bold uppercase tracking-wider text-sx-ink mb-2"
          >
            Live Players or Smart Query
          </label>
          <div className="relative mb-2">
            <Search className="w-3.5 h-3.5 text-sx-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={scope === "desktop" ? desktopSearchRef : drawerSearchRef}
              id={fieldId("search")}
              type="text"
              placeholder="e.g. Del Piero, ios under 3k..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyFilters({ search: e.currentTarget.value });
                }
              }}
              className="w-full min-h-[40px] pl-8 pr-8 py-2 bg-sx-canvas border border-sx-border focus:border-sx-green rounded-lg text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  commitIfDesktop({ search: "" });
                }}
                aria-label="Clear search query"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-sx-muted hover:text-sx-ink cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {notablePlayers.map((player) => {
              const isSelected = search.toLowerCase() === player.value.toLowerCase();
              return (
                <button
                  key={player.value}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    const next = isSelected ? "" : player.value;
                    setSearch(next);
                    commitIfDesktop({ search: next });
                  }}
                  className={`text-[11px] px-2.5 py-1 rounded-full border transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-sx-green border-sx-green text-white font-semibold"
                      : "bg-sx-canvas border-sx-border text-sx-ink hover:border-sx-border-strong"
                  }`}
                >
                  {player.label}
                  {player.count > 0 ? ` (${player.count})` : ""}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Platform */}
        <div className="pt-3 border-t border-sx-border">
          <label
            htmlFor={fieldId("platform")}
            className="block text-[11px] font-bold uppercase tracking-wider text-sx-ink mb-2"
          >
            Platform
          </label>
          <select
            id={fieldId("platform")}
            value={platform}
            onChange={(e) => {
              const val = e.target.value;
              setPlatform(val);
              commitIfDesktop({ platform: val });
            }}
            className="w-full min-h-[40px] bg-sx-canvas border border-sx-border rounded-lg px-3 py-2 text-xs font-medium text-sx-ink focus:outline-none focus:border-sx-green"
          >
            <option value="all">All Platforms</option>
            <option value="android">
              Android Mobile{facets ? ` (${facets.presetCounts.android})` : ""}
            </option>
            <option value="ios">
              iOS (iPhone / iPad){facets ? ` (${facets.presetCounts.ios})` : ""}
            </option>
            <option value="playstation_5">PlayStation 5</option>
            <option value="playstation_4">PlayStation 4</option>
            <option value="pc_steam">PC / Steam</option>
            <option value="xbox_series_x">Xbox Series X/S</option>
          </select>
        </div>

        {/* 3. Konami ID Transfer Status */}
        <div className="pt-3 border-t border-sx-border">
          <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sx-ink mb-2">
            <Lock className="w-3 h-3 text-sx-green-text" />
            <span>Konami ID Link Safety</span>
          </span>
          <div className="grid grid-cols-1 gap-1.5">
            {[
              { val: "", label: "Any Link Status" },
              {
                val: "unlinked",
                label: `Unlinked (Bind Your Own)${
                  facets ? ` · ${facets.presetCounts.unlinked}` : ""
                }`,
              },
              {
                val: "linked_changeable",
                label: `Konami ID Changeable${
                  facets ? ` · ${facets.presetCounts.changeable}` : ""
                }`,
              },
            ].map((opt) => {
              const active = konamiStatus === opt.val;
              return (
                <button
                  key={opt.val || "any"}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setKonamiStatus(opt.val);
                    commitIfDesktop({ konami: opt.val });
                  }}
                  className={`text-left px-3 py-2 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    active
                      ? "bg-sx-green text-white border-sx-green"
                      : "bg-sx-canvas border-sx-border text-sx-ink hover:border-sx-border-strong"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 4. Price (KES) */}
        <div className="pt-3 border-t border-sx-border space-y-2">
          <label
            htmlFor={fieldId("minPrice")}
            className="block text-[11px] font-bold uppercase tracking-wider text-sx-ink"
          >
            Price in KES
          </label>
          <div className="grid grid-cols-2 gap-2">
            <input
              ref={scope === "desktop" ? desktopMinPriceRef : undefined}
              id={fieldId("minPrice")}
              type="number"
              inputMode="numeric"
              aria-label="Minimum price in KES"
              min={0}
              step={1}
              placeholder="Min KES"
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyFilters({ minPrice: e.currentTarget.value });
                }
              }}
              className="w-full min-h-[40px] bg-sx-canvas border border-sx-border rounded-lg px-2.5 py-2 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green font-mono"
            />
            <input
              ref={scope === "desktop" ? desktopMaxPriceRef : undefined}
              id={fieldId("maxPrice")}
              type="number"
              inputMode="numeric"
              aria-label="Maximum price in KES"
              min={0}
              step={1}
              placeholder="Max KES"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyFilters({ maxPrice: e.currentTarget.value });
                }
              }}
              className="w-full min-h-[40px] bg-sx-canvas border border-sx-border rounded-lg px-2.5 py-2 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green font-mono"
            />
          </div>
          {isPriceRangeInvalid && (
            <p role="alert" className="text-[11px] font-medium text-sx-red-text">
              Minimum price must be less than or equal to maximum price.
            </p>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            {priceCapPresets.map((p) => (
              <button
                key={p.val}
                type="button"
                aria-pressed={maxPrice === p.val}
                onClick={() => {
                  const next = maxPrice === p.val ? "" : p.val;
                  setMaxPrice(next);
                  commitIfDesktop({ maxPrice: next });
                }}
                className={`py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                  maxPrice === p.val
                    ? "bg-sx-green text-white border-sx-green"
                    : "bg-sx-canvas border-sx-border text-sx-ink hover:border-sx-border-strong"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* 5. Team Strength (OVR) */}
        <div className="pt-3 border-t border-sx-border">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-sx-ink mb-2">
            Minimum OVR (Team Strength)
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {ovrPresets.map((ovr) => (
              <button
                key={ovr}
                type="button"
                aria-pressed={minStrength === ovr}
                onClick={() => {
                  const next = minStrength === ovr ? "" : ovr;
                  setMinStrength(next);
                  commitIfDesktop({ minStrength: next });
                }}
                className={`min-h-[38px] py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  minStrength === ovr
                    ? "bg-sx-green text-white border-sx-green"
                    : "bg-sx-canvas border-sx-border text-sx-ink hover:border-sx-border-strong"
                }`}
              >
                {ovr}+ OVR
              </button>
            ))}
          </div>
        </div>

        {/* 6. eFootball Coins */}
        <div className="pt-3 border-t border-sx-border">
          <label
            htmlFor={fieldId("coins")}
            className="block text-[11px] font-bold uppercase tracking-wider text-sx-ink mb-2"
          >
            Minimum eFootball Coins
          </label>
          <select
            id={fieldId("coins")}
            value={minCoins}
            onChange={(e) => {
              const val = e.target.value;
              setMinCoins(val);
              commitIfDesktop({ minCoins: val });
            }}
            className="w-full min-h-[40px] bg-sx-canvas border border-sx-border rounded-lg px-3 py-2 text-xs font-medium text-sx-ink focus:outline-none focus:border-sx-green"
          >
            <option value="">Any Coin Balance</option>
            <option value="100">
              100+ Coins{facets ? ` (${facets.presetCounts.coins100})` : ""}
            </option>
            <option value="300">300+ Coins</option>
            <option value="1000">1,000+ Coins</option>
            <option value="2500">2,500+ Coins</option>
            <option value="5000">5,000+ Coins</option>
          </select>
        </div>

        {/* 7. Epic Count, Playstyle & Live Managers */}
        <div className="pt-3 border-t border-sx-border space-y-3">
          <div>
            <span className="block text-[11px] font-bold uppercase tracking-wider text-sx-ink mb-2">
              Epic / Big Time Cards
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {epicPresets.map((ep) => (
                <button
                  key={ep}
                  type="button"
                  aria-pressed={minEpics === ep}
                  onClick={() => {
                    const next = minEpics === ep ? "" : ep;
                    setMinEpics(next);
                    commitIfDesktop({ minEpics: next });
                  }}
                  className={`py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    minEpics === ep
                      ? "bg-sx-green text-white border-sx-green"
                      : "bg-sx-canvas border-sx-border text-sx-ink hover:border-sx-border-strong"
                  }`}
                >
                  {ep}+
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor={fieldId("playstyle")}
              className="block text-[11px] font-bold uppercase tracking-wider text-sx-ink mb-1.5"
            >
              Playstyle
            </label>
            <select
              id={fieldId("playstyle")}
              value={playstyle}
              onChange={(e) => {
                const val = e.target.value;
                setPlaystyle(val);
                commitIfDesktop({ playstyle: val });
              }}
              className="w-full min-h-[40px] bg-sx-canvas border border-sx-border rounded-lg px-3 py-2 text-xs font-medium text-sx-ink focus:outline-none focus:border-sx-green"
            >
              <option value="all">All Playstyles</option>
              <option value="quick_counter">Quick Counter</option>
              <option value="long_ball_counter">Long Ball Counter (LBC)</option>
              <option value="possession">Possession Game</option>
              <option value="out_wide">Out Wide</option>
              <option value="long_ball">Long Ball</option>
            </select>
          </div>

          <div className="space-y-2">
            <label
              htmlFor={fieldId("manager")}
              className="block text-[11px] font-bold uppercase tracking-wider text-sx-ink"
            >
              Manager
            </label>
            <div className="relative">
              <input
                ref={scope === "desktop" ? desktopManagerRef : undefined}
                id={fieldId("manager")}
                type="text"
                placeholder="e.g. Mourinho, Capello, Lampard..."
                value={manager}
                onChange={(e) => setManager(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    applyFilters({ manager: e.currentTarget.value });
                  }
                }}
                className="w-full min-h-[40px] bg-sx-canvas border border-sx-border rounded-lg pl-3 pr-8 py-2 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
              />
              {manager && (
                <button
                  type="button"
                  onClick={() => {
                    setManager("");
                    commitIfDesktop({ manager: "" });
                  }}
                  aria-label="Clear manager filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-sx-muted hover:text-sx-ink cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {notableManagers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {notableManagers.map((mgr) => {
                  const isSelected = manager.toLowerCase() === mgr.value.toLowerCase();
                  return (
                    <button
                      key={mgr.value}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        const next = isSelected ? "" : mgr.value;
                        setManager(next);
                        commitIfDesktop({ manager: next });
                      }}
                      className={`text-[10.5px] px-2 py-0.5 rounded-full border transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-sx-green border-sx-green text-white font-semibold"
                          : "bg-sx-canvas border-sx-border text-sx-muted hover:text-sx-ink"
                      }`}
                    >
                      {mgr.label} ({mgr.count})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <label
            htmlFor={fieldId("swap")}
            className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-sx-canvas border border-sx-border cursor-pointer hover:border-sx-green-border transition-colors"
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sx-ink">
              <Repeat2 className="w-3.5 h-3.5 text-sx-green-text" />
              <span>
                Historical Swap Preferences (Paused)
                {facets ? ` (${facets.presetCounts.swap})` : ""}
              </span>
            </span>
            <input
              id={fieldId("swap")}
              type="checkbox"
              checked={allowsSwap}
              onChange={(e) => {
                const checked = e.target.checked;
                setAllowsSwap(checked);
                commitIfDesktop({ swap: checked ? "1" : "" });
              }}
              className="w-4 h-4 accent-emerald-500 cursor-pointer"
            />
          </label>
        </div>
      </div>
    );
  };

  const applyButtonLabel =
    liveMatchCount !== null
      ? `Apply Filters (${liveMatchCount})`
      : "Apply Filters";

  const showSquadsButtonLabel =
    liveMatchCount !== null
      ? liveMatchCount === 1
        ? "Show 1 Squad"
        : `Show ${liveMatchCount} Squads`
      : "Show Squads";

  return (
    <>
      {/* Mobile One-Handed Sticky Search, Sort & Filter Bar */}
      <div
        data-filters-hydrated={isHydrated ? "1" : undefined}
        className="lg:hidden space-y-2.5 sticky top-[57px] sm:top-[65px] md:top-[106px] z-30 bg-sx-canvas/95 backdrop-blur-md py-2.5 -mx-4 px-4 sm:-mx-6 sm:px-6 border-b border-sx-border"
      >
        <div className="flex items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              applyFilters({ search: mobileSearchRef.current?.value ?? search });
            }}
            className="relative flex-1"
          >
            <Search className="w-4 h-4 text-sx-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={mobileSearchRef}
              type="search"
              aria-label="Search squads by player, OVR, or smart filter"
              placeholder="Search player, OVR, or 'ios under 3k'..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyFilters({ search: e.currentTarget.value });
                }
              }}
              className="w-full h-11 pl-9 pr-8 bg-sx-subtle border border-sx-border rounded-xl text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
            />
            <button type="submit" aria-label="Search squads" className="sr-only">
              Search
            </button>
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  applyFilters({ search: "" });
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-sx-muted hover:text-sx-ink"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </form>

          <button
            ref={mobileFilterTriggerRef}
            type="button"
            onClick={() => setIsMobileDrawerOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={isMobileDrawerOpen}
            aria-controls="mobile-squad-filter-dialog"
            className={`h-11 px-3.5 rounded-xl border flex items-center gap-1.5 text-xs font-bold shrink-0 cursor-pointer ${
              activeFiltersCount > 0
                ? "bg-sx-green border-sx-green text-white"
                : "bg-sx-subtle border-sx-border text-sx-ink"
            }`}
          >
            {isPending ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <SlidersHorizontal className="w-3.5 h-3.5" />
            )}
            <span>Filters {activeFiltersCount > 0 ? `(${activeFiltersCount})` : ""}</span>
          </button>
        </div>

        {/* One-Handed Mobile Sort + Live-Count Quick Filter Row */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 text-xs">
          <div className="relative shrink-0">
            <ArrowUpDown className="w-3 h-3 text-sx-green-text absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              aria-label="Sort squads"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                applyFilters({ sortBy: e.target.value });
              }}
              className="h-8 pl-7 pr-2.5 rounded-full bg-sx-subtle border border-sx-border-strong text-[11px] font-bold text-sx-ink focus:outline-none focus:border-sx-green"
            >
              <option value="newest">Sort: Newest</option>
              <option value="price_asc">Lowest Price</option>
              <option value="strength_desc">Highest OVR</option>
              <option value="epics_desc">Most Epics</option>
              <option value="coins_desc">Most Coins</option>
              <option value="price_desc">Highest Price</option>
            </select>
          </div>

          {mobileQuickChips.map((chip) => {
            const active = searchParams.get(chip.key) === chip.val;
            return (
              <button
                key={`${chip.key}-${chip.val}`}
                type="button"
                aria-pressed={active}
                onClick={() => toggleQuickFilter(chip.key, chip.val)}
                className={`h-8 px-3 rounded-full text-[11px] font-semibold shrink-0 border transition-colors cursor-pointer ${
                  active
                    ? "bg-sx-green text-white border-sx-green"
                    : "bg-sx-subtle border-sx-border text-sx-ink"
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
        {isPriceRangeInvalid && (
          <p role="alert" className="text-[11px] font-medium text-sx-red-text px-1">
            Open Filters to correct the price range before applying.
          </p>
        )}
      </div>

      {/* Desktop Left Rail */}
      <form
        data-filters-hydrated={isHydrated ? "1" : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          applyFilters();
        }}
        className="hidden lg:flex lg:flex-col rounded-xl bg-sx-subtle border border-sx-border lg:max-h-[calc(100vh-132px)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-sx-border flex items-center justify-between shrink-0 bg-sx-subtle">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-sx-ink uppercase tracking-wider">
              Compare &amp; Filter
            </span>
            {isPending && (
              <Loader2
                className="w-3.5 h-3.5 animate-spin text-sx-green-text"
                aria-label="Updating squads"
              />
            )}
          </div>
          {activeFiltersCount > 0 && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs text-sx-green-text hover:underline flex items-center gap-1 font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Clear ({activeFiltersCount})</span>
            </button>
          )}
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {renderFilterFormFields("desktop")}
        </div>

        <div className="p-4 border-t border-sx-border bg-sx-subtle shrink-0 space-y-1.5">
          {liveMatchCount === 0 && (
            <p className="text-[11px] text-center font-medium text-sx-amber-text">
              0 live matches — try widening price or player filters
            </p>
          )}
          <Button
            type="submit"
            variant="primary"
            size="md"
            className="w-full"
            isLoading={isPending}
            disabled={isPriceRangeInvalid}
          >
            {applyButtonLabel}
          </Button>
        </div>
      </form>

      {/* Mobile Filter Drawer */}
      {isMobileDrawerOpen && (
        <div
          id="mobile-squad-filter-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-squad-filter-title"
          onClick={closeMobileDrawerWithoutApply}
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              applyFilters();
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-sx-canvas border-t sm:border border-sx-border rounded-t-2xl sm:rounded-xl overflow-hidden flex flex-col max-h-[85vh]"
          >
            <div className="p-4 border-b border-sx-border flex items-center justify-between">
              <h3 id="mobile-squad-filter-title" className="text-sm font-bold text-sx-ink">
                Filter &amp; Compare Squads
              </h3>
              <button
                ref={mobileFilterCloseRef}
                type="button"
                onClick={closeMobileDrawerWithoutApply}
                className="p-2 rounded-md text-sx-muted hover:text-sx-ink"
                aria-label="Close filters"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto">{renderFilterFormFields("drawer")}</div>

            <div className="p-4 border-t border-sx-border bg-sx-subtle flex items-center gap-3">
              <Button type="button" variant="outline" size="md" onClick={resetFilters} className="flex-1">
                Reset
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                isLoading={isPending}
                disabled={isPriceRangeInvalid}
                className="flex-1"
              >
                {showSquadsButtonLabel}
              </Button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

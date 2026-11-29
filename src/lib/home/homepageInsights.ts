import { Listing } from "@/types/database";

export type MarketTierTabId = "budget" | "meta" | "trusted" | "swap" | "epics";

export interface HomeMarketTier {
  id: MarketTierTabId;
  title: string;
  count: number;
  floorPriceKes: number;
  headlineStat: string;
  sublabel: string;
  browseHref: string;
}

export interface PublicActivityEvent {
  event_type: "listing_published" | "escrow_completed" | "tournament_open";
  label: string;
  amount_kes: number;
  href: string;
  occurred_at: string;
  timeLabel?: string;
}

/**
 * Selects up to `maxCount` distinct, highest-signal live squads for the Hero
 * Spotlight Deck. Deduplicates by seller + normalized title so duplicate
 * double-posts never crowd the hero showcase, and prioritizes squads with real
 * screenshots, seller track record, OVR, and Epic count.
 */
export function selectSpotlightSquads(
  listings: Listing[],
  maxCount = 4
): Listing[] {
  const withImages = listings.filter((l) => (l.images?.length || 0) > 0);
  const pool = withImages.length > 0 ? [...withImages] : [...listings];

  pool.sort((a, b) => {
    const score = (item: Listing) => {
      const sales = Number(item.seller?.completed_sales_count || 0);
      const verified = item.seller?.is_verified_seller ? 1 : 0;
      const ovr = Number(item.overall_team_strength || 0);
      const epics =
        Number(item.epic_players_count || 0) +
        Number(item.big_time_players_count || 0);
      const imgs = Math.min(3, item.images?.length || 0);
      const notRejected = item.verification_status === "rejected" ? -800 : 0;
      return (
        sales * 400 +
        verified * 350 +
        ovr +
        epics * 12 +
        imgs * 60 +
        notRejected
      );
    };
    return score(b) - score(a);
  });

  const selected: Listing[] = [];
  const seenSignatures = new Set<string>();
  const sellerCounts = new Map<string, number>();

  for (const item of pool) {
    if (selected.length >= maxCount) break;
    const normTitle = `${item.seller_id || ""}:${(item.title || "")
      .trim()
      .toLowerCase()}:${item.overall_team_strength}:${Math.round(Number(item.price || 0))}`;
    if (seenSignatures.has(normTitle)) continue;

    const sellerUsed = sellerCounts.get(item.seller_id || "") || 0;
    if (sellerUsed >= 1 && pool.length >= maxCount + 2) continue;

    seenSignatures.add(normTitle);
    sellerCounts.set(item.seller_id || "", sellerUsed + 1);
    selected.push(item);
  }

  // Fill remaining slots if strict 1-per-seller filtering left fewer than maxCount
  if (selected.length < maxCount) {
    const selectedIds = new Set(selected.map((s) => s.id));
    for (const item of pool) {
      if (selected.length >= maxCount) break;
      if (selectedIds.has(item.id)) continue;
      const normTitle = `${item.seller_id || ""}:${(item.title || "")
        .trim()
        .toLowerCase()}:${item.overall_team_strength}:${Math.round(Number(item.price || 0))}`;
      if (seenSignatures.has(normTitle)) continue;
      seenSignatures.add(normTitle);
      selectedIds.add(item.id);
      selected.push(item);
    }
  }

  return selected;
}

/**
 * Computes real-time market segments from the active live inventory fetched on /.
 * Every number (count, floor price, peak OVR / Epics) is derived solely from live
 * Supabase rows — never static placeholders.
 */
export function computeHomeMarketTiers(listings: Listing[]): HomeMarketTier[] {
  const tiers: HomeMarketTier[] = [];

  const getEpics = (l: Listing) =>
    Number(l.epic_players_count || 0) + Number(l.big_time_players_count || 0);

  const starter = listings.filter(
    (l) => Number(l.price || 0) > 0 && Number(l.price) <= 1500
  );
  if (starter.length > 0) {
    const floor = Math.min(...starter.map((l) => Number(l.price)));
    const maxOvr = Math.max(
      ...starter.map((l) => Number(l.overall_team_strength || 0))
    );
    tiers.push({
      id: "budget",
      title: "Under KES 1,500",
      count: starter.length,
      floorPriceKes: floor,
      headlineStat: `From KES ${Math.round(floor).toLocaleString("en-KE")}`,
      sublabel: `${starter.length} live · up to ${maxOvr} OVR`,
      browseHref: "/browse?maxPrice=1500",
    });
  }

  const meta = listings.filter(
    (l) => Number(l.overall_team_strength || 0) >= 3200
  );
  if (meta.length > 0) {
    const floor = Math.min(...meta.map((l) => Number(l.price)));
    const peakEpics = Math.max(...meta.map(getEpics));
    tiers.push({
      id: "meta",
      title: "3200+ OVR Meta",
      count: meta.length,
      floorPriceKes: floor,
      headlineStat: `From KES ${Math.round(floor).toLocaleString("en-KE")}`,
      sublabel:
        peakEpics > 0
          ? `${meta.length} live · up to ${peakEpics} Epics`
          : `${meta.length} live · Division-ready`,
      browseHref: "/browse?minStrength=3200",
    });
  }

  const proven = listings.filter(
    (l) =>
      Number(l.seller?.completed_sales_count || 0) >= 1 ||
      Boolean(l.seller?.is_verified_seller)
  );
  if (proven.length > 0) {
    const floor = Math.min(...proven.map((l) => Number(l.price)));
    tiers.push({
      id: "trusted",
      title: "Proven Sellers",
      count: proven.length,
      floorPriceKes: floor,
      headlineStat: `From KES ${Math.round(floor).toLocaleString("en-KE")}`,
      sublabel: `${proven.length} with completed trade history`,
      browseHref: "/browse?sortBy=strength_desc",
    });
  } else {
    const epicHeavy = listings.filter((l) => getEpics(l) >= 15);
    if (epicHeavy.length > 0) {
      const floor = Math.min(...epicHeavy.map((l) => Number(l.price)));
      const peakEpics = Math.max(...epicHeavy.map(getEpics));
      tiers.push({
        id: "epics",
        title: "15+ Epic Squads",
        count: epicHeavy.length,
        floorPriceKes: floor,
        headlineStat: `From KES ${Math.round(floor).toLocaleString("en-KE")}`,
        sublabel: `${epicHeavy.length} live · peak ${peakEpics} Epics`,
        browseHref: "/browse?minEpics=15",
      });
    }
  }

  const swapOpen = listings.filter((l) => Boolean(l.allows_swap));
  if (swapOpen.length > 0) {
    const floor = Math.min(...swapOpen.map((l) => Number(l.price)));
    tiers.push({
      id: "swap",
      title: "Swap-Open Squads",
      count: swapOpen.length,
      floorPriceKes: floor,
      headlineStat: `From KES ${Math.round(floor).toLocaleString("en-KE")}`,
      sublabel: `${swapOpen.length} open to squad trade-in`,
      browseHref: "/browse?swap=1",
    });
  }

  return tiers.slice(0, 4);
}

/**
 * Formats an event timestamp deterministically from a single server-captured
 * reference instant (`nowMs`) so SSR and client hydration always match identically.
 */
export function formatRelativePulseTime(iso: string, nowMs: number): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "Recent";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 3600) {
    const mins = Math.max(1, Math.floor(diffSec / 60));
    return `${mins}m ago`;
  }
  if (diffSec < 86_400) {
    return `${Math.floor(diffSec / 3600)}h ago`;
  }
  const days = Math.floor(diffSec / 86_400);
  if (days < 14) {
    return `${days}d ago`;
  }
  return new Intl.DateTimeFormat("en-KE", {
    month: "short",
    day: "numeric",
    timeZone: "Africa/Nairobi",
  }).format(new Date(ts));
}

import type { Listing } from "@/types/database";
import {
  computeListingFairValue,
  computeSquadValueIndex,
  type FairValueAnalysis,
  type FairValueComparableInput,
  type SquadValueIndexResult,
} from "@/lib/marketplace/fairValue";

export const MAX_COMPARE_SQUADS = 4;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CompareSquadSnapshot {
  id: string;
  title: string;
  price: number;
  currency: string;
  overall_team_strength: number;
  platform: string;
  primary_playstyle: string;
  epic_players_count: number;
  big_time_players_count: number;
  highlight_players_count: number;
  featured_players_count: number;
  legend_players_count?: number;
  coin_balance: number;
  gp_balance: number;
  current_division: number;
  highest_division: number;
  allows_swap: boolean;
  konami_id_status: string;
  manager_name: string | null;
  formation: string | null;
  key_players_list: string[];
  thumbUrl: string | null;
  sellerUsername: string | null;
  isVerifiedSeller: boolean;
  completedSalesCount?: number;
  screenshotVerified?: boolean;
  previousPrice?: number | null;
  accountAgeMonths?: number;
  sellerId?: string | null;
  publicStorefrontPath?: string | null;
}

export interface EnrichedCompareMetrics {
  fairValue: FairValueAnalysis;
  valueIndex: SquadValueIndexResult;
}

export interface CompareMetricWinners {
  lowestPrice: number | null;
  highestOvr: number | null;
  mostStackedCards: number | null;
  lowestKesPerEpic: number | null;
  mostCoins: number | null;
  bestDiv: number | null;
  highestValueIndex: number | null;
}

export function isValidCompareUuid(value?: string | null): value is string {
  return Boolean(value && UUID_PATTERN.test(value.trim()));
}

/**
 * Parses ?ids=a,b or repeated ?ids=a&ids=b into up to MAX_COMPARE_SQUADS
 * deduplicated valid UUIDs while preserving the caller's exact order.
 */
export function parseCompareIdsParam(
  raw?: string | string[] | null,
  maxItems = MAX_COMPARE_SQUADS
): string[] {
  if (!raw) return [];
  const rawValues = Array.isArray(raw) ? raw : [raw];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const chunk of rawValues) {
    if (typeof chunk !== "string") continue;
    for (const token of chunk.split(/[\s,]+/)) {
      const cleaned = token.trim();
      if (!cleaned || !isValidCompareUuid(cleaned)) continue;
      const lower = cleaned.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      result.push(lower);
      if (result.length >= maxItems) return result;
    }
  }

  return result;
}

export function buildCompareUrlPath(ids: string[]): string {
  const cleanIds = parseCompareIdsParam(ids);
  if (cleanIds.length === 0) return "/compare";
  return `/compare?ids=${encodeURIComponent(cleanIds.join(","))}`;
}

export function listingToCompareSnapshotData(
  listing: Listing,
  formattedTitle: string
): CompareSquadSnapshot {
  const thumb =
    listing.images?.find((img) => img.is_primary)?.image_url ||
    listing.images?.[0]?.image_url ||
    null;

  return {
    id: listing.id,
    title: formattedTitle,
    price: Number(listing.price || 0),
    currency: listing.currency || "KES",
    overall_team_strength: Number(listing.overall_team_strength || 0),
    platform: listing.platform || "android",
    primary_playstyle: listing.primary_playstyle || "quick_counter",
    epic_players_count: Number(listing.epic_players_count || 0),
    big_time_players_count: Number(listing.big_time_players_count || 0),
    highlight_players_count: Number(listing.highlight_players_count || 0),
    featured_players_count: Number(listing.featured_players_count || 0),
    legend_players_count: Number(listing.legend_players_count || 0),
    coin_balance: Number(listing.coin_balance || 0),
    gp_balance: Number(listing.gp_balance || 0),
    current_division: Number(listing.current_division || 10),
    highest_division: Number(
      listing.highest_division || listing.current_division || 10
    ),
    allows_swap: Boolean(listing.allows_swap),
    konami_id_status: listing.konami_id_status || "linked_changeable",
    manager_name: listing.manager_name || null,
    formation: listing.formation || null,
    key_players_list: Array.isArray(listing.key_players_list)
      ? listing.key_players_list
      : [],
    thumbUrl: thumb,
    sellerUsername: listing.seller?.username || null,
    isVerifiedSeller: Boolean(listing.seller?.is_verified_seller),
    completedSalesCount: Number(listing.seller?.completed_sales_count || 0),
    screenshotVerified: Boolean(listing.screenshot_verified),
    previousPrice: listing.previous_price ?? null,
    accountAgeMonths: Number(listing.account_age_months || 0),
    sellerId: listing.seller_id || null,
    publicStorefrontPath: listing.seller?.public_storefront_path || null,
  };
}

export function computeCompareSnapshotValuation(
  snapshot: CompareSquadSnapshot,
  comparables: FairValueComparableInput[]
): EnrichedCompareMetrics {
  const fairValue = computeListingFairValue(
    {
      price: snapshot.price,
      overall_team_strength: snapshot.overall_team_strength,
      epic_players_count: snapshot.epic_players_count,
      big_time_players_count: snapshot.big_time_players_count,
      coin_balance: snapshot.coin_balance,
      platform: snapshot.platform,
      konami_id_status: snapshot.konami_id_status,
      previous_price: snapshot.previousPrice,
    },
    comparables
  );

  const valueIndex = computeSquadValueIndex(
    {
      overall_team_strength: snapshot.overall_team_strength,
      epic_players_count: snapshot.epic_players_count,
      big_time_players_count: snapshot.big_time_players_count,
      coin_balance: snapshot.coin_balance,
      konami_id_status: snapshot.konami_id_status,
      screenshot_verified: snapshot.screenshotVerified,
    },
    fairValue
  );

  return { fairValue, valueIndex };
}

export function computeCompareWinners(
  items: CompareSquadSnapshot[],
  valuationsById: Record<string, EnrichedCompareMetrics>
): CompareMetricWinners {
  if (items.length < 2) {
    return {
      lowestPrice: null,
      highestOvr: null,
      mostStackedCards: null,
      lowestKesPerEpic: null,
      mostCoins: null,
      bestDiv: null,
      highestValueIndex: null,
    };
  }

  const prices = items.map((i) => i.price).filter((p) => p > 0);
  const ovrs = items.map((i) => i.overall_team_strength);
  const cards = items.map(
    (i) => i.epic_players_count + i.big_time_players_count
  );
  const kesPerEpics = items
    .map((i) => {
      const total = i.epic_players_count + i.big_time_players_count;
      return total > 0 && i.price > 0 ? Math.round(i.price / total) : null;
    })
    .filter((v): v is number => v !== null);
  const coins = items.map((i) => i.coin_balance);
  const divs = items.map((i) =>
    Math.min(i.highest_division || 10, i.current_division || 10)
  );
  const scores = items
    .map((i) => valuationsById[i.id]?.valueIndex.score)
    .filter((s): s is number => typeof s === "number");

  return {
    lowestPrice: prices.length ? Math.min(...prices) : null,
    highestOvr: Math.max(...ovrs),
    mostStackedCards: Math.max(...cards) > 0 ? Math.max(...cards) : null,
    lowestKesPerEpic: kesPerEpics.length ? Math.min(...kesPerEpics) : null,
    mostCoins: Math.max(...coins) > 0 ? Math.max(...coins) : null,
    bestDiv: Math.min(...divs),
    highestValueIndex: scores.length ? Math.max(...scores) : null,
  };
}

export function computeBestValuePick(
  items: CompareSquadSnapshot[],
  valuationsById: Record<string, EnrichedCompareMetrics>
): { snapshot: CompareSquadSnapshot; metrics: EnrichedCompareMetrics; reasons: string[] } | null {
  if (items.length < 2) return null;

  const ranked = items
    .map((snapshot) => ({
      snapshot,
      metrics: valuationsById[snapshot.id],
    }))
    .filter((entry): entry is { snapshot: CompareSquadSnapshot; metrics: EnrichedCompareMetrics } =>
      Boolean(entry.metrics)
    )
    .sort((a, b) => {
      const scoreDiff = b.metrics.valueIndex.score - a.metrics.valueIndex.score;
      if (scoreDiff !== 0) return scoreDiff;
      return a.snapshot.price - b.snapshot.price;
    });

  const winner = ranked[0];
  if (!winner) return null;

  const reasons: string[] = [];
  reasons.push(`Value Index ${winner.metrics.valueIndex.score}/100 (${winner.metrics.valueIndex.grade})`);
  if (winner.metrics.fairValue.verdict === "steal") {
    reasons.push(winner.metrics.fairValue.verdictLabel);
  }
  if (winner.snapshot.konami_id_status === "unlinked") {
    reasons.push("Clean Unlinked Konami ID");
  }
  const totalEpics =
    winner.snapshot.epic_players_count + winner.snapshot.big_time_players_count;
  if (totalEpics > 0 && winner.snapshot.price > 0) {
    reasons.push(
      `KES ${Math.round(winner.snapshot.price / totalEpics).toLocaleString("en-KE")}/Epic`
    );
  }

  return { snapshot: winner.snapshot, metrics: winner.metrics, reasons: reasons.slice(0, 3) };
}

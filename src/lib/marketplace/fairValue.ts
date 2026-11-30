import type { Listing, Platform } from "@/types/database";

export interface FairValueComparableInput {
  price: number;
  overall_team_strength: number;
  epic_players_count: number;
  big_time_players_count?: number;
  coin_balance?: number;
  platform?: Platform | string;
  konami_id_status?: string;
}

export type FairValueVerdict = "steal" | "fair" | "premium";

export interface FairValueAnalysis {
  askingPriceKes: number;
  fairPriceKes: number;
  fastSaleKes: number;
  maxRecommendedKes: number;
  kesPerEpic: number | null;
  marketMedianKesPerEpic: number | null;
  deltaPercent: number;
  verdict: FairValueVerdict;
  verdictLabel: string;
  priceDropPercent: number | null;
  sampleSize: number;
}

function roundToNearest50(value: number): number {
  const clamped = Math.max(100, value);
  if (clamped < 500) return Math.round(clamped / 50) * 50;
  return Math.round(clamped / 100) * 100;
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Baseline valuation curve grounded in live Kenya eFootball market economics
 * (used when comparables in an exact Epic/OVR bucket are sparse, and blended
 * with live comparable medians whenever comps exist).
 */
export function estimateBaselineFairValue(spec: {
  overall_team_strength: number;
  epic_players_count: number;
  big_time_players_count?: number;
  coin_balance?: number;
  platform?: string;
  konami_id_status?: string;
}): number {
  const ovr = Math.max(2500, Number(spec.overall_team_strength) || 3000);
  const epics = Math.max(
    0,
    (Number(spec.epic_players_count) || 0) + (Number(spec.big_time_players_count) || 0)
  );
  const coins = Math.max(0, Number(spec.coin_balance) || 0);

  let base = 250;
  if (ovr >= 3250) base += 1200;
  else if (ovr >= 3200) base += 800;
  else if (ovr >= 3150) base += 500;
  else if (ovr >= 3100) base += 300;
  else if (ovr >= 3000) base += 150;

  // Epics/Big Time value scales progressively in Kenya's meta market
  if (epics > 0) {
    base += Math.min(epics, 15) * 140 + Math.max(0, epics - 15) * 175;
  }

  // Coin reserve adds roughly KES 0.30 - 0.35 per coin
  base += Math.round(coins * 0.32);

  // Unlinked Konami IDs command a +15% liquidity premium; iOS/PS5 also trade slightly higher
  if (spec.konami_id_status === "unlinked") {
    base *= 1.12;
  }
  if (spec.platform === "ios") {
    base *= 1.08;
  } else if (spec.platform === "playstation_5" || spec.platform === "playstation_4") {
    base *= 1.15;
  }

  return roundToNearest50(base);
}

/**
 * Evaluates a squad (or draft listing) against live marketplace comparables and
 * detects active price drops or under-market bargains.
 */
export function computeListingFairValue(
  target: Omit<Partial<Listing>, "platform" | "konami_id_status"> & {
    price?: number;
    overall_team_strength?: number;
    epic_players_count?: number;
    big_time_players_count?: number;
    coin_balance?: number;
    platform?: string;
    konami_id_status?: string;
    previous_price?: number | null;
  },
  comparables: FairValueComparableInput[] = []
): FairValueAnalysis {
  const ovr = Number(target.overall_team_strength) || 3100;
  const epics =
    (Number(target.epic_players_count) || 0) +
    (Number(target.big_time_players_count) || 0);
  const askingPriceKes = Math.max(0, Number(target.price) || 0);

  // Filter comparables close in OVR (±120) or Epics (±6) and same mobile/console family
  const isConsole = (p?: string) =>
    p === "playstation_4" ||
    p === "playstation_5" ||
    p === "xbox_one" ||
    p === "xbox_series_x" ||
    p === "pc_steam";
  const targetIsConsole = isConsole(target.platform);

  const familyComps = comparables.filter(
    (c) => Number(c.price) >= 100 && isConsole(c.platform) === targetIsConsole
  );

  const nearComps = familyComps.filter((c) => {
    const cEpics = (Number(c.epic_players_count) || 0) + (Number(c.big_time_players_count) || 0);
    const ovrDiff = Math.abs(Number(c.overall_team_strength || 3100) - ovr);
    const epicDiff = Math.abs(cEpics - epics);
    return ovrDiff <= 110 || (epics > 0 && epicDiff <= Math.max(3, Math.round(epics * 0.35)));
  });

  const allRates = familyComps
    .map((c) => {
      const ce = (Number(c.epic_players_count) || 0) + (Number(c.big_time_players_count) || 0);
      return ce >= 2 ? Number(c.price) / ce : null;
    })
    .filter((v): v is number => v !== null && v >= 20 && v <= 2000);
  const marketMedianKesPerEpic = allRates.length > 0 ? Math.round(computeMedian(allRates) || 0) : null;

  const baseline = estimateBaselineFairValue({
    overall_team_strength: ovr,
    epic_players_count: Number(target.epic_players_count) || 0,
    big_time_players_count: Number(target.big_time_players_count) || 0,
    coin_balance: Number(target.coin_balance) || 0,
    platform: target.platform,
    konami_id_status: target.konami_id_status,
  });

  let fairPriceKes = baseline;
  const nearMedian = computeMedian(nearComps.map((c) => Number(c.price)));
  if (nearMedian !== null && nearComps.length >= 2) {
    // Blend 65% real market median + 35% spec baseline for smooth pricing
    const weight = Math.min(0.75, 0.4 + nearComps.length * 0.05);
    fairPriceKes = roundToNearest50(nearMedian * weight + baseline * (1 - weight));
  }

  const fastSaleKes = roundToNearest50(fairPriceKes * 0.85);
  const maxRecommendedKes = roundToNearest50(fairPriceKes * 1.18);

  const kesPerEpic =
    epics >= 2 && askingPriceKes > 0 ? Math.round(askingPriceKes / epics) : null;

  const deltaPercent =
    askingPriceKes > 0 && fairPriceKes > 0
      ? Math.round(((askingPriceKes - fairPriceKes) / fairPriceKes) * 100)
      : 0;

  let verdict: FairValueVerdict = "fair";
  let verdictLabel = "Fair Market Value";
  if (deltaPercent <= -12) {
    verdict = "steal";
    verdictLabel = `${Math.abs(deltaPercent)}% Below Market`;
  } else if (deltaPercent >= 20) {
    verdict = "premium";
    verdictLabel = `+${deltaPercent}% Above Market`;
  }

  const prevPrice = Number(target.previous_price || 0);
  const priceDropPercent =
    prevPrice > askingPriceKes && askingPriceKes > 0
      ? Math.round(((prevPrice - askingPriceKes) / prevPrice) * 100)
      : null;

  return {
    askingPriceKes,
    fairPriceKes,
    fastSaleKes,
    maxRecommendedKes,
    kesPerEpic,
    marketMedianKesPerEpic,
    deltaPercent,
    verdict,
    verdictLabel,
    priceDropPercent: priceDropPercent && priceDropPercent >= 5 ? priceDropPercent : null,
    sampleSize: nearComps.length,
  };
}

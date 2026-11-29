import type { Platform, Playstyle } from "@/types/database";

export const BROWSE_PAGE_SIZE = 24;

export const VALID_PLATFORMS = new Set<Platform>([
  "android",
  "ios",
  "pc_steam",
  "playstation_4",
  "playstation_5",
  "xbox_one",
  "xbox_series_x",
]);

export const VALID_PLAYSTYLES = new Set<Playstyle>([
  "possession",
  "quick_counter",
  "long_ball_counter",
  "out_wide",
  "long_ball",
]);

export const VALID_SORTS = new Set([
  "newest",
  "price_asc",
  "price_desc",
  "strength_desc",
  "coins_desc",
  "views",
] as const);

export type ListingSortBy =
  | "newest"
  | "price_asc"
  | "price_desc"
  | "strength_desc"
  | "coins_desc"
  | "views";

export function parsePositiveIntParam(raw: string | null | undefined): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.floor(n);
}

export function parseNonNegativeIntParam(raw: string | null | undefined): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.floor(n);
}

type RawParamSource =
  | URLSearchParams
  | Record<string, string | string[] | undefined>;

function readParam(source: RawParamSource, key: string): string | undefined {
  if (source instanceof URLSearchParams) {
    return source.get(key) ?? undefined;
  }
  const value = source[key];
  if (Array.isArray(value)) return value[0];
  return value;
}

export interface NormalizedListingQuery {
  page: number;
  search?: string;
  platform?: Platform;
  playstyle?: Playstyle;
  minPrice?: number;
  maxPrice?: number;
  priceRangeInverted: boolean;
  minStrength?: number;
  minEpics?: number;
  minCoins?: number;
  minGp?: number;
  allowsSwap: boolean;
  manager?: string;
  sortBy: ListingSortBy;
}

/**
 * Shared validation & normalization layer for both `/browse` SSR and `GET /api/listings`.
 * Drops unknown enum values, normalizes integers, clamps page numbers >= 1,
 * and flags inverted min/max KES ranges so invalid user/crawler inputs never
 * produce PostgREST 400 errors or misleading "NaN+" UI chips.
 */
export function parseListingFilterParams(source: RawParamSource): NormalizedListingQuery {
  const rawPage = parsePositiveIntParam(readParam(source, "page"));
  const page = rawPage ? Math.min(1000, rawPage) : 1;

  const rawSearch = (readParam(source, "search") || "").trim().slice(0, 120);
  const search = rawSearch || undefined;

  const rawPlatform = (readParam(source, "platform") || "").trim() as Platform;
  const platform = VALID_PLATFORMS.has(rawPlatform) ? rawPlatform : undefined;

  const rawPlaystyle = (readParam(source, "playstyle") || "").trim() as Playstyle;
  const playstyle = VALID_PLAYSTYLES.has(rawPlaystyle) ? rawPlaystyle : undefined;

  const rawSort = (readParam(source, "sortBy") || "").trim() as ListingSortBy;
  const sortBy: ListingSortBy = VALID_SORTS.has(rawSort) ? rawSort : "newest";

  const parsedMinPrice = parsePositiveIntParam(readParam(source, "minPrice"));
  const parsedMaxPrice = parsePositiveIntParam(readParam(source, "maxPrice"));
  const priceRangeInverted =
    parsedMinPrice !== undefined &&
    parsedMaxPrice !== undefined &&
    parsedMinPrice > parsedMaxPrice;

  const minStrength = parsePositiveIntParam(readParam(source, "minStrength"));
  const minEpics = parsePositiveIntParam(readParam(source, "minEpics"));
  const minCoins = parsePositiveIntParam(readParam(source, "minCoins"));
  const minGp = parsePositiveIntParam(readParam(source, "minGp"));
  const allowsSwap = readParam(source, "swap") === "1";

  const rawManager = (readParam(source, "manager") || "").trim().slice(0, 80);
  const manager = rawManager || undefined;

  return {
    page,
    search,
    platform,
    playstyle,
    minPrice: priceRangeInverted ? undefined : parsedMinPrice,
    maxPrice: priceRangeInverted ? undefined : parsedMaxPrice,
    priceRangeInverted,
    minStrength,
    minEpics,
    minCoins,
    minGp,
    allowsSwap,
    manager,
    sortBy,
  };
}

export interface TokenizedSearchQuery {
  cleanedPhrase: string;
  minOvrPlus?: number;
  tokens: string[];
}

/**
 * Strips PostgREST delimiter characters and breaks multi-word squad searches
 * (e.g. "Tevez Puskas", "Blitz Del Piero", "Messi 111") into safe tokens so
 * non-adjacent terms or punctuation differences still match accurately.
 */
export function tokenizeSearchQuery(rawSearch: string | undefined): TokenizedSearchQuery {
  const cleanedPhrase = (rawSearch || "")
    .trim()
    .replace(/[,()*"%\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

  if (!cleanedPhrase) {
    return { cleanedPhrase: "", tokens: [] };
  }

  const standaloneOvrPlus = cleanedPhrase.match(/^(\d{4})\+$/);
  if (standaloneOvrPlus) {
    return {
      cleanedPhrase,
      minOvrPlus: Number(standaloneOvrPlus[1]),
      tokens: [],
    };
  }

  const rawTokens = cleanedPhrase
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !/^[^a-zA-Z0-9]+$/.test(t));

  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const token of rawTokens) {
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tokens.push(token);
    if (tokens.length >= 4) break;
  }

  return { cleanedPhrase, tokens };
}

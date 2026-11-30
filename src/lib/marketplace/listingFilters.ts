import type { Listing, Platform, Playstyle } from "@/types/database";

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

export const VALID_KONAMI_STATUS = new Set([
  "unlinked",
  "linked_changeable",
] as const);

export type KonamiFilterStatus = "unlinked" | "linked_changeable";

export const VALID_SORTS = new Set([
  "newest",
  "price_asc",
  "price_desc",
  "strength_desc",
  "coins_desc",
  "epics_desc",
  "views",
] as const);

export type ListingSortBy =
  | "newest"
  | "price_asc"
  | "price_desc"
  | "strength_desc"
  | "coins_desc"
  | "epics_desc"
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
  konamiStatus?: KonamiFilterStatus;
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

  const rawKonami = (readParam(source, "konami") || "").trim() as KonamiFilterStatus;
  const konamiStatus = VALID_KONAMI_STATUS.has(rawKonami) ? rawKonami : undefined;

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
    konamiStatus,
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
 * Real-world spelling/typo variants observed in Kenyan eFootball squad listings
 * and Wanted Board posts (kept lowercase & normalized without apostrophes).
 */
const SEARCH_ALIAS_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  ["bergkamp", "bargkamp"],
  ["gerrard", "gerald"],
  ["davids", "david's"],
  ["edgar", "edger"],
  ["beckenbauer", "backenbauer", "beckenbaur"],
  ["mourinho", "morinho"],
  ["cruyff", "cryuff"],
  ["kvaratskhelia", "kavaratskhelia", "kvara"],
  ["basten", "baten"],
  ["goal", "gaol"],
  ["etoo", "eto'o", "eto"],
  ["andriy", "andry"],
  ["derossi", "derosi", "rossi"],
  ["shevchenko", "sheva"],
  ["ronaldinho", "dinho"],
  ["schmeichel", "schmichel"],
  ["neymar", "ney"],
];

const CANONICAL_TYPO_REPLACEMENTS: ReadonlyArray<[RegExp, string]> = [
  [/\bbargkamp\b/gi, "bergkamp"],
  [/\bgerald\b/gi, "gerrard"],
  [/\bbackenbauer\b|\bbeckenbaur\b/gi, "beckenbauer"],
  [/\bmorinho\b/gi, "mourinho"],
  [/\bcryuff\b/gi, "cruyff"],
  [/\bkavaratskhelia\b/gi, "kvaratskhelia"],
  [/\bvan\s+baten\b/gi, "van basten"],
  [/\bgaol\s+poacher\b/gi, "goal poacher"],
  [/\bedger\s+david['’]?s\b/gi, "edgar davids"],
  [/\bdavid['’]?s\b/gi, "davids"],
  [/\bandry\s+shevchenko\b/gi, "shevchenko"],
  [/\bderosi\b/gi, "de rossi"],
];

export function normalizeSearchText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "'")
    .toLowerCase();
}

function sanitizePostgrestToken(raw: string): string {
  return raw
    .replace(/[,()*"%\\]/g, "")
    .replace(/'/g, "_")
    .trim();
}

/**
 * Expands a single search token into safe lowercase / SQL ILIKE alias variants
 * so searching e.g. "Bergkamp", "Gerrard", "Beckenbauer", or "Kvaratskhelia"
 * also matches real seller spellings ("Bargkamp", "Gerald", "Backenbauer").
 */
export function expandSearchTokenAliases(
  rawToken: string,
  options?: { forPostgrestIlike?: boolean }
): string[] {
  const norm = normalizeSearchText(rawToken).trim();
  if (!norm) return [];
  const compact = norm.replace(/'/g, "");
  const out: string[] = [norm];

  for (const group of SEARCH_ALIAS_GROUPS) {
    const matched = group.some(
      (variant) => variant === norm || variant.replace(/'/g, "") === compact
    );
    if (matched) {
      for (const variant of group) {
        out.push(variant);
      }
    }
  }

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const item of out) {
    const formatted = options?.forPostgrestIlike
      ? sanitizePostgrestToken(item)
      : item;
    if (!formatted || seen.has(formatted)) continue;
    seen.add(formatted);
    deduped.push(formatted);
    if (deduped.length >= 4) break;
  }
  return deduped;
}

export function expandManagerFilterAliases(rawManager: string): string[] {
  const clean = normalizeSearchText(rawManager)
    .replace(/[,()*"%\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return [];
  const tokens = clean.split(" ");
  if (tokens.length === 1) {
    return expandSearchTokenAliases(tokens[0], { forPostgrestIlike: true });
  }
  const out = new Set<string>([sanitizePostgrestToken(clean)]);
  for (const t of tokens) {
    for (const alias of expandSearchTokenAliases(t, { forPostgrestIlike: true })) {
      if (alias.length >= 4) out.add(alias);
    }
  }
  return Array.from(out).filter(Boolean).slice(0, 5);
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

export interface BrowseFacetEntry {
  id: string;
  title: string;
  description?: string;
  price: number;
  platform: Platform;
  primary_playstyle: Playstyle;
  overall_team_strength: number;
  coin_balance: number;
  epic_players_count: number;
  big_time_players_count: number;
  allows_swap: boolean;
  konami_id_status: string;
  manager_name: string | null;
  dream_team_name?: string | null;
  key_players_list: string[];
}

export interface BrowseFacetOption {
  label: string;
  value: string;
  count: number;
}

export interface BrowseFacetsSummary {
  totalLive: number;
  topPlayers: BrowseFacetOption[];
  topManagers: BrowseFacetOption[];
  presetCounts: {
    under1500: number;
    under3000: number;
    ovr3200: number;
    android: number;
    ios: number;
    swap: number;
    unlinked: number;
    changeable: number;
    coins100: number;
  };
}

export interface ClientFacetFilterState {
  search?: string;
  platform?: string;
  playstyle?: string;
  konamiStatus?: string;
  minPrice?: number;
  maxPrice?: number;
  minStrength?: number;
  minEpics?: number;
  minCoins?: number;
  allowsSwap?: boolean;
  manager?: string;
}

/**
 * Deterministic client-side matcher mirroring ListingService.getListings so the
 * Browse filter drawer can preview exact live match counts in 0ms before submit.
 */
export function matchesListingFacet(
  entry: Pick<
    BrowseFacetEntry,
    | "title"
    | "price"
    | "platform"
    | "primary_playstyle"
    | "overall_team_strength"
    | "coin_balance"
    | "epic_players_count"
    | "konami_id_status"
    | "manager_name"
    | "dream_team_name"
    | "key_players_list"
  > & { description?: string | null; allows_swap?: boolean | null },
  filters: ClientFacetFilterState
): boolean {
  if (filters.platform && filters.platform !== "all" && entry.platform !== filters.platform) {
    return false;
  }
  if (filters.playstyle && filters.playstyle !== "all" && entry.primary_playstyle !== filters.playstyle) {
    return false;
  }
  if (filters.konamiStatus && entry.konami_id_status !== filters.konamiStatus) {
    return false;
  }
  if (filters.minPrice !== undefined && filters.minPrice > 0 && Number(entry.price || 0) < filters.minPrice) {
    return false;
  }
  if (filters.maxPrice !== undefined && filters.maxPrice > 0 && Number(entry.price || 0) > filters.maxPrice) {
    return false;
  }
  if (
    filters.minStrength !== undefined &&
    filters.minStrength > 0 &&
    Number(entry.overall_team_strength || 0) < filters.minStrength
  ) {
    return false;
  }
  if (
    filters.minEpics !== undefined &&
    filters.minEpics > 0 &&
    Number(entry.epic_players_count || 0) < filters.minEpics
  ) {
    return false;
  }
  if (
    filters.minCoins !== undefined &&
    filters.minCoins > 0 &&
    Number(entry.coin_balance || 0) < filters.minCoins
  ) {
    return false;
  }
  if (filters.allowsSwap && !entry.allows_swap) {
    return false;
  }
  if (filters.manager && filters.manager.trim()) {
    const managerAliases = expandManagerFilterAliases(filters.manager);
    const entryMgr = normalizeSearchText(entry.manager_name || "");
    if (
      managerAliases.length > 0 &&
      !managerAliases.some((alias) => entryMgr.includes(alias.replace(/_/g, "'")))
    ) {
      return false;
    }
  }
  if (filters.search && filters.search.trim()) {
    const { minOvrPlus, tokens } = tokenizeSearchQuery(filters.search);
    if (minOvrPlus !== undefined) {
      if (Number(entry.overall_team_strength || 0) < minOvrPlus) return false;
    } else if (tokens.length > 0) {
      const titleLower = normalizeSearchText(entry.title || "");
      const descLower = normalizeSearchText(entry.description || "");
      const managerLower = normalizeSearchText(entry.manager_name || "");
      const teamLower = normalizeSearchText(entry.dream_team_name || "");
      const playersLower = (entry.key_players_list || []).map((p) =>
        normalizeSearchText(String(p))
      );
      const ovrString = String(entry.overall_team_strength || "");

      const titleCompact = titleLower.replace(/'/g, "");
      const descCompact = descLower.replace(/'/g, "");
      const playersCompact = playersLower.map((p) => p.replace(/'/g, ""));

      for (const rawToken of tokens) {
        const ovrPlusToken = rawToken.match(/^(\d{4})\+$/);
        if (ovrPlusToken) {
          if (Number(entry.overall_team_strength || 0) < Number(ovrPlusToken[1])) return false;
          continue;
        }
        const aliases = expandSearchTokenAliases(rawToken);
        const tokenMatched = aliases.some((t) => {
          const tCompact = t.replace(/'/g, "");
          const exactOvr = /^\d{4}$/.test(t) ? ovrString === t : ovrString.includes(t);
          return (
            titleLower.includes(t) ||
            titleCompact.includes(tCompact) ||
            descLower.includes(t) ||
            descCompact.includes(tCompact) ||
            managerLower.includes(t) ||
            teamLower.includes(t) ||
            playersLower.some((p) => p.includes(t)) ||
            playersCompact.some((p) => p.includes(tCompact)) ||
            exactOvr
          );
        });
        if (!tokenMatched) return false;
      }
    }
  }
  return true;
}

const KNOWN_STAR_PLAYERS = [
  "Messi",
  "Mbappe",
  "Del Piero",
  "Yamal",
  "Neymar",
  "Ronaldo",
  "Gullit",
  "Vieira",
  "Sneijder",
  "Vitinha",
  "Inzaghi",
  "Hazard",
  "Eto'o",
  "Tevez",
  "Puskas",
  "Maldini",
  "Beckenbauer",
  "Rijkaard",
  "Romario",
  "Cruyff",
  "Rummenigge",
  "Kaka",
  "Drogba",
  "Totti",
  "Bergkamp",
  "Gerrard",
  "Davids",
  "Van Basten",
  "Kvaratskhelia",
  "Scholes",
  "Cantona",
  "Shevchenko",
  "Iniesta",
  "Dembele",
  "Yaya Toure",
];

function cleanPlayerChipLabel(raw: string): string | null {
  let canonical = raw;
  for (const [pattern, replacement] of CANONICAL_TYPO_REPLACEMENTS) {
    canonical = canonical.replace(pattern, replacement);
  }
  let cleaned = canonical
    .replace(/\b(?:double\s+booster|big\s+time|blitz\s+curler|momentum\s+dribbling|goal\s+poacher|classic\s+no\.?\s*10)\b/gi, "")
    .replace(/\b1\d{2}(?:[\\/]\d{2,3})?\b/g, "")
    .replace(/[().,:;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 3 || cleaned.length > 24) return null;
  if (/^\d+$/.test(cleaned)) return null;
  if (cleaned === cleaned.toUpperCase() || cleaned === cleaned.toLowerCase()) {
    cleaned = cleaned
      .split(" ")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(" ");
  }
  return cleaned;
}

function normalizeManagerCluster(raw: string): { label: string; value: string } | null {
  const normalized = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b\d+\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized || normalized.length < 3) return null;
  const lower = normalized.toLowerCase();
  if (lower.includes("mourinho") || lower.includes("morinho")) {
    return { label: "Mourinho", value: "Mourinho" };
  }
  if (lower.includes("capello")) {
    return { label: "Capello", value: "Capello" };
  }
  if (lower.includes("lampard")) {
    return { label: "Lampard", value: "Lampard" };
  }
  if (lower.includes("beckenbauer") || lower.includes("backenbauer") || lower.includes("beckenbaur")) {
    return { label: "Beckenbauer", value: "Beckenbauer" };
  }
  if (lower.includes("cruyff") || lower.includes("cryuff")) {
    return { label: "Cruyff", value: "Cruyff" };
  }
  if (lower.includes("martinez")) {
    return { label: "R. Martinez", value: "Martinez" };
  }
  if (lower.includes("klopp")) {
    return { label: "Klopp", value: "Klopp" };
  }
  if (lower.includes("alonso")) {
    return { label: "Xabi Alonso", value: "Alonso" };
  }
  if (lower.includes("deschamps")) {
    return { label: "Deschamps", value: "Deschamps" };
  }
  if (lower.includes("guardiola") || lower.includes("pep")) {
    return { label: "Guardiola", value: "Guardiola" };
  }
  const cleanLabel = normalized
    .split(" ")
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
  return { label: cleanLabel, value: cleanLabel };
}

/**
 * Builds guaranteed non-empty quick-filter chips and facet counts directly from
 * live published listings so buyers never click a quick chip into 0 results.
 */
export function computeBrowseFacets(entries: BrowseFacetEntry[]): BrowseFacetsSummary {
  const presetCounts = {
    under1500: 0,
    under3000: 0,
    ovr3200: 0,
    android: 0,
    ios: 0,
    swap: 0,
    unlinked: 0,
    changeable: 0,
    coins100: 0,
  };

  const managerBuckets = new Map<string, { label: string; value: string; count: number }>();
  const playerCounts = new Map<string, { label: string; value: string; count: number }>();

  for (const entry of entries) {
    const price = Number(entry.price || 0);
    if (price > 0 && price <= 1500) presetCounts.under1500 += 1;
    if (price > 0 && price <= 3000) presetCounts.under3000 += 1;
    if (Number(entry.overall_team_strength || 0) >= 3200) presetCounts.ovr3200 += 1;
    if (entry.platform === "android") presetCounts.android += 1;
    if (entry.platform === "ios") presetCounts.ios += 1;
    if (entry.allows_swap) presetCounts.swap += 1;
    if (entry.konami_id_status === "unlinked") presetCounts.unlinked += 1;
    if (entry.konami_id_status === "linked_changeable") presetCounts.changeable += 1;
    if (Number(entry.coin_balance || 0) >= 100) presetCounts.coins100 += 1;

    if (entry.manager_name) {
      const mgr = normalizeManagerCluster(entry.manager_name);
      if (mgr) {
        const key = mgr.value.toLowerCase();
        const prev = managerBuckets.get(key);
        managerBuckets.set(key, {
          label: mgr.label,
          value: mgr.value,
          count: (prev?.count || 0) + 1,
        });
      }
    }

    let haystack = [
      entry.title || "",
      entry.description || "",
      ...(entry.key_players_list || []),
    ].join(" ");
    for (const [pattern, replacement] of CANONICAL_TYPO_REPLACEMENTS) {
      haystack = haystack.replace(pattern, replacement);
    }
    const haystackLower = normalizeSearchText(haystack);
    const haystackCompact = haystackLower.replace(/'/g, "");
    const countedInEntry = new Set<string>();

    for (const star of KNOWN_STAR_PLAYERS) {
      const needle = star.toLowerCase();
      const needleCompact = needle.replace(/'/g, "");
      if (haystackLower.includes(needle) || haystackCompact.includes(needleCompact)) {
        countedInEntry.add(needle);
        const prev = playerCounts.get(needle);
        playerCounts.set(needle, {
          label: star,
          value: star,
          count: (prev?.count || 0) + 1,
        });
      }
    }

    for (const rawPlayer of entry.key_players_list || []) {
      const cleaned = cleanPlayerChipLabel(String(rawPlayer));
      if (!cleaned) continue;
      // If multi-name string like "BEST SCHOLES MARCELO ODO", skip blob > 2 words
      if (cleaned.split(" ").length > 2) continue;
      const key = cleaned.toLowerCase();
      if (countedInEntry.has(key)) continue;
      if ([...countedInEntry].some((existing) => key.includes(existing))) continue;
      countedInEntry.add(key);
      const prev = playerCounts.get(key);
      playerCounts.set(key, {
        label: cleaned,
        value: cleaned,
        count: (prev?.count || 0) + 1,
      });
    }
  }

  const topPlayers = Array.from(playerCounts.values())
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 6);

  const topManagers = Array.from(managerBuckets.values())
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 5);

  return {
    totalLive: entries.length,
    topPlayers,
    topManagers,
    presetCounts,
  };
}

export interface MarketSnapshotSummary {
  count: number;
  minPrice: number;
  maxPrice: number;
  medianPrice: number;
  peakOvr: number;
  peakEpics: number;
  unlinkedCount: number;
}

export function computeMarketSnapshot(listings: Listing[]): MarketSnapshotSummary | null {
  if (!listings.length) return null;
  const prices = listings
    .map((l) => Number(l.price || 0))
    .filter((p) => Number.isFinite(p) && p > 0)
    .sort((a, b) => a - b);
  if (!prices.length) return null;

  const mid = Math.floor(prices.length / 2);
  const medianPrice =
    prices.length % 2 === 1
      ? prices[mid]
      : Math.round((prices[mid - 1] + prices[mid]) / 2);

  let peakOvr = 0;
  let peakEpics = 0;
  let unlinkedCount = 0;
  for (const l of listings) {
    const ovr = Number(l.overall_team_strength || 0);
    if (ovr > peakOvr) peakOvr = ovr;
    const epics = Number(l.epic_players_count || 0) + Number(l.big_time_players_count || 0);
    if (epics > peakEpics) peakEpics = epics;
    if (l.konami_id_status === "unlinked") unlinkedCount += 1;
  }

  return {
    count: listings.length,
    minPrice: prices[0],
    maxPrice: prices[prices.length - 1],
    medianPrice,
    peakOvr,
    peakEpics,
    unlinkedCount,
  };
}

export interface DuplicateGroupingResult {
  primary: Listing[];
  hiddenDuplicates: Listing[];
  duplicateIds: Set<string>;
}

/**
 * Separates near-identical reposts by the exact same seller (same normalized
 * title, OVR, and KES price) so the catalog displays maximum variety first while
 * letting visitors expand all raw copies in 1 tap.
 */
export function groupDuplicateReposts(listings: Listing[]): DuplicateGroupingResult {
  const seen = new Set<string>();
  const primary: Listing[] = [];
  const hiddenDuplicates: Listing[] = [];
  const duplicateIds = new Set<string>();

  for (const item of listings) {
    const sig = [
      item.seller_id || "",
      (item.title || "").trim().toLowerCase().replace(/\s+/g, " "),
      Number(item.overall_team_strength || 0),
      Math.round(Number(item.price || 0)),
      item.platform || "",
    ].join("|");

    if (seen.has(sig)) {
      hiddenDuplicates.push(item);
      duplicateIds.add(item.id);
    } else {
      seen.add(sig);
      primary.push(item);
    }
  }

  return { primary, hiddenDuplicates, duplicateIds };
}

export function buildPreFilledWantedHref(filters?: {
  search?: string;
  platform?: string;
  playstyle?: string;
  minStrength?: number;
  maxPrice?: number;
}): string {
  const params = new URLSearchParams({ post: "1" });
  if (filters?.platform && filters.platform !== "all") {
    params.set("platform", filters.platform);
  }
  if (filters?.playstyle && filters.playstyle !== "all") {
    params.set("playstyle", filters.playstyle);
  }
  if (filters?.minStrength) {
    params.set("minStrength", String(filters.minStrength));
  }
  if (filters?.maxPrice) {
    params.set("maxPrice", String(filters.maxPrice));
  }
  if (filters?.search) {
    params.set("search", filters.search);
  }
  return `/wanted?${params.toString()}`;
}

export function countMatchingListingsForWanted(
  listings: Listing[],
  wanted: {
    preferred_platform?: string;
    min_overall_rating?: number;
    budget_kes?: number;
  }
): { count: number; browseHref: string } {
  const filters: ClientFacetFilterState = {};
  if (wanted.preferred_platform && VALID_PLATFORMS.has(wanted.preferred_platform as Platform)) {
    filters.platform = wanted.preferred_platform;
  }
  if (wanted.min_overall_rating && wanted.min_overall_rating > 0) {
    filters.minStrength = wanted.min_overall_rating;
  }
  if (wanted.budget_kes && wanted.budget_kes > 0) {
    filters.maxPrice = wanted.budget_kes;
  }

  let count = 0;
  for (const item of listings) {
    if (matchesListingFacet(item, filters)) count += 1;
  }

  const params = new URLSearchParams();
  if (filters.platform) params.set("platform", filters.platform);
  if (filters.minStrength) params.set("minStrength", String(filters.minStrength));
  if (filters.maxPrice) params.set("maxPrice", String(filters.maxPrice));
  const qs = params.toString();

  return {
    count,
    browseHref: qs ? `/browse?${qs}` : "/browse",
  };
}

export const POPULAR_META_PLAYERS: ReadonlyArray<string> = [
  "Gullit",
  "Vieira",
  "Messi",
  "Mbappe",
  "Maldini",
  "Eto'o",
  "Cruyff",
  "Bergkamp",
  "Beckenbauer",
  "Rummenigge",
  "Son Heung-Min",
  "Ronaldinho",
  "Scholes",
  "Neymar",
  "Shevchenko",
  "Gerrard",
];

export const POPULAR_META_MANAGERS: ReadonlyArray<string> = [
  "Xabi Alonso 88",
  "Beckenbauer",
  "Capello",
  "Mourinho",
  "Rijkaard",
  "Cruyff",
  "Deschamps",
];

export const POPULAR_SWAP_PRESETS: ReadonlyArray<string> = [
  "Similar OVR + Cash Top-Up",
  "3200+ OVR Android Squad + Top-Up",
  "Lower OVR + KES 1,500+ Cash Top-Up",
  "Direct iOS / Android Trade",
];

const LISTING_TYPO_SUGGESTIONS: ReadonlyArray<[RegExp, string]> = [
  [/\bbargkamp\b/gi, "Bergkamp"],
  [/\bgerald\b/gi, "Gerrard"],
  [/\bbackenbauer\b|\bbeckenbaur\b/gi, "Beckenbauer"],
  [/\bmorinho\b/gi, "Mourinho"],
  [/\bcryuff\b/gi, "Cruyff"],
  [/\bkavaratskhelia\b/gi, "Kvaratskhelia"],
  [/\bvan\s+baten\b/gi, "Van Basten"],
  [/\bgaol\s+poacher\b/gi, "Goal Poacher"],
  [/\bedger\s+david['’]?s\b/gi, "Edgar Davids"],
  [/\bdavid['’]?s\b/gi, "Davids"],
  [/\bandry\s+shevchenko\b/gi, "Andriy Shevchenko"],
  [/\bderosi\b/gi, "De Rossi"],
];

/**
 * Checks seller-entered player names or manager names for common typos
 * observed in real marketplace listings and returns a clean corrected
 * suggestion string, or null when no typo pattern matches.
 */
export function suggestCanonicalListingText(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let next = trimmed;
  for (const [pattern, replacement] of LISTING_TYPO_SUGGESTIONS) {
    next = next.replace(pattern, replacement);
  }

  return next !== trimmed ? next : null;
}

/**
 * Counts how many duplicate reposts were folded behind each primary listing card.
 */
export function countHiddenDuplicatesByPrimary<
  T extends {
    id: string;
    seller_id?: string | null;
    title?: string | null;
    overall_team_strength?: number | null;
    price?: number | null;
    platform?: string | null;
  },
>(primary: T[], hiddenDuplicates: T[]): Map<string, number> {
  const counts = new Map<string, number>();
  if (hiddenDuplicates.length === 0) return counts;

  const sigOf = (item: T) =>
    [
      item.seller_id || "",
      (item.title || "").trim().toLowerCase().replace(/\s+/g, " "),
      Number(item.overall_team_strength || 0),
      Math.round(Number(item.price || 0)),
      item.platform || "",
    ].join("|");

  const hiddenBySig = new Map<string, number>();
  for (const dup of hiddenDuplicates) {
    const sig = sigOf(dup);
    hiddenBySig.set(sig, (hiddenBySig.get(sig) || 0) + 1);
  }
  for (const item of primary) {
    const count = hiddenBySig.get(sigOf(item)) || 0;
    if (count > 0) counts.set(item.id, count);
  }
  return counts;
}



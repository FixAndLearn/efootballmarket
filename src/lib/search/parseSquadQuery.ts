import { Platform } from "@/types/database";

export type ParsedSquadSort =
  | "newest"
  | "price_asc"
  | "price_desc"
  | "strength_desc"
  | "coins_desc";

export interface ParsedSquadChip {
  key: string;
  label: string;
}

export interface ParsedSquadQuery {
  raw: string;
  searchText: string;
  platform?: Platform;
  konamiStatus?: "unlinked";
  minPrice?: number;
  maxPrice?: number;
  minStrength?: number;
  minEpics?: number;
  minCoins?: number;
  allowsSwap?: boolean;
  sortBy?: ParsedSquadSort;
  chips: ParsedSquadChip[];
  hasStructuredFilters: boolean;
  browseHref: string;
  apiQueryString: string;
}

function parseKNumber(numStr: string, hasK?: string): number | undefined {
  const clean = numStr.replace(/,/g, "");
  const n = Number(clean);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return hasK ? Math.round(n * 1000) : Math.round(n);
}

const PLATFORM_PATTERNS: Array<{
  regex: RegExp;
  platform: Platform;
  label: string;
}> = [
  { regex: /\b(?:android|apk)\b/gi, platform: "android", label: "Android" },
  { regex: /\b(?:ios|iphone|ipad)\b/gi, platform: "ios", label: "iOS" },
  {
    regex: /\b(?:ps5|playstation\s*5)\b/gi,
    platform: "playstation_5",
    label: "PS5",
  },
  {
    regex: /\b(?:ps4|playstation\s*4)\b/gi,
    platform: "playstation_4",
    label: "PS4",
  },
  {
    regex: /\b(?:pc|steam|pc[\s_-]*steam)\b/gi,
    platform: "pc_steam",
    label: "PC / Steam",
  },
  { regex: /\bxbox\b/gi, platform: "xbox_series_x", label: "Xbox" },
];

/**
 * Deterministic, sub-millisecond natural query parser for eFootball squad search.
 * Understands queries like:
 *   "gullit ios under 3k 3200+ swap"
 *   "android under 1500 10+ epics"
 *   "3150+ cheapest"
 */
export function parseSquadQuery(rawInput: string): ParsedSquadQuery {
  const raw = rawInput.trim();
  let working = raw;

  let platform: Platform | undefined;
  let platformLabel: string | undefined;
  let konamiStatus: "unlinked" | undefined;
  let minPrice: number | undefined;
  let maxPrice: number | undefined;
  let minStrength: number | undefined;
  let minEpics: number | undefined;
  let minCoins: number | undefined;
  let allowsSwap = false;
  let sortBy: ParsedSquadSort | undefined;

  // 1. Max price phrases: "under 3k", "below kes 2500", "< 1500", "max 3000", "3k budget"
  working = working.replace(
    /\b(?:under|below|max(?:imum)?)\s+(?:kes\s*)?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(k)?\b/gi,
    (_m, num, k) => {
      const val = parseKNumber(num, k);
      if (val && val >= 50) maxPrice = val;
      return " ";
    }
  );
  working = working.replace(
    /(?:<=?)\s*(?:kes\s*)?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(k)?\b/gi,
    (_m, num, k) => {
      const val = parseKNumber(num, k);
      if (val && val >= 50) maxPrice = val;
      return " ";
    }
  );
  working = working.replace(
    /\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*(k)?\s*(?:kes\s*)?(?:max|budget)\b/gi,
    (_m, num, k) => {
      const val = parseKNumber(num, k);
      if (val && val >= 50) maxPrice = val;
      return " ";
    }
  );
  working = working.replace(
    /\b(?:kes|ksh)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(k)?\b/gi,
    (_m, num, k) => {
      const val = parseKNumber(num, k);
      if (val && val >= 50 && maxPrice === undefined) maxPrice = val;
      return " ";
    }
  );

  // 2. Min price phrases: "above 2000", "over 5k", "min 1500"
  working = working.replace(
    /\b(?:above|over|min(?:imum)?)\s+(?:kes\s*)?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(k)?\b/gi,
    (_m, num, k) => {
      const val = parseKNumber(num, k);
      if (val && val >= 50) minPrice = val;
      return " ";
    }
  );

  // 3. Epics count: "10+ epics", "20 epic"
  working = working.replace(
    /\b(\d{1,3})\s*\+?\s*epics?\b/gi,
    (_m, num) => {
      const val = Number(num);
      if (Number.isFinite(val) && val > 0) minEpics = val;
      return " ";
    }
  );

  // 4. Coins count: "500+ coins", "1k coins"
  working = working.replace(
    /\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*(k)?\s*\+?\s*coins?\b/gi,
    (_m, num, k) => {
      const val = parseKNumber(num, k);
      if (val && val > 0) minCoins = val;
      return " ";
    }
  );

  // 5. OVR / Team Strength: "3200+", "3150 ovr", "3200+ ovr"
  working = working.replace(
    /\b(2[5-9]\d{2}|3[0-5]\d{2})\s*\+\s*(?:ovr|strength)?\b/gi,
    (_m, num) => {
      minStrength = Number(num);
      return " ";
    }
  );
  working = working.replace(
    /\b(2[5-9]\d{2}|3[0-5]\d{2})\s*ovr\b/gi,
    (_m, num) => {
      minStrength = Number(num);
      return " ";
    }
  );

  // 6. Platform
  for (const entry of PLATFORM_PATTERNS) {
    if (entry.regex.test(working)) {
      platform = entry.platform;
      platformLabel = entry.label;
      working = working.replace(entry.regex, " ");
      break;
    }
  }

  // 7. Swap & Konami link safety intent
  if (/\bunlinked(?:\s+konami)?(?:\s+id)?\b/i.test(working)) {
    konamiStatus = "unlinked";
    working = working.replace(/\bunlinked(?:\s+konami)?(?:\s+id)?\b/gi, " ");
  }

  if (/\b(?:swap|swaps|swap[\s-]*open|exchange|trade[\s-]*in)\b/i.test(working)) {
    allowsSwap = true;
    working = working.replace(
      /\b(?:swap[\s-]*open|swaps|swap|exchange|trade[\s-]*in)\b/gi,
      " "
    );
  }

  // 8. Sort phrases
  if (/\b(?:cheapest|lowest\s*price|budget)\b/i.test(working)) {
    sortBy = "price_asc";
    working = working.replace(/\b(?:cheapest|lowest\s*price)\b/gi, " ");
  } else if (/\b(?:strongest|highest\s*ovr|top\s*ovr)\b/i.test(working)) {
    sortBy = "strength_desc";
    working = working.replace(/\b(?:strongest|highest\s*ovr|top\s*ovr)\b/gi, " ");
  } else if (/\bmost\s*coins\b/i.test(working)) {
    sortBy = "coins_desc";
    working = working.replace(/\bmost\s*coins\b/gi, " ");
  }

  // Strip leftover filler prepositions when structured filters were found
  const hasStructuredFilters = Boolean(
    platform ||
      konamiStatus ||
      minPrice ||
      maxPrice ||
      minStrength ||
      minEpics ||
      minCoins ||
      allowsSwap ||
      sortBy
  );

  let searchText = working.replace(/\s+/g, " ").trim();
  if (hasStructuredFilters) {
    searchText = searchText
      .replace(/^(?:with|for|and|in|on)\s+/i, "")
      .replace(/\s+(?:with|for|and|in|on)$/i, "")
      .trim();
    if (/^(?:ovr|kes|ksh|squad|squads|account|accounts)$/i.test(searchText)) {
      searchText = "";
    }
  }

  const chips: ParsedSquadChip[] = [];
  if (platformLabel) chips.push({ key: "platform", label: platformLabel });
  if (minStrength) chips.push({ key: "minStrength", label: `${minStrength}+ OVR` });
  if (maxPrice) {
    chips.push({
      key: "maxPrice",
      label: `<= KES ${maxPrice.toLocaleString("en-KE")}`,
    });
  }
  if (minPrice) {
    chips.push({
      key: "minPrice",
      label: `>= KES ${minPrice.toLocaleString("en-KE")}`,
    });
  }
  if (minEpics) chips.push({ key: "minEpics", label: `${minEpics}+ Epics` });
  if (minCoins) {
    chips.push({
      key: "minCoins",
      label: `${minCoins.toLocaleString("en-KE")}+ Coins`,
    });
  }
  if (allowsSwap) chips.push({ key: "swap", label: "Swap Preference" });
  if (konamiStatus === "unlinked") chips.push({ key: "konami", label: "Unlinked ID" });
  if (sortBy === "price_asc") chips.push({ key: "sort", label: "Lowest Price" });
  if (sortBy === "strength_desc") chips.push({ key: "sort", label: "Highest OVR" });
  if (sortBy === "coins_desc") chips.push({ key: "sort", label: "Most Coins" });
  if (searchText && hasStructuredFilters) {
    chips.push({ key: "search", label: `“${searchText}”` });
  }

  const params = new URLSearchParams();
  if (searchText) params.set("search", searchText);
  if (platform) params.set("platform", platform);
  if (minPrice) params.set("minPrice", String(minPrice));
  if (maxPrice) params.set("maxPrice", String(maxPrice));
  if (minStrength) params.set("minStrength", String(minStrength));
  if (minEpics) params.set("minEpics", String(minEpics));
  if (minCoins) params.set("minCoins", String(minCoins));
  if (allowsSwap) params.set("swap", "1");
  if (konamiStatus) params.set("konami", konamiStatus);
  if (sortBy) params.set("sortBy", sortBy);

  const qs = params.toString();
  const browseHref = qs ? `/browse?${qs}` : "/browse";

  return {
    raw,
    searchText,
    platform,
    konamiStatus,
    minPrice,
    maxPrice,
    minStrength,
    minEpics,
    minCoins,
    allowsSwap: allowsSwap || undefined,
    sortBy,
    chips,
    hasStructuredFilters,
    browseHref,
    apiQueryString: qs,
  };
}

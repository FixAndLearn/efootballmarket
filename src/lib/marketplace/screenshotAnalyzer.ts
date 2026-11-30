import {
  POPULAR_META_MANAGERS,
  POPULAR_META_PLAYERS,
} from "@/lib/marketplace/listingFilters";
import type { Platform, Playstyle } from "@/types/database";

export interface ExtractedSquadFacts {
  overallTeamStrength?: number;
  epicPlayersCount?: number;
  coinBalance?: number;
  priceKes?: number;
  platform?: Platform;
  playstyle?: Playstyle;
  konamiIdStatus?: "unlinked" | "linked_changeable";
  linkVerifiedNotLinked?: boolean;
  managerName?: string;
  formation?: string;
  keyPlayers: string[];
  matchedFields: string[];
  rawTextSnippet?: string;
}

export interface CanvasImageFingerprint {
  dhashBits: string;
  width: number;
  height: number;
}

const PLAYSTYLE_HINTS: Array<{ pattern: RegExp; value: Playstyle }> = [
  { pattern: /\bquick\s*counter\b|\bqc\b/i, value: "quick_counter" },
  { pattern: /\blong\s*ball\s*counter\b|\blbc\b/i, value: "long_ball_counter" },
  { pattern: /\bpossession\s*(?:game)?\b/i, value: "possession" },
  { pattern: /\bout\s*wide\b/i, value: "out_wide" },
  { pattern: /\blong\s*ball\b/i, value: "long_ball" },
];

const PLATFORM_HINTS: Array<{ pattern: RegExp; value: Platform }> = [
  { pattern: /\b(iphone|ios|ipad|apple)\b/i, value: "ios" },
  { pattern: /\b(android|samsung|tecno|infinix|redmi|xiaomi)\b/i, value: "android" },
  { pattern: /\b(ps5|playstation\s*5)\b/i, value: "playstation_5" },
  { pattern: /\b(ps4|playstation\s*4)\b/i, value: "playstation_4" },
  { pattern: /\b(steam|pc)\b/i, value: "pc_steam" },
  { pattern: /\b(xbox)\b/i, value: "xbox_series_x" },
];

/**
 * Pure deterministic parser that extracts eFootball squad metadata from either
 * browser OCR text (Game Plan / Link Data screenshots) or pasted WhatsApp/TikTok
 * squad captions.
 */
export function parseEfootballSquadText(rawText: string): ExtractedSquadFacts {
  const clean = String(rawText || "").replace(/\s+/g, " ").trim();
  const result: ExtractedSquadFacts = {
    keyPlayers: [],
    matchedFields: [],
  };

  if (!clean) return result;
  result.rawTextSnippet = clean.slice(0, 260);

  // 1. Collective Strength / OVR (2600 - 3599 typical eFootball squads; also accepts 2000+)
  const labeledOvr = clean.match(
    /(?:team\s*strength|collective\s*strength|overall|ovr|strength)\D{0,14}([23]\d{3})/i
  );
  if (labeledOvr) {
    const num = Number(labeledOvr[1]);
    if (num >= 2000 && num <= 3999) {
      result.overallTeamStrength = num;
      result.matchedFields.push("Team OVR");
    }
  } else {
    const looseOvr = clean.match(/\b(2[5-9]\d{2}|3[0-5]\d{2})\b/);
    if (looseOvr) {
      result.overallTeamStrength = Number(looseOvr[1]);
      result.matchedFields.push("Team OVR");
    }
  }

  // 2. Epic / Big Time count
  const epicMatch = clean.match(/(\d{1,3})\s*(?:\+?\s*)?(?:epics?|big\s*time|show\s*time|boosters?)/i);
  if (epicMatch) {
    const ep = Number(epicMatch[1]);
    if (ep >= 1 && ep <= 150) {
      result.epicPlayersCount = ep;
      result.matchedFields.push("Epic Count");
    }
  }

  // 3. Coin balance
  const coinMatch = clean.match(/(\d[\d,]{1,7})\s*(?:efootball\s*)?coins?/i) ||
    clean.match(/coins?\D{0,8}(\d[\d,]{1,7})/i);
  if (coinMatch) {
    const coins = Number(coinMatch[1].replace(/,/g, ""));
    if (Number.isFinite(coins) && coins >= 10 && coins <= 500_000) {
      result.coinBalance = coins;
      result.matchedFields.push("Coins");
    }
  }

  // 4. Optional asking price (from pasted caption e.g. "KES 2,500" or "2500 bob")
  const priceMatch = clean.match(/(?:kes|ksh|shs?|price)\D{0,8}(\d[\d,]{2,6})/i) ||
    clean.match(/(\d[\d,]{2,6})\s*(?:kes|ksh|bob)\b/i);
  if (priceMatch) {
    const price = Number(priceMatch[1].replace(/,/g, ""));
    if (Number.isFinite(price) && price >= 100 && price <= 250_000) {
      result.priceKes = price;
      result.matchedFields.push("Price");
    }
  }

  // 5. Playstyle
  for (const hint of PLAYSTYLE_HINTS) {
    if (hint.pattern.test(clean)) {
      result.playstyle = hint.value;
      result.matchedFields.push("Playstyle");
      break;
    }
  }

  // 6. Platform
  for (const hint of PLATFORM_HINTS) {
    if (hint.pattern.test(clean)) {
      result.platform = hint.value;
      result.matchedFields.push("Platform");
      break;
    }
  }

  // 7. Formation (e.g. 4-2-1-3, 4-3-1-2, 4-1-2-3, 3-2-3-2)
  const formationMatch = clean.match(/\b([345]-[1-4](?:-[1-4]){1,2})\b/);
  if (formationMatch) {
    result.formation = formationMatch[1];
    result.matchedFields.push("Formation");
  }

  // 8. Link Data screenshot detection ("Not Linked" / "Unlinked" / "Clean Konami")
  const hasKonamiScreen = /link\s*data|konami\s*id|google\s*play|game\s*center/i.test(clean);
  if (/\bnot\s*linked\b|\bunlinked\b|\bclean\s*(?:konami\s*)?id\b/i.test(clean)) {
    result.konamiIdStatus = "unlinked";
    result.linkVerifiedNotLinked = hasKonamiScreen || /\bnot\s*linked\b/i.test(clean);
    result.matchedFields.push("Unlinked ID");
  } else if (/\blinked\b/i.test(clean) && hasKonamiScreen) {
    result.konamiIdStatus = "linked_changeable";
  }

  // 9. Manager detection
  const lower = clean.toLowerCase();
  for (const manager of POPULAR_META_MANAGERS) {
    if (lower.includes(manager.toLowerCase())) {
      result.managerName = manager;
      result.matchedFields.push("Manager");
      break;
    }
  }

  // 10. Star Epic/Big-Time player detection
  const foundPlayers: string[] = [];
  for (const player of POPULAR_META_PLAYERS) {
    const token = player.toLowerCase();
    const lastWord = token.split(/\s+/).pop() || token;
    if (
      lower.includes(token) ||
      (lastWord.length >= 5 && new RegExp(`\\b${lastWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(lower))
    ) {
      if (!foundPlayers.includes(player)) foundPlayers.push(player);
    }
    if (foundPlayers.length >= 8) break;
  }
  if (foundPlayers.length > 0) {
    result.keyPlayers = foundPlayers;
    result.matchedFields.push("Key Players");
  }

  return result;
}

/**
 * Computes a 64-bit grayscale average perceptual hash on the browser <canvas>
 * BEFORE any watermark is painted onto the screenshot.
 */
export async function computeCanvasImageFingerprint(
  file: File
): Promise<CanvasImageFingerprint | null> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const width = img.naturalWidth || img.width;
        const height = img.naturalHeight || img.height;
        const canvas = document.createElement("canvas");
        canvas.width = 8;
        canvas.height = 8;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, 8, 8);
        const { data } = ctx.getImageData(0, 0, 8, 8);
        const grays: number[] = [];
        for (let i = 0; i < data.length; i += 4) {
          const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
          grays.push(lum);
        }
        const mean = grays.reduce((acc, v) => acc + v, 0) / grays.length;
        const dhashBits = grays.map((v) => (v >= mean ? "1" : "0")).join("");
        URL.revokeObjectURL(objectUrl);
        resolve({ dhashBits, width, height });
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

/**
 * Lazy-loaded browser OCR scanner using tesseract.js. Runs strictly client-side
 * on demand, caps execution time at 14s, and gracefully returns null if offline
 * or worker initialization is unavailable.
 */
export async function scanScreenshotWithBrowserOcr(
  file: File,
  onProgress?: (pct: number) => void
): Promise<ExtractedSquadFacts | null> {
  if (typeof window === "undefined") return null;

  try {
    const Tesseract = await import("tesseract.js");
    const run = async (): Promise<ExtractedSquadFacts | null> => {
      const worker = await Tesseract.createWorker("eng", 1, {
        logger: (m: { status?: string; progress?: number }) => {
          if (m.status === "recognizing text" && typeof m.progress === "number") {
            onProgress?.(Math.round(m.progress * 100));
          }
        },
      });
      try {
        const {
          data: { text },
        } = await worker.recognize(file);
        return parseEfootballSquadText(text || "");
      } finally {
        await worker.terminate().catch(() => {});
      }
    };

    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 14_000));
    return await Promise.race([run(), timeout]);
  } catch {
    return null;
  }
}

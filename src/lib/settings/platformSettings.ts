import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";

export interface PlatformSettings {
  platformFeePercent: number;
  escrowInspectionHours: number;
  minWithdrawalAmount: number;
  source: "database" | "defaults";
}

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  platformFeePercent: 5,
  escrowInspectionHours: 24,
  minWithdrawalAmount: 200,
  source: "defaults",
};

const CACHE_TTL_MS = 30_000;

let cachedSettings: { value: PlatformSettings; expiresAt: number } | null = null;

function parseSetting(raw: unknown, min: number, max: number): number | null {
  // Number(null) and Number("") are zero; clamping those to the minimum
  // would silently turn a missing 24h inspection policy into a 1h deadline.
  if ((typeof raw !== "number" && typeof raw !== "string") ||
      (typeof raw === "string" && !raw.trim())) return null;
  const num = Number(raw);
  return Number.isFinite(num) && num >= min && num <= max ? num : null;
}

export function invalidatePlatformSettingsCache(): void {
  cachedSettings = null;
}

export async function getPlatformSettings(
  clientOverride?: SupabaseClient,
  options: { fresh?: boolean } = {}
): Promise<PlatformSettings> {
  // Financial decisions must re-read the current policy. A cached value can
  // conceal a database outage or a recently extended inspection period.
  if (options.fresh) cachedSettings = null;
  else if (cachedSettings && Date.now() < cachedSettings.expiresAt) {
    return cachedSettings.value;
  }

  try {
    const client =
      clientOverride || (hasServiceRoleKey() ? createAdminClient() : null);

    if (!client) {
      return DEFAULT_PLATFORM_SETTINGS;
    }

    const { data, error } = await client
      .from("system_settings")
      .select("key, value")
      .in("key", [
        "platform_fee_percent",
        "escrow_inspection_hours",
        "min_withdrawal_amount",
      ]);

    if (error || !data) {
      return DEFAULT_PLATFORM_SETTINGS;
    }

    const map = new Map<string, unknown>();
    for (const row of data) {
      if (row && typeof row.key === "string") {
        map.set(row.key, row.value);
      }
    }

    const platformFeePercent = parseSetting(map.get("platform_fee_percent"), 0, 25);
    const escrowInspectionHours = parseSetting(map.get("escrow_inspection_hours"), 1, 168);
    const minWithdrawalAmount = parseSetting(map.get("min_withdrawal_amount"), 50, 50000);
    // Incomplete/corrupt policy is a degraded source, not a confirmed DB
    // value. Financial routes and scheduled release explicitly refuse defaults.
    if (platformFeePercent === null || escrowInspectionHours === null || minWithdrawalAmount === null) {
      return DEFAULT_PLATFORM_SETTINGS;
    }

    const resolved: PlatformSettings = {
      platformFeePercent,
      escrowInspectionHours,
      minWithdrawalAmount,
      source: "database",
    };

    cachedSettings = {
      value: resolved,
      expiresAt: Date.now() + CACHE_TTL_MS,
    };
    return resolved;
  } catch {
    return DEFAULT_PLATFORM_SETTINGS;
  }
}

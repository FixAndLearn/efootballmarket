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

function clampSetting(raw: unknown, min: number, max: number, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function invalidatePlatformSettingsCache(): void {
  cachedSettings = null;
}

export async function getPlatformSettings(
  clientOverride?: SupabaseClient
): Promise<PlatformSettings> {
  if (cachedSettings && Date.now() < cachedSettings.expiresAt) {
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

    const resolved: PlatformSettings = {
      platformFeePercent: clampSetting(
        map.get("platform_fee_percent"),
        0,
        25,
        DEFAULT_PLATFORM_SETTINGS.platformFeePercent
      ),
      escrowInspectionHours: clampSetting(
        map.get("escrow_inspection_hours"),
        1,
        168,
        DEFAULT_PLATFORM_SETTINGS.escrowInspectionHours
      ),
      minWithdrawalAmount: clampSetting(
        map.get("min_withdrawal_amount"),
        50,
        50000,
        DEFAULT_PLATFORM_SETTINGS.minWithdrawalAmount
      ),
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

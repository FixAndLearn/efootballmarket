import { NextResponse } from "next/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { getPlatformSettings } from "@/lib/settings/platformSettings";

export const dynamic = "force-dynamic";

export async function GET() {
  const client = hasServiceRoleKey() ? createAdminClient() : undefined;
  const settings = await getPlatformSettings(client);

  return NextResponse.json(
    {
      platformFeePercent: settings.platformFeePercent,
      escrowInspectionHours: settings.escrowInspectionHours,
      minWithdrawalAmount: settings.minWithdrawalAmount,
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
      },
    }
  );
}

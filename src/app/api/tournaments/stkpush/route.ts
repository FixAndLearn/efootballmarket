import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * An earlier STK prompt can settle even after a local timeout or a provider
 * error. Until provider-negative evidence and a once-only retry protocol can
 * be reconciled, no new tournament M-Pesa request may be sent. The matching
 * database migration also blocks older app instances and the shared fallback.
 * Existing payments can still be verified through /payment-status.
 */
export async function POST() {
  return NextResponse.json(
    {
      error:
        "New tournament M-Pesa prompts are paused while earlier payments are reconciled. Do not pay again; check any earlier payment status or contact support. No new prompt was sent.",
      code: "TOURNAMENT_STK_PAUSED",
    },
    { status: 409 }
  );
}

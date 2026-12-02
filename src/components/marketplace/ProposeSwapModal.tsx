import Link from "next/link";
import { Listing } from "@/types/database";

/**
 * Kept as a fail-closed compatibility component for any old listing surface
 * that still imports it. No swap proposal or cash top-up may be submitted
 * until a two-listing reservation, delivery, and payout protocol is ready.
 */
export function ProposeSwapModal({ listing }: { listing: Listing }) {
  return (
    <div className="rounded-xl border border-sx-amber-border bg-sx-amber-tint p-4 space-y-2 text-xs text-sx-ink-soft">
      <strong className="block text-sx-amber-text">Squad swaps and cash top-ups are paused</strong>
      <p>
        No new swap proposal can be made for {listing.title}. Do not transfer money or share Konami credentials for a swap.
        Existing swap orders require Escrow Desk review before either listing can change hands.
      </p>
      <Link href="/contact" className="font-bold text-sx-green-text underline">
        Contact the Escrow Desk
      </Link>
    </div>
  );
}

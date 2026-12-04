"use client";

import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { ShieldCheck, ShoppingCart } from "lucide-react";

export interface BuyNowButtonProps {
  listingId: string;
  priceFormatted: string;
  compact?: boolean;
}

/**
 * Routes buyers straight into the unified M-Pesa Till 1572931 Checkout (`/pay/[id]`)
 * instead of creating premature `payment_pending` orders before a buyer enters
 * their M-Pesa phone number.
 */
export function BuyNowButton({ listingId, priceFormatted, compact = false }: BuyNowButtonProps) {
  const checkoutHref = `/pay/${listingId}`;

  if (compact) {
    return (
      <Link href={checkoutHref} className="inline-block shrink-0">
        <Button
          variant="gold"
          size="sm"
          className="font-bold text-xs whitespace-nowrap px-3.5 py-2.5 shadow-md shadow-amber-500/10 active:scale-95 transition"
        >
          <ShoppingCart className="w-3.5 h-3.5 mr-1.5" />
          <span>Buy Now</span>
        </Button>
      </Link>
    );
  }

  return (
    <div className="w-full space-y-2.5">
      <Link href={checkoutHref} className="block w-full">
        <Button
          variant="gold"
          size="lg"
          className="w-full font-bold text-sm whitespace-nowrap shadow-xl shadow-amber-500/10"
        >
          <ShoppingCart className="w-4 h-4 shrink-0" />
          <span>Buy Now · {priceFormatted}</span>
        </Button>
      </Link>

      <p className="text-[11px] text-sx-muted text-center flex items-center justify-center gap-1.5 pt-0.5">
        <ShieldCheck className="w-3.5 h-3.5 text-sx-green-text" />
        KES 0 buyer fee · Follow the protected checkout instructions
      </p>
    </div>
  );
}

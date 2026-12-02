"use client";

import { Button } from "@/components/ui/Button";
import { WithdrawModal } from "@/components/seller/WithdrawModal";
import { formatCurrency } from "@/lib/utils";
import { ShieldAlert } from "lucide-react";
import { useState } from "react";

export interface EarningsWithdrawSectionProps {
  availableBalance: number;
  escrowBalance: number;
}

export function EarningsWithdrawSection({ availableBalance, escrowBalance }: EarningsWithdrawSectionProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-xl bg-sx-canvas border border-sx-amber-border">
      <div className="space-y-1">
        <span className="text-xs uppercase font-bold text-sx-muted tracking-wider">
          Recorded Available Balance
        </span>
        <div className="text-3xl font-extrabold text-sx-green-text font-display font-mono">
          {formatCurrency(availableBalance)}
        </div>
        <p className="text-xs text-sx-amber-text flex items-start gap-1.5">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          New M-Pesa withdrawals are paused. No additional balance is reserved by this page;
          existing requests require provider-statement reconciliation.
        </p>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => setIsOpen(true)}>
        Why are withdrawals paused?
      </Button>
      <WithdrawModal availableBalance={availableBalance} escrowBalance={escrowBalance}
        isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </div>
  );
}

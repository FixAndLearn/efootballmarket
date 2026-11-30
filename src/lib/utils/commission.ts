export function getCommissionCap(feePercent: number = 5): number {
  const pct = Number(feePercent);
  if (!Number.isFinite(pct) || pct <= 0) return 0;
  if (pct === 5) return 500;
  return Math.max(500, Math.round(10000 * (pct / 100)));
}

export function formatCommissionSchedule(feePercent: number = 5): string {
  const pct = Number(feePercent);
  if (!Number.isFinite(pct) || pct <= 0) return "0% (Promo — free transfer)";
  const cap = getCommissionCap(pct);
  return `${pct}% (min KES 50, max KES ${cap.toLocaleString()})`;
}

/**
 * Platform Escrow Commission Fee Calculator
 * Default schedule: 5% of account value, bounded between KES 50 (minimum) and KES 500 (maximum).
 * When a custom `platform_fee_percent` is configured in `system_settings`, calculates that exact percentage
 * (0% => KES 0; >0% => bounded >= KES 50, preserving the KES 500 cap at the default 5% tier).
 */
export function calculateEscrowCommission(
  amount: number,
  feePercent: number = 5
): number {
  const numericAmount = Number(amount);
  const pct = Number(feePercent);
  if (!numericAmount || isNaN(numericAmount) || numericAmount <= 0) return 0;
  if (!Number.isFinite(pct) || pct <= 0) return 0;

  const rawCommission = Math.round(numericAmount * (pct / 100));
  const scaledCap = getCommissionCap(pct);
  return Math.min(scaledCap, Math.max(50, rawCommission));
}

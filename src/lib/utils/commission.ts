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
  if (pct === 5) {
    return Math.min(500, Math.max(50, rawCommission));
  }
  const scaledCap = Math.max(500, Math.round(10000 * (pct / 100)));
  return Math.min(scaledCap, Math.max(50, rawCommission));
}

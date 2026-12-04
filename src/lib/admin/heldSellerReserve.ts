type ReserveFields = {
  held_amount?: number | string | null;
  initial_release_amount?: number | string | null;
  net_amount?: number | string | null;
};

/** Mirrors complete_manual_buyer_refund: this is the seller's held reserve,
 * not the buyer's gross refund or already-released seller funds.
 */
export function heldSellerReserve(escrow: ReserveFields): number {
  const held = Number(escrow.held_amount ?? 0);
  const released = Number(escrow.initial_release_amount ?? 0);
  const net = Number(escrow.net_amount);
  if (![held, released, net].every(Number.isFinite) || held < 0 || released < 0 || net <= 0) {
    throw new Error("Escrow reserve amounts are unavailable. Reconcile the ledger before refunding.");
  }
  return held > 0 ? held : released === 0 ? net : 0;
}

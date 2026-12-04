/** Reconcile a paged, exact refund queue after other operators close cases. */
export function refundQueueFallbackPage(
  page: number,
  pageSize: number,
  refundCount: number,
  visibleRows: number
): number | null {
  if (![page, pageSize, refundCount, visibleRows].every(Number.isSafeInteger) ||
      page < 0 || pageSize < 1 || refundCount < 0 || visibleRows < 0 ||
      visibleRows > pageSize || refundCount < page * pageSize + visibleRows) {
    throw new Error("Incomplete refund queue response. Refresh before reconciling payouts.");
  }
  if (visibleRows !== 0) return null;
  if (page > 0 && refundCount <= page * pageSize) {
    // Another operator may have resolved the only cases on the final page.
    return Math.max(0, Math.ceil(refundCount / pageSize) - 1);
  }
  if (refundCount > page * pageSize) {
    throw new Error("Refund queue count and page disagree. Refresh before reconciling payouts.");
  }
  return null; // An actually empty first page is only clear when count is zero.
}

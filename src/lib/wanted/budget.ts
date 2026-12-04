export const MIN_WANTED_BUDGET_KES = 100;
export const MAX_WANTED_BUDGET_KES = 1_000_000;

/** Accept whole-shilling budgets within the range supported by the marketplace UI. */
export function parseWantedBudget(input: unknown): number | null {
  if (typeof input !== "number" && typeof input !== "string") return null;
  if (typeof input === "string" && !/^\d+$/.test(input.trim())) return null;

  const budget = Number(input);
  if (
    !Number.isSafeInteger(budget) ||
    budget < MIN_WANTED_BUDGET_KES ||
    budget > MAX_WANTED_BUDGET_KES
  ) {
    return null;
  }
  return budget;
}

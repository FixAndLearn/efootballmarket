/**
 * Structured outcomes for a checkout / STK initiation failure.
 *
 * The checkout UI must tell two very different failures apart:
 *
 *  - A DEFINITIVE no-payment failure: the request was fully handled and no
 *    provider request, Manual Till instruction or durable money movement was
 *    started (validation, a clean pre-provider configuration fault, a failed
 *    intent insert, a transient read). The buyer may safely try again, so the
 *    form clears its uncertainty lock and re-enables the pay button.
 *
 *  - A RECONCILIATION failure: a prior or active attempt may still settle, the
 *    complete history could not be verified, or the order is legacy/terminal.
 *    No new payment may be started; the buyer is directed to the Order Room or
 *    the Escrow Desk. The form keeps its uncertainty lock.
 *
 * Anything that is neither (an unknown throw, a lost network response, a
 * provider request that may have been accepted) is treated as AMBIGUOUS by the
 * route and keeps the lock. Money safety always wins over convenience.
 */

export class PaymentRetryableError extends Error {
  readonly retrySafe = true as const;
  readonly code: string;
  constructor(message: string, code = "PAYMENT_RETRYABLE") {
    super(message);
    this.name = "PaymentRetryableError";
    this.code = code;
  }
}

export class PaymentReconciliationError extends Error {
  readonly retrySafe = false as const;
  readonly code: string;
  constructor(message: string, code = "PAYMENT_RECONCILIATION_REQUIRED") {
    super(message);
    this.name = "PaymentReconciliationError";
    this.code = code;
  }
}

/**
 * A pre-provider provider fault keeps its original (possibly credential-bearing)
 * message for the operator-facing stkpush route, but is tagged retry-safe so the
 * buyer-facing checkout route can return a generic, safe "try again" response.
 */
export function tagRetrySafeProviderError(error: unknown): void {
  if (typeof error === "object" && error !== null) {
    (error as { retrySafe?: boolean }).retrySafe = true;
  }
}

export function isRetrySafePaymentError(error: unknown): boolean {
  return (
    error instanceof PaymentRetryableError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { retrySafe?: boolean }).retrySafe === true)
  );
}

export function isReconciliationPaymentError(error: unknown): boolean {
  return error instanceof PaymentReconciliationError;
}

/** A failed row is ignorable only if no provider request or callback ever existed. */
export function isProvenPreProviderFailure(payment: {
  status?: unknown;
  checkout_request_id?: unknown;
  merchant_request_id?: unknown;
  result_desc?: unknown;
  raw_callback?: unknown;
}): boolean {
  const callback = payment.raw_callback;
  return payment.status === "failed" &&
    !payment.checkout_request_id && !payment.merchant_request_id &&
    payment.result_desc === "Provider request was not started." &&
    (callback == null || (typeof callback === "object" &&
      !Array.isArray(callback) && Object.keys(callback).length === 0));
}

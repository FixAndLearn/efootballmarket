"use client";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { formatCurrency } from "@/lib/utils";
import { normalizePhoneNumber } from "@/lib/utils/phone";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Phone,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

export interface MpesaPaymentModalProps {
  orderId: string;
  orderNumber: string;
  amount: number;
  currency: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  defaultPhone?: string;
  initialMode?: "stk" | "manual";
  initialSubmittedReceipt?: string | null;
  initialFailedReason?: string | null;
  allowStkPayment?: boolean;
  isSwapTopUp?: boolean;
}

export function MpesaPaymentModal({
  orderId,
  orderNumber,
  amount,
  currency,
  isOpen,
  onClose,
  onSuccess,
  defaultPhone = "",
  initialMode = "stk",
  initialSubmittedReceipt = null,
  initialFailedReason = null,
  allowStkPayment = false,
  isSwapTopUp = false,
}: MpesaPaymentModalProps) {
  const [mode, setMode] = useState<"stk" | "manual">(initialMode);
  const [phoneNumber, setPhoneNumber] = useState(defaultPhone);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<
    "idle" | "awaiting_pin" | "completed" | "failed"
  >("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [checkoutRequestId, setCheckoutRequestId] = useState<string | null>(
    null
  );
  const [timerSeconds, setTimerSeconds] = useState(45);
  const [isCheckingManual, setIsCheckingManual] = useState(false);
  const [manualNote, setManualNote] = useState("");
  const [receiptCode, setReceiptCode] = useState(initialSubmittedReceipt || "");
  const [submittedReceipt, setSubmittedReceipt] = useState<string | null>(
    initialSubmittedReceipt
  );
  const [isVerifyingReceipt, setIsVerifyingReceipt] = useState(false);
  const [receiptError, setReceiptError] = useState("");

  const completedRef = useRef(false);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  useEffect(() => {
    if (!isOpen) return;
    setMode(allowStkPayment ? initialMode : "manual");
    if (defaultPhone && !phoneNumber) {
      setPhoneNumber(defaultPhone);
    }
    if (initialSubmittedReceipt) {
      setSubmittedReceipt(initialSubmittedReceipt);
      if (!receiptCode) setReceiptCode(initialSubmittedReceipt);
    }
    if (initialFailedReason && status === "idle") {
      setErrorMessage(initialFailedReason);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialMode, defaultPhone, initialSubmittedReceipt, allowStkPayment]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const handleCompleteSuccess = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    setStatus("completed");
    setTimeout(() => {
      onSuccessRef.current();
    }, 800);
  }, []);

  // The orders table is not currently in the Realtime publication. Even if
  // enabled later, an order status alone cannot prove a provider settlement;
  // cancellation/refund also change it. Only /api/payments/status verifies the
  // linked provider receipt and may complete this modal.
  // Poll every 1.5s while awaiting the M-Pesa PIN.
  useEffect(() => {
    if (!isOpen || status !== "awaiting_pin") return;
    let stopped = false;
    let inFlight = false;
    const interval = setInterval(async () => {
      if (completedRef.current || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;

      try {
        const res = await fetch(
          `/api/payments/status?checkoutRequestId=${encodeURIComponent(
            checkoutRequestId || ""
          )}&orderId=${encodeURIComponent(orderId)}&_t=${Date.now()}`,
          {
            cache: "no-store",
            headers: {
              Pragma: "no-cache",
              "Cache-Control": "no-cache, no-store, must-revalidate",
            },
          }
        );
        if (stopped || !res.ok) return;
        const data = await res.json();
        if (stopped) return;
        if (data.status === "completed") {
          clearInterval(interval);
          handleCompleteSuccess();
        } else if (data.status === "failed") {
          setStatus("failed");
          setErrorMessage(data.resultDesc || "Payment was rejected or cancelled.");
          clearInterval(interval);
        }
      } catch (err) {
        if (!stopped) console.error("Polling error:", err);
      } finally {
        inFlight = false;
      }
    }, 1500);
    return () => { stopped = true; clearInterval(interval); };
  }, [isOpen, status, checkoutRequestId, orderId, handleCompleteSuccess]);

  // 3. Countdown timer
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (status === "awaiting_pin" && timerSeconds > 0) {
      timer = setTimeout(() => setTimerSeconds((prev) => prev - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [status, timerSeconds]);

  if (!isOpen) return null;

  const handleInitiateSTK = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allowStkPayment) return;
    setLoading(true);
    setErrorMessage("");
    setManualNote("");
    setReceiptError("");
    completedRef.current = false;

    const normPhone = normalizePhoneNumber(phoneNumber.trim());
    if (!normPhone.isValid || !/^254[17]\d{8}$/.test(normPhone.digits)) {
      setErrorMessage(
        "Please enter a valid Safaricom phone number (e.g. +254 7XX XXX XXX or 07XXXXXXXX)."
      );
      setLoading(false);
      return;
    }

    try {
      const res = await fetch("/api/payments/mpesa/stkpush", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          phoneNumber: normPhone.digits,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        // A retry-safe failure means no payment was started: the server proved
        // the request never reached M-Pesa (or the intent could not be saved).
        // Show its truthful, actionable message and let the buyer try again
        // rather than the ambiguous "payment may be in flight" warning.
        if (data?.retrySafe === true) {
          throw new Error(
            data.error || "No payment was started. Please try again in a moment."
          );
        }
        if (res.status === 503 || data?.code === "PROVIDER_NOT_CONFIGURED") {
          throw new Error(
            "STK push is temporarily unavailable. This order may already have a payment in flight; do not send a new Manual Till transfer. Contact the Escrow Desk with your order number, or submit an existing receipt below."
          );
        }
        throw new Error(data.error || "Failed to initiate M-Pesa payment");
      }

      setCheckoutRequestId(data.checkoutRequestId);
      setStatus("awaiting_pin");
      setTimerSeconds(45);
    } catch (err: any) {
      setErrorMessage(err.message || "An error occurred");
    } finally {
      setLoading(false);
    }
  };

  const handleManualCheck = async () => {
    setIsCheckingManual(true);
    setManualNote("Checking for a provider-confirmed M-Pesa settlement...");

    const checkStatus = async (): Promise<"confirmed" | "pending" | "unavailable"> => {
      try {
        const res = await fetch(
          `/api/payments/status?checkoutRequestId=${encodeURIComponent(
            checkoutRequestId || ""
          )}&orderId=${encodeURIComponent(
            orderId
          )}&forceCheck=true&_t=${Date.now()}`,
          {
            cache: "no-store",
            headers: {
              Pragma: "no-cache",
              "Cache-Control": "no-cache, no-store, must-revalidate",
            },
          }
        );
        if (!res.ok) {
          const failure = await res.json().catch(() => ({}));
          setManualNote(failure.error || "Status could not be checked. A transfer may still be in flight; do not pay again. Contact the Escrow Desk.");
          return "unavailable";
        }
        const data = await res.json();
        if (data.status === "completed") {
          handleCompleteSuccess();
          return "confirmed";
        }
        if (data.status === "failed") {
          setStatus("failed");
          setErrorMessage(data.resultDesc || "The original STK attempt was not confirmed. Another Till transfer may still exist.");
          return "confirmed";
        }
        if (data.status !== "pending") {
          setManualNote("Status could not be interpreted. A transfer may still be in flight; do not pay again. Contact the Escrow Desk.");
          return "unavailable";
        }
        return "pending";
      } catch {
        setManualNote("Status could not be checked. A transfer may still be in flight; do not pay again. Contact the Escrow Desk.");
        return "unavailable";
      }
    };

    const initialResult = await checkStatus();
    if (initialResult !== "pending") {
      setIsCheckingManual(false);
      return;
    }

    setTimeout(async () => {
      const secondResult = await checkStatus();
      if (secondResult === "pending") {
        setManualNote(
          "No provider-confirmed settlement is available yet. This does not prove no transfer occurred. Submit any existing M-Pesa receipt for Escrow Desk reconciliation; do not pay again."
        );
      }
      setIsCheckingManual(false);
    }, 1200);
  };

  const handleVerifyReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = receiptCode.trim().toUpperCase();
    if (!cleanCode) {
      setReceiptError(
        "Please enter your M-Pesa receipt code (e.g. UJD9J9UHFD)."
      );
      return;
    }

    if (!/^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{10}$/.test(cleanCode)) {
      setReceiptError(
        "Enter the 10-character Safaricom M-Pesa receipt code with letters and digits (e.g. UJD9J9UHFD)."
      );
      return;
    }

    setIsVerifyingReceipt(true);
    setReceiptError("");
    setManualNote("");

    try {
      const res = await fetch("/api/payments/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          receiptNumber: cleanCode,
          checkoutRequestId: checkoutRequestId || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to verify M-Pesa receipt.");
      }

      if (data.status === "completed") {
        handleCompleteSuccess();
      } else if (data.status === "pending_verification") {
        setSubmittedReceipt(cleanCode);
        setManualNote(
          data.message ||
            "Receipt claim recorded. Escrow unlocks only after provider or statement-backed confirmation; do not transfer again."
        );
      } else {
        setReceiptError("Verification pending. Please wait a moment.");
      }
    } catch (err: any) {
      setReceiptError(
        err.message || "Receipt status could not be confirmed. Do not pay again; contact the Escrow Desk with your original receipt."
      );
    } finally {
      setIsVerifyingReceipt(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`M-Pesa Escrow Payment for Order ${orderNumber}`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md bg-sx-canvas border border-sx-border rounded-2xl shadow-2xl overflow-hidden p-6 max-h-[92vh] overflow-y-auto space-y-5"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Payment Modal"
          className="absolute top-4 right-4 text-sx-muted hover:text-sx-ink transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Header */}
        <div className="flex items-center gap-3 pr-6">
          <div className="w-11 h-11 rounded-xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-sx-ink font-display">
              {allowStkPayment ? "Fund Escrow via M-Pesa" : isSwapTopUp ? "Swap Top-Up Support (Paused)" : "Existing Order · Receipt Reconciliation"}
            </h3>
            <p className="text-xs text-sx-muted">
              Order #{orderNumber} · verified payment required
            </p>
          </div>
        </div>

        {/* Amount Summary Strip */}
        <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border flex items-center justify-between text-sm">
          <span className="text-sx-muted text-xs font-semibold uppercase tracking-wide">
            {allowStkPayment ? "Escrow Deposit Total" : isSwapTopUp ? "Quoted Top-Up — Do Not Pay Again" : "Original Order Total — Do Not Pay Again"}
          </span>
          <span className="font-black text-sx-green-text text-base font-mono">
            {formatCurrency(amount, currency)}
          </span>
        </div>

        {/* Mode Switcher when idle */}
        {status === "idle" && allowStkPayment && (
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-sx-subtle border border-sx-border text-xs font-bold">
            <button
              type="button"
              onClick={() => setMode("stk")}
              className={`py-2 px-3 rounded-lg transition-colors cursor-pointer ${
                mode === "stk"
                  ? "bg-sx-green text-white shadow-sm"
                  : "text-sx-muted hover:text-sx-ink"
              }`}
            >
              Instant STK Push
            </button>
            <button
              type="button"
              onClick={() => setMode("manual")}
              className={`py-2 px-3 rounded-lg transition-colors cursor-pointer ${
                mode === "manual"
                  ? "bg-sx-green text-white shadow-sm"
                  : "text-sx-muted hover:text-sx-ink"
              }`}
            >
              Submit Receipt
            </button>
          </div>
        )}

        {/* Idle State: Instant STK Tab */}
        {status === "idle" && mode === "stk" && allowStkPayment && (
          <form onSubmit={handleInitiateSTK} className="space-y-4">
            <Input
              label="Safaricom M-Pesa Phone Number"
              placeholder="e.g. +254 7XX XXX XXX or 07XXXXXXXX"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              leftIcon={<Phone className="w-4 h-4" />}
              error={errorMessage}
              helperText="You will receive a Safaricom M-Pesa PIN prompt on this phone."
              required
            />

            <Button
              type="submit"
              variant="gold"
              size="lg"
              className="w-full font-bold"
              isLoading={loading}
            >
              Send STK Push Prompt
            </Button>

            <div className="pt-2 border-t border-sx-border flex items-center justify-between text-[11px] text-sx-muted">
              <span>Already transferred by Till?</span>
              <button
                type="button"
                onClick={() => setMode("manual")}
                className="font-bold text-sx-green-text hover:underline cursor-pointer"
              >
                Submit Receipt &rarr;
              </button>
            </div>
          </form>
        )}

        {/* An order may exist before any payment intent. This modal logs a
            receipt only; purchase Till instructions require /pay checkout to
            create a durable payment attempt first. */}
        {status === "idle" && mode === "manual" && (
          <div className="space-y-4">
            <p className="text-xs text-sx-ink-soft bg-sx-amber-tint border border-sx-amber-border rounded-xl p-3">
              {isSwapTopUp
                ? "Swap top-ups are paused. Do not send another payment or share new credentials. Contact the Escrow Desk with any existing receipt for statement reconciliation."
                : "This existing order cannot start another STK or Till transfer. If you already paid, submit the original receipt code for statement reconciliation; do not pay again."}
            </p>

            {submittedReceipt && (
              <div className="p-3 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-ink-soft space-y-1">
                <div className="flex items-center justify-between font-bold text-sx-amber-text">
                  <span>Receipt Claim Logged</span>
                  <span className="font-mono">{submittedReceipt}</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  Awaiting statement-backed confirmation. You can check status below; if this code is incorrect, contact the Escrow Desk rather than replacing it automatically.
                </p>
              </div>
            )}

            <form onSubmit={handleVerifyReceipt} className="space-y-2.5">
              <label className="block text-xs font-bold text-sx-ink">
                Submit Safaricom M-Pesa Confirmation Code
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={10}
                  placeholder="e.g. UJD9J9UHFD"
                  value={receiptCode}
                  onChange={(e) => setReceiptCode(e.target.value.toUpperCase())}
                  className="flex-1 px-3 py-2.5 rounded-xl bg-sx-subtle border border-sx-border text-xs text-sx-ink uppercase font-mono tracking-wider placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
                />
                <Button
                  type="submit"
                  variant="gold"
                  size="sm"
                  className="shrink-0 font-bold"
                  isLoading={isVerifyingReceipt}
                  disabled={!receiptCode.trim()}
                >
                  Submit Claim
                </Button>
              </div>
              {receiptError && (
                <p className="text-[11px] text-sx-red-text font-medium">
                  {receiptError}
                </p>
              )}
              {manualNote && (
                <p className="text-[11px] text-sx-ink-soft bg-sx-subtle border border-sx-border rounded-lg p-2.5">
                  {manualNote}
                </p>
              )}
            </form>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="w-full text-xs font-semibold"
              isLoading={isCheckingManual}
              onClick={handleManualCheck}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Check Provider Settlement Status</span>
            </Button>
          </div>
        )}

        {/* Awaiting PIN Handset State */}
        {status === "awaiting_pin" && (
          <div className="text-center py-2 space-y-4">
            <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
              <span className="absolute inset-0 rounded-full border-4 border-sx-green-border animate-ping" />
              <div className="w-16 h-16 rounded-full bg-sx-green-tint border border-sx-green flex items-center justify-center text-sx-green-text">
                <Loader2 className="w-8 h-8 animate-spin" />
              </div>
            </div>

            <div>
              <h4 className="text-base font-semibold text-sx-ink">
                Check Your Handset
              </h4>
              <p className="text-xs text-sx-muted mt-1 max-w-xs mx-auto">
                An M-Pesa PIN prompt for{" "}
                <strong className="text-sx-ink-soft">
                  {formatCurrency(amount, currency)}
                </strong>{" "}
                has been sent to {phoneNumber}. Enter your PIN to lock funds in escrow.
              </p>
            </div>

            {timerSeconds > 0 ? (
              <div className="text-xs text-sx-muted">
                Waiting for network confirmation... (
                <span className="text-sx-amber-text font-mono font-semibold">
                  {timerSeconds}s
                </span>
                )
              </div>
            ) : (
              <div className="text-xs text-sx-amber-text bg-sx-amber-tint border border-sx-amber-border rounded-xl p-2.5 flex items-center justify-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sx-amber-text" />
                <span>
                  Checking provider status... Tap Check Status or log an existing receipt below.
                </span>
              </div>
            )}

            {manualNote && (
              <div className="p-2.5 rounded-xl bg-sx-subtle border border-sx-border text-[11px] text-sx-ink-soft flex items-center gap-2 text-left">
                <ShieldCheck className="w-3.5 h-3.5 text-sx-green-text shrink-0" />
                <span>{manualNote}</span>
              </div>
            )}

            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="w-full text-xs font-semibold"
              isLoading={isCheckingManual}
              onClick={handleManualCheck}
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span>I Entered PIN · Check Status</span>
            </Button>

            {/* Instant M-Pesa SMS Receipt Claim Box */}
            <div className="pt-3 border-t border-sx-border text-left">
              <div className="p-3.5 rounded-xl bg-sx-green-tint border border-sx-green-border space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-sx-ink flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-sx-amber-text" />
                    <span>Submit an M-Pesa Receipt Claim</span>
                  </span>
                  <span className="text-[10px] text-sx-green-text font-semibold bg-sx-canvas px-2 py-0.5 rounded border border-sx-green-border">
                    Claim only
                  </span>
                </div>
                <p className="text-[11px] text-sx-ink-soft">
                  Enter your confirmation code (e.g.{" "}
                  <strong className="text-sx-ink">UJD9J9UHFD</strong>) if you entered your PIN or already transferred and the payment has not been verified.
                </p>
                <form
                  onSubmit={handleVerifyReceipt}
                  className="flex items-center gap-2 pt-1"
                >
                  <input
                    type="text"
                    maxLength={10}
                    placeholder="e.g. UJD9J9UHFD"
                    value={receiptCode}
                    onChange={(e) =>
                      setReceiptCode(e.target.value.toUpperCase())
                    }
                    className="w-full px-3 py-2 rounded-lg bg-sx-canvas border border-sx-border text-xs text-sx-ink uppercase font-mono tracking-wider placeholder:text-sx-muted focus:outline-none focus:border-sx-green transition-colors"
                  />
                  <Button
                    type="submit"
                    variant="gold"
                    size="sm"
                    className="text-xs shrink-0 font-bold px-3 py-2"
                    isLoading={isVerifyingReceipt}
                    disabled={!receiptCode.trim()}
                  >
                    Submit Claim
                  </Button>
                </form>
                {receiptError && (
                  <p className="text-[11px] text-sx-red-text font-medium pt-0.5">
                    {receiptError}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Completed State */}
        {status === "completed" && (
          <div className="text-center py-6 space-y-3 animate-in zoom-in-95">
            <div className="w-16 h-16 rounded-full bg-sx-green-tint border border-sx-green text-sx-green-text mx-auto flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h4 className="text-base font-bold text-sx-ink">
              Payment Verified!
            </h4>
            <p className="text-xs text-sx-ink-soft max-w-xs mx-auto">
              Funds are securely locked in eFootballMarket Escrow. Transitioning to account handover...
            </p>
          </div>
        )}

        {/* Failed State */}
        {status === "failed" && (
          <div className="text-center py-4 space-y-4">
            <div className="w-14 h-14 rounded-full bg-sx-red-tint border border-sx-red-border text-sx-red-text mx-auto flex items-center justify-center">
              <AlertCircle className="w-7 h-7" />
            </div>
            <div>
              <h4 className="text-base font-bold text-sx-ink">
              Original STK Attempt Not Confirmed
            </h4>
            <p className="text-xs text-sx-red-text mt-1">{errorMessage} This does not prove that no Till transfer occurred. Do not pay again.</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">

              <Link href="/contact" className="text-xs font-bold text-sx-green-text underline">
                Contact Escrow Desk
              </Link>
              <Button
                variant="gold"
                size="sm"
                onClick={() => {
                  setStatus("idle");
                  setMode("manual");
                }}
              >
                Submit an Existing Receipt
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

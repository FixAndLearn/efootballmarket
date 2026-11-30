"use client";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { createClient } from "@/lib/supabase/client";
import { formatCurrency } from "@/lib/utils";
import { normalizePhoneNumber } from "@/lib/utils/phone";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Phone,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

const TILL_NUMBER = "1572931";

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
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const completedRef = useRef(false);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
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
  }, [isOpen, initialMode, defaultPhone, initialSubmittedReceipt]);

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

  // 1. Supabase Realtime Listener for instant payment detection
  useEffect(() => {
    if (!isOpen || status !== "awaiting_pin") return;

    try {
      const supabase = createClient();
      const channel = supabase
        .channel(`modal-order-${orderId}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "orders",
            filter: `id=eq.${orderId}`,
          },
          (payload: any) => {
            if (payload.new && payload.new.status !== "payment_pending") {
              handleCompleteSuccess();
            }
          }
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "payments",
            filter: `order_id=eq.${orderId}`,
          },
          (payload: any) => {
            if (payload.new && payload.new.status === "completed") {
              handleCompleteSuccess();
            }
          }
        )
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    } catch (e) {
      console.warn("Supabase Realtime subscription error:", e);
    }
  }, [isOpen, status, orderId, handleCompleteSuccess]);

  // 2. High-frequency Poller (every 1.5s) while awaiting PIN
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (status === "awaiting_pin") {
      interval = setInterval(async () => {
        if (completedRef.current) {
          clearInterval(interval);
          return;
        }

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
          if (res.ok) {
            const data = await res.json();
            if (data.status === "completed") {
              clearInterval(interval);
              handleCompleteSuccess();
            } else if (data.status === "failed") {
              setStatus("failed");
              setErrorMessage(
                data.resultDesc || "Payment was rejected or cancelled."
              );
              clearInterval(interval);
            }
          }
        } catch (err) {
          console.error("Polling error:", err);
        }
      }, 1500);
    }
    return () => clearInterval(interval);
  }, [status, checkoutRequestId, orderId, handleCompleteSuccess]);

  // 3. Countdown timer
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (status === "awaiting_pin" && timerSeconds > 0) {
      timer = setTimeout(() => setTimerSeconds((prev) => prev - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [status, timerSeconds]);

  if (!isOpen) return null;

  const copyValue = (key: string, value: string) => {
    navigator.clipboard?.writeText(value)?.catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleInitiateSTK = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage("");
    setManualNote("");
    setReceiptError("");
    completedRef.current = false;

    const normPhone = normalizePhoneNumber(phoneNumber.trim());
    if (!normPhone.isValid) {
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
        if (res.status === 503 || data?.code === "PROVIDER_NOT_CONFIGURED") {
          throw new Error(
            "Instant STK push is temporarily unavailable. Switch to the Manual Till 1572931 tab above to pay directly and log your M-Pesa receipt."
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

    const checkStatus = async () => {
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
        if (res.ok) {
          const data = await res.json();
          if (data.status === "completed") {
            handleCompleteSuccess();
            return true;
          } else if (data.status === "failed") {
            setStatus("failed");
            setErrorMessage(
              data.resultDesc || "Payment was cancelled or rejected."
            );
            return true;
          }
        }
      } catch (e) {
        console.error("Manual check error:", e);
      }
      return false;
    };

    const immediateDone = await checkStatus();
    if (immediateDone) {
      setIsCheckingManual(false);
      return;
    }

    setTimeout(async () => {
      const secondDone = await checkStatus();
      if (!secondDone) {
        setManualNote(
          "No provider-confirmed settlement is available yet. If you paid via Till 1572931, submit your M-Pesa SMS receipt code so our team can reconcile it promptly."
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

    if (!/^[A-Z0-9]{8,12}$/.test(cleanCode)) {
      setReceiptError(
        "Enter a valid 8–12 character Safaricom M-Pesa receipt code (e.g. UJD9J9UHFD)."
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
            "Receipt claim recorded. Escrow unlocks automatically once provider confirmation or Till 1572931 reconciliation finishes."
        );
      } else {
        setReceiptError("Verification pending. Please wait a moment.");
      }
    } catch (err: any) {
      setReceiptError(
        err.message || "Could not verify code. Please double check."
      );
    } finally {
      setIsVerifyingReceipt(false);
    }
  };

  const wholeAmount = Math.round(Number(amount || 0));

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
              Fund Escrow via M-Pesa
            </h3>
            <p className="text-xs text-sx-muted">
              Order #{orderNumber} · Till {TILL_NUMBER}
            </p>
          </div>
        </div>

        {/* Amount Summary Strip */}
        <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border flex items-center justify-between text-sm">
          <span className="text-sx-muted text-xs font-semibold uppercase tracking-wide">
            Escrow Deposit Total
          </span>
          <span className="font-black text-sx-green-text text-base font-mono">
            {formatCurrency(amount, currency)}
          </span>
        </div>

        {/* Mode Switcher when idle */}
        {status === "idle" && (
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
              Manual Till {TILL_NUMBER}
            </button>
          </div>
        )}

        {/* Idle State: Instant STK Tab */}
        {status === "idle" && mode === "stk" && (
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
              <span>Already paid or prefer Till number?</span>
              <button
                type="button"
                onClick={() => setMode("manual")}
                className="font-bold text-sx-green-text hover:underline cursor-pointer"
              >
                Use Till {TILL_NUMBER} &rarr;
              </button>
            </div>
          </form>
        )}

        {/* Idle State: Manual Till 1572931 Tab */}
        {status === "idle" && mode === "manual" && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-sx-subtle border border-sx-border space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sx-ink">
                  Lipa Na M-Pesa &rarr; Buy Goods and Services
                </span>
                <span className="px-2 py-0.5 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text font-bold text-[10px]">
                  Verified Till
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-lg bg-sx-canvas border border-sx-border flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-sx-muted block">
                      Till Number
                    </span>
                    <span className="font-mono font-black text-sm text-sx-ink">
                      {TILL_NUMBER}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyValue("till", TILL_NUMBER)}
                    className="px-2 py-1 rounded bg-sx-stone hover:bg-sx-elevated border border-sx-border text-[10px] font-bold text-sx-ink inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === "till" ? (
                      <Check className="w-3 h-3 text-sx-green-text" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedKey === "till" ? "Copied" : "Copy"}</span>
                  </button>
                </div>

                <div className="p-2.5 rounded-lg bg-sx-canvas border border-sx-border flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-sx-muted block">
                      Exact Amount
                    </span>
                    <span className="font-mono font-black text-sm text-sx-green-text">
                      {wholeAmount}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyValue("amt", String(wholeAmount))}
                    className="px-2 py-1 rounded bg-sx-stone hover:bg-sx-elevated border border-sx-border text-[10px] font-bold text-sx-ink inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === "amt" ? (
                      <Check className="w-3 h-3 text-sx-green-text" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedKey === "amt" ? "Copied" : "Copy"}</span>
                  </button>
                </div>
              </div>
            </div>

            {submittedReceipt && (
              <div className="p-3 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-ink-soft space-y-1">
                <div className="flex items-center justify-between font-bold text-sx-amber-text">
                  <span>Receipt Claim Logged</span>
                  <span className="font-mono">{submittedReceipt}</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  Awaiting Till 1572931 statement confirmation. You can refresh status below or update the code if needed.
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
                  maxLength={12}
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
                  Checking Safaricom Till {TILL_NUMBER}... Tap Check Status or log your receipt below.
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
                  <strong className="text-sx-ink">UJD9J9UHFD</strong>) if STK timed out after you already paid Till {TILL_NUMBER}.
                </p>
                <form
                  onSubmit={handleVerifyReceipt}
                  className="flex items-center gap-2 pt-1"
                >
                  <input
                    type="text"
                    maxLength={12}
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
                Payment Unsuccessful
              </h4>
              <p className="text-xs text-sx-red-text mt-1">{errorMessage}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setStatus("idle");
                  setMode("stk");
                }}
              >
                Retry STK Push
              </Button>
              <Button
                variant="gold"
                size="sm"
                onClick={() => {
                  setStatus("idle");
                  setMode("manual");
                }}
              >
                Use Till {TILL_NUMBER}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { formatCurrency } from "@/lib/utils";
import { normalizePhoneNumber } from "@/lib/utils/phone";
import { Tournament } from "@/types/database";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Home,
  Lock,
  LogIn,
  MessageCircle,
  RotateCw,
  Smartphone,
  Swords,
  Trophy,
  UserPlus,
  Wallet,
  Zap,
} from "lucide-react";

const MAX_STK_POLLS = 45; // 45 * 1.8s ≈ 81 seconds before pausing polling

function formatSafaricomDisplay(rawPhone: string): string | null {
  const normalized = normalizePhoneNumber(rawPhone);
  if (!normalized.isValid || !/^254[17]\d{8}$/.test(normalized.digits)) return null;
  return normalized.display;
}

function RegisterTournamentPageInner() {
  const searchParams = useSearchParams();
  const tourneyId = searchParams.get("id");
  const { user, profile, loading: authLoading } = useAuth();

  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [selectedTourney, setSelectedTourney] = useState<Tournament | null>(null);
  const [loading, setLoading] = useState(true);

  // Form State
  const [gamerTag, setGamerTag] = useState("");
  const [friendId, setFriendId] = useState("");
  const [phone, setPhone] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"mpesa_stk" | "wallet">("mpesa_stk");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // STK Push Waiting & Recovery State
  const [isStkWaiting, setIsStkWaiting] = useState(false);
  const [stkCheckoutId, setStkCheckoutId] = useState<string | null>(null);
  const [pendingResumeId, setPendingResumeId] = useState<string | null>(null);
  const [hasUnconfirmedEntry, setHasUnconfirmedEntry] = useState(false);
  const [stkMessage, setStkMessage] = useState("Waiting for M-Pesa PIN confirmation...");
  const [stkTimedOut, setStkTimedOut] = useState(false);
  const [checkingNow, setCheckingNow] = useState(false);

  // Final Success State
  const [regSuccess, setRegSuccess] = useState(false);
  const [regResult, setRegResult] = useState<{
    remaining_balance?: number;
    paid_via_wallet?: boolean;
    paid_via_mpesa?: boolean;
    receipt_number?: string;
  } | null>(null);

  const resetFormStatus = () => {
    setError("");
    setRegSuccess(false);
    setRegResult(null);
    setIsStkWaiting(false);
    setStkCheckoutId(null);
    setPendingResumeId(null);
    setHasUnconfirmedEntry(false);
    setStkTimedOut(false);
  };

  // Prefill profile fields once
  useEffect(() => {
    if (profile) {
      if (!gamerTag && profile.username) {
        setGamerTag(profile.username);
      }
      if (!phone && profile.phone_number) {
        setPhone(profile.phone_number);
      }
    }
  }, [profile, gamerTag, phone]);

  // Fetch active tournaments
  useEffect(() => {
    let active = true;
    async function loadTournaments() {
      try {
        const res = await fetch("/api/tournaments");
        const data = await res.json();
        if (!active) return;
        if (data.tournaments && data.tournaments.length > 0) {
          setTournaments(data.tournaments);
          const found = tourneyId
            ? data.tournaments.find((t: Tournament) => t.id === tourneyId)
            : null;
          setSelectedTourney(found || data.tournaments[0]);
        } else {
          setTournaments([]);
          setSelectedTourney(null);
        }
      } catch (err) {
        console.warn("Failed to load tournaments:", err);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadTournaments();
    return () => {
      active = false;
    };
  }, [tourneyId]);

  // Verify whether current user is already registered or has a recoverable payment
  // Note: intentionally excludes `phone` from deps so typing does not spam API requests.
  useEffect(() => {
    if (!selectedTourney || !user) return;
    let active = true;

    const existing = (selectedTourney.participants || []).find(
      (p) => p.user_id === user.id
    );
    const isFreeEntry = Number(selectedTourney.entry_fee_kes || 0) <= 0;
    const existingEntryIsConfirmed = Boolean(
      existing &&
        (existing.payment_status === "paid" ||
          (isFreeEntry && existing.payment_status === "exempt"))
    );

    if (existingEntryIsConfirmed && existing) {
      setError("");
      setPendingResumeId(null);
      setHasUnconfirmedEntry(false);
      setRegResult({
        paid_via_mpesa: Boolean(existing.payment_method?.startsWith("mpesa")),
        paid_via_wallet: existing.payment_method === "wallet",
      });
      setRegSuccess(true);
      return;
    }

    setRegSuccess(false);
    setRegResult(null);
    setPendingResumeId(null);
    setHasUnconfirmedEntry(Boolean(existing));

    if (existing) {
      setError(
        "Your account already has a pending entry record for this cup that is awaiting verification."
      );
    }

    const targetTourneyId = selectedTourney.id;
    const targetUserId = user.id;

    async function recoverRecentPayment() {
      try {
        const res = await fetch(
          `/api/tournaments/payment-status?tournamentId=${encodeURIComponent(
            targetTourneyId
          )}&userId=${encodeURIComponent(targetUserId)}`
        );
        if (!res.ok || !active) return;
        const data = await res.json();
        if (!active) return;

        if (data.status === "completed") {
          setError("");
          setPendingResumeId(null);
          setRegResult({
            paid_via_mpesa: true,
            receipt_number:
              typeof data.receiptNumber === "string"
                ? data.receiptNumber
                : undefined,
          });
          setRegSuccess(true);
        } else if (data.status === "pending" && data.checkoutRequestId) {
          setPendingResumeId(String(data.checkoutRequestId));
        }
      } catch {
        // Silent fallback: user can submit normally or trigger status check.
      }
    }

    recoverRecentPayment();
    return () => {
      active = false;
    };
  }, [selectedTourney, user]);

  // Default payment method selection
  useEffect(() => {
    if (selectedTourney) {
      const balance = profile?.available_balance || 0;
      const fee = selectedTourney.entry_fee_kes || 0;
      if (fee > 0 && balance >= fee) {
        setPaymentMethod("wallet");
      } else {
        setPaymentMethod("mpesa_stk");
      }
    }
  }, [selectedTourney, profile]);

  // Bounded STK Push verification polling (max ~81s)
  useEffect(() => {
    if (!isStkWaiting || !stkCheckoutId) return;

    let isMounted = true;
    let pollCount = 0;

    const pollInterval = setInterval(async () => {
      if (!isMounted) return;
      pollCount += 1;
      const isFinalAutoCheck = pollCount >= MAX_STK_POLLS;

      try {
        const url = `/api/tournaments/payment-status?checkoutRequestId=${encodeURIComponent(
          stkCheckoutId
        )}${isFinalAutoCheck ? "&forceCheck=true" : ""}`;
        const res = await fetch(url);
        if (!res.ok || !isMounted) return;

        const data = await res.json();
        if (!isMounted) return;

        if (data.status === "completed") {
          clearInterval(pollInterval);
          setIsStkWaiting(false);
          setStkTimedOut(false);
          setRegResult({
            paid_via_mpesa: true,
            receipt_number:
              typeof data.receiptNumber === "string"
                ? data.receiptNumber
                : undefined,
          });
          setRegSuccess(true);
        } else if (data.status === "failed") {
          clearInterval(pollInterval);
          setIsStkWaiting(false);
          setStkTimedOut(false);
          setError(data.resultDesc || "M-Pesa payment was cancelled or expired.");
        } else if (isFinalAutoCheck) {
          clearInterval(pollInterval);
          setStkTimedOut(true);
          setStkMessage(
            "Automatic check paused after 80s. Tap 'I Entered PIN · Confirm Payment' if you completed the M-Pesa prompt."
          );
        } else {
          setStkMessage("STK prompt delivered. Waiting for PIN confirmation...");
        }
      } catch (err) {
        console.warn("Poll status check error:", err);
      }
    }, 1800);

    return () => {
      isMounted = false;
      clearInterval(pollInterval);
    };
  }, [isStkWaiting, stkCheckoutId]);

  const handleCheckPaymentNow = async () => {
    if (!stkCheckoutId) return;
    setCheckingNow(true);
    setStkTimedOut(false);

    try {
      const res = await fetch(
        `/api/tournaments/payment-status?checkoutRequestId=${encodeURIComponent(
          stkCheckoutId
        )}&forceCheck=true`
      );
      const data = await res.json();

      if (data.status === "completed") {
        setIsStkWaiting(false);
        setRegResult({
          paid_via_mpesa: true,
          receipt_number:
            typeof data.receiptNumber === "string" ? data.receiptNumber : undefined,
        });
        setRegSuccess(true);
      } else if (data.status === "pending") {
        setStkMessage(
          "Payment is still pending confirmation from Safaricom. Give it a few seconds and check again."
        );
      } else if (data.status === "failed") {
        setIsStkWaiting(false);
        setError(data.resultDesc || "Transaction was not completed. Please try again.");
      }
    } catch (err) {
      console.warn("Manual check error:", err);
    } finally {
      setCheckingNow(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTourney) return;
    setError("");

    if (!user) {
      setError("Please sign in or register to enter this tournament.");
      return;
    }

    if (!gamerTag.trim()) {
      setError("Please enter your in-game Gamer Tag.");
      return;
    }

    if (!friendId.trim()) {
      setError("Please enter your eFootball Friend ID.");
      return;
    }

    if (!phone.trim()) {
      setError("Please enter a Safaricom phone number for payment confirmation.");
      return;
    }

    const intlPhone = normalizePhoneNumber(phone).international;
    const isPaid = (selectedTourney.entry_fee_kes || 0) > 0;

    // 1. FREE TOURNAMENT FLOW
    if (!isPaid) {
      setSubmitting(true);
      try {
        const res = await fetch("/api/tournaments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "register",
            tournament_id: selectedTourney.id,
            gamer_tag: gamerTag.trim(),
            friend_id: friendId.trim(),
            phone_number: intlPhone,
            payment_method: "free",
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to register for tournament.");
        }

        setRegResult({ paid_via_wallet: false });
        setRegSuccess(true);
      } catch (err: any) {
        setError(err.message || "Failed to complete free registration.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // 2. PAID TOURNAMENT VIA ACCOUNT WALLET BALANCE
    if (paymentMethod === "wallet") {
      setSubmitting(true);
      try {
        const res = await fetch("/api/tournaments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "register",
            tournament_id: selectedTourney.id,
            gamer_tag: gamerTag.trim(),
            friend_id: friendId.trim(),
            phone_number: intlPhone,
            payment_method: "wallet",
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to process wallet payment.");
        }

        setRegResult({
          paid_via_wallet: true,
          remaining_balance: data.remainingBalance,
        });
        setRegSuccess(true);
      } catch (err: any) {
        setError(err.message || "Failed to complete wallet payment.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // 3. PAID TOURNAMENT VIA M-PESA STK PUSH
    setSubmitting(true);
    try {
      const res = await fetch("/api/tournaments/stkpush", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournament_id: selectedTourney.id,
          gamer_tag: gamerTag.trim(),
          friend_id: friendId.trim(),
          phone_number: phone.trim(),
        }),
      });

      const data = await res.json();
      if (res.status === 409 && data.alreadySettled) {
        setRegResult({
          paid_via_mpesa: true,
          receipt_number:
            typeof data.receiptNumber === "string" ? data.receiptNumber : undefined,
        });
        setRegSuccess(true);
        return;
      }

      if (res.status === 409 && data.checkoutRequestId) {
        setStkCheckoutId(String(data.checkoutRequestId));
        setStkTimedOut(false);
        setStkMessage("Resumed active M-Pesa prompt. Enter your PIN or confirm below.");
        setIsStkWaiting(true);
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || "Failed to initiate M-Pesa STK Push.");
      }

      setStkCheckoutId(data.checkoutRequestId);
      setStkTimedOut(false);
      setStkMessage("M-Pesa prompt sent! Check your phone now.");
      setIsStkWaiting(true);
    } catch (err: any) {
      setError(err.message || "Failed to send M-Pesa prompt. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const phonePreview = formatSafaricomDisplay(phone);
  const filledSlots = selectedTourney
    ? Math.max(
        selectedTourney.registered_count || 0,
        selectedTourney.participants?.length || 0
      )
    : 0;
  const isSelectedFull = selectedTourney
    ? filledSlots >= selectedTourney.max_players
    : false;
  const isRegistrationUnavailable = Boolean(
    selectedTourney &&
      !regSuccess &&
      (selectedTourney.status !== "registration_open" || isSelectedFull)
  );

  return (
    <div className="min-h-screen bg-sx-canvas text-sx-ink pb-36">
      {/* Top Header Navigation */}
      <div className="sticky top-14 sm:top-16 md:top-[105px] z-30 border-b border-pitch-border bg-sx-canvas/95 backdrop-blur-xl shadow-sm">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-4">
          <Link
            href="/tournaments"
            className="inline-flex items-center gap-2 text-xs font-bold text-sx-ink-soft hover:text-sx-ink transition-colors px-3 py-1.5 rounded-xl border border-pitch-border bg-pitch-card hover:bg-sx-stone"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-sx-amber-text" />
            <span>Tournaments Arena</span>
          </Link>

          <Link
            href="/browse"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sx-muted hover:text-sx-green-text transition-colors px-3 py-1.5 rounded-xl border border-pitch-border bg-pitch-card hover:border-sx-green-border"
          >
            <Home className="w-3.5 h-3.5" />
            <span>Marketplace</span>
          </Link>
        </div>
      </div>

      <div className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 space-y-6">
        {/* Banner */}
        <div className="rounded-3xl bg-sx-stone border border-sx-amber-border p-6 sm:p-8 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-64 h-64 bg-sx-amber-tint rounded-full blur-3xl pointer-events-none" />
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs uppercase font-extrabold tracking-wider text-sx-amber-text">
                  Player Registration
                </span>
                <span className="text-[10px] bg-sx-green-tint text-sx-green-text font-bold px-2 py-0.5 rounded-full border border-sx-green-border">
                  12-Minute Standard
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-sx-ink font-display">
                Lock In Your Match Slot
              </h1>
              <p className="text-xs text-sx-ink-soft max-w-xl">
                Paid entries must be confirmed before a slot is registered. Brackets are formed by the moderator once every slot is filled.
              </p>
            </div>
            <div className="shrink-0">
              <Link
                href="/tournaments/host"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-pitch-card border border-pitch-border hover:border-sx-amber-border text-sx-amber-text text-xs font-bold transition shadow-md"
              >
                <Swords className="w-4 h-4 text-sx-amber-text" />
                <span>Host Your Own</span>
              </Link>
            </div>
          </div>
        </div>

        {/* Loading / Empty State when no tournaments loaded */}
        {loading ? (
          <div className="p-10 rounded-3xl bg-pitch-surface border border-pitch-border flex flex-col items-center justify-center text-sx-muted gap-3 shadow-xl">
            <RotateCw className="w-7 h-7 animate-spin text-sx-amber-text" />
            <span className="text-xs font-medium">Loading open tournaments...</span>
          </div>
        ) : !selectedTourney ? (
          <div className="p-8 rounded-3xl bg-pitch-surface border border-pitch-border text-center space-y-4 shadow-xl">
            <Trophy className="w-10 h-10 text-sx-amber-text mx-auto" />
            <div className="space-y-1 max-w-md mx-auto">
              <h2 className="text-lg font-bold text-sx-ink font-display">
                No Active Tournaments Available Right Now
              </h2>
              <p className="text-xs text-sx-muted leading-relaxed">
                Every current bracket has finished or no cups are open yet. Check the arena for upcoming alerts or host your own 1v1 or knockout cup.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <Link
                href="/tournaments/host?type=1v1"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sx-green hover:bg-sx-green-hover text-white text-xs font-bold"
              >
                <Swords className="w-4 h-4" />
                <span>Create 1v1 Match</span>
              </Link>
              <Link
                href="/tournaments"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-pitch-card border border-pitch-border text-sx-ink text-xs font-semibold"
              >
                <span>Back to Arena</span>
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Guest Warning */}
            {!authLoading && !user && (
              <div className="p-5 rounded-3xl bg-sx-amber-tint border border-sx-amber-border shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-sx-ink uppercase tracking-wider">
                      Registration Requires Community Membership
                    </h4>
                    <p className="text-xs text-sx-ink-soft mt-0.5">
                      Sign in or create an account to verify match bracket standings.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                  <Link
                    href={`/register?redirect=${encodeURIComponent(
                      `/tournaments/register?id=${selectedTourney.id}`
                    )}`}
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs shadow-md"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Register</span>
                  </Link>
                  <Link
                    href={`/login?redirect=${encodeURIComponent(
                      `/tournaments/register?id=${selectedTourney.id}`
                    )}`}
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-pitch-card hover:bg-sx-stone text-sx-ink-soft border border-pitch-border text-xs font-bold"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>Sign In</span>
                  </Link>
                </div>
              </div>
            )}

            {/* VIEW 1: ACTIVE STK PUSH WAITING & VERIFICATION STATE */}
            {isStkWaiting ? (
              <div className="p-6 sm:p-8 rounded-3xl bg-pitch-surface border border-sx-amber-border shadow-2xl space-y-6 text-center animate-in fade-in">
                <div className="relative mx-auto w-16 h-16 flex items-center justify-center">
                  {!stkTimedOut && (
                    <div className="absolute inset-0 rounded-full bg-amber-500/25 animate-ping" />
                  )}
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-500 to-amber-600 border border-amber-400 text-black flex items-center justify-center shadow-lg shadow-amber-500/30 z-10">
                    <Smartphone className="w-7 h-7" />
                  </div>
                </div>

                <div className="space-y-1.5 max-w-lg mx-auto">
                  <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text text-[11px] font-bold">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        stkTimedOut ? "bg-amber-500" : "bg-amber-400 animate-pulse"
                      }`}
                    />
                    <span>
                      {stkTimedOut
                        ? "Manual Confirmation Ready"
                        : "STK Push Active on Your Phone"}
                    </span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-black text-sx-ink font-display">
                    Enter Your M-Pesa PIN
                  </h2>
                  <p className="text-xs text-sx-ink-soft leading-relaxed">
                    A prompt for{" "}
                    <strong className="text-sx-amber-text font-mono">
                      KES {selectedTourney.entry_fee_kes.toLocaleString()}
                    </strong>{" "}
                    has been dispatched to{" "}
                    <strong>{phonePreview || phone}</strong> for Safaricom Till{" "}
                    <strong className="text-sx-amber-text font-mono">1572931</strong>{" "}
                    (eFootballMarket).
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-pitch-card border border-pitch-border space-y-3 max-w-md mx-auto">
                  <div className="flex items-center justify-center gap-2 text-xs">
                    {!stkTimedOut && (
                      <RotateCw className="w-3.5 h-3.5 animate-spin text-sx-amber-text shrink-0" />
                    )}
                    <span className="text-[11px] text-sx-ink-soft">{stkMessage}</span>
                  </div>

                  <Button
                    type="button"
                    variant="gold"
                    size="md"
                    className="w-full font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-amber-500/15"
                    isLoading={checkingNow}
                    onClick={handleCheckPaymentNow}
                  >
                    <Zap className="w-4 h-4 shrink-0" />
                    <span>I Entered PIN · Confirm Payment</span>
                  </Button>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsStkWaiting(false);
                      setStkTimedOut(false);
                      setError("");
                    }}
                    className="text-xs text-sx-muted hover:text-sx-ink-soft transition-colors cursor-pointer"
                  >
                    Modify registration details
                  </button>
                </div>
              </div>
            ) : regSuccess ? (
              /* VIEW 2: CONFIRMED REGISTRATION SUCCESS VIEW */
              <div className="p-8 sm:p-10 rounded-3xl bg-pitch-surface border border-sx-green-border shadow-2xl space-y-6 text-center animate-in fade-in">
                <div className="w-16 h-16 rounded-full bg-sx-green-tint text-sx-green-text border border-sx-green-border flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/20">
                  <CheckCircle2 className="w-10 h-10 text-sx-green-text" />
                </div>

                <div className="space-y-2 max-w-lg mx-auto">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text text-[11px] font-bold uppercase tracking-wider">
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {selectedTourney.entry_fee_kes > 0
                        ? "Payment Confirmed & Entry Recorded"
                        : "Free Entry Recorded"}
                    </span>
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-black text-sx-ink font-display">
                    Registration Confirmed
                  </h2>
                  <p className="text-xs text-sx-ink-soft">
                    Your entry is recorded for{" "}
                    <strong>{selectedTourney.title}</strong>. Brackets are formed by
                    the tournament moderator after all required entries are confirmed.
                  </p>
                </div>

                {/* Receipt Summary Card */}
                <div className="p-5 rounded-2xl bg-pitch-card border border-sx-green-border text-xs text-sx-ink-soft space-y-2 max-w-md mx-auto text-left shadow-inner">
                  <div className="flex items-center justify-between border-b border-pitch-border/80 pb-2">
                    <span className="text-sx-muted">Gamer Tag:</span>
                    <strong className="text-sx-ink font-mono">
                      {gamerTag || profile?.username || "Registered Player"}
                    </strong>
                  </div>
                  {friendId && (
                    <div className="flex items-center justify-between border-b border-pitch-border/80 pb-2">
                      <span className="text-sx-muted">eFootball Friend ID:</span>
                      <strong className="text-sx-ink font-mono">{friendId}</strong>
                    </div>
                  )}
                  <div className="flex items-center justify-between border-b border-pitch-border/80 pb-2">
                    <span className="text-sx-muted">Entry Fee:</span>
                    <strong className="text-sx-green-text font-mono">
                      {selectedTourney.entry_fee_kes === 0
                        ? "FREE"
                        : `KES ${selectedTourney.entry_fee_kes.toLocaleString()}`}
                    </strong>
                  </div>

                  {regResult?.receipt_number && (
                    <div className="flex items-center justify-between border-b border-pitch-border/80 pb-2">
                      <span className="text-sx-muted">M-Pesa Receipt:</span>
                      <strong className="text-sx-green-text font-mono font-bold">
                        {regResult.receipt_number}
                      </strong>
                    </div>
                  )}

                  {(regResult?.paid_via_wallet || regResult?.paid_via_mpesa) && (
                    <div className="flex items-center justify-between border-b border-pitch-border/80 pb-2">
                      <span className="text-sx-muted">Paid Via:</span>
                      <strong className="text-sx-green-text font-semibold">
                        {regResult.paid_via_wallet
                          ? "Account Wallet Balance"
                          : "M-Pesa STK Push"}
                      </strong>
                    </div>
                  )}

                  {regResult?.remaining_balance !== undefined && (
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-sx-muted">Remaining Balance:</span>
                      <strong className="text-sx-ink-soft font-mono">
                        KES {regResult.remaining_balance.toLocaleString()}
                      </strong>
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2 max-w-md mx-auto">
                  <a
                    href={`https://wa.me/254105472373?text=${encodeURIComponent(
                      `Hello eFootballMarket Tournament Desk, ${
                        selectedTourney.entry_fee_kes > 0
                          ? "my entry payment was confirmed"
                          : "I registered for free"
                      } for "${selectedTourney.title}"!\nGamer Tag: ${
                        gamerTag || profile?.username || ""
                      }\nFriend ID: ${friendId}\nPayment: ${
                        regResult?.receipt_number
                          ? `M-Pesa Receipt: ${regResult.receipt_number}`
                          : regResult?.paid_via_wallet
                          ? `Paid via Account Balance (KES ${selectedTourney.entry_fee_kes})`
                          : regResult?.paid_via_mpesa
                          ? `Paid via M-Pesa STK Push (KES ${selectedTourney.entry_fee_kes})`
                          : "Free Entry"
                      }\nPlease confirm my match room link.`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-sx-green hover:bg-sx-green-hover text-white font-bold text-xs shadow-lg transition cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4 fill-white" />
                    <span>Join Tournament WhatsApp Room</span>
                  </a>

                  <Link
                    href={`/tournaments?join=${selectedTourney.id}`}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-pitch-card hover:bg-sx-stone border border-pitch-border text-sx-ink-soft font-bold text-xs transition cursor-pointer"
                  >
                    <span>View Live Bracket</span>
                  </Link>
                </div>
              </div>
            ) : (
              /* VIEW 3: REGISTRATION FORM SCREEN */
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {/* Left: Tournament Details Overview Card */}
                <div className="md:col-span-1 space-y-4 min-w-0">
                  <div className="p-5 rounded-3xl bg-pitch-surface border border-pitch-border space-y-4 shadow-xl">
                    <div className="flex items-center gap-2 flex-wrap">
                      {selectedTourney.tournament_type === "1v1" ? (
                        <span className="text-[10px] font-extrabold text-sx-amber-text bg-sx-amber-tint px-2 py-0.5 rounded-full border border-sx-amber-border flex items-center gap-1">
                          <Swords className="w-3 h-3 text-sx-amber-text" />
                          <span>1v1 SHOWMATCH</span>
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-sx-info-text bg-sx-info-tint px-2 py-0.5 rounded-full border border-sx-info-border flex items-center gap-1">
                          <Trophy className="w-3 h-3 text-sx-info-text" />
                          <span>{selectedTourney.max_players}-PLAYER CUP</span>
                        </span>
                      )}
                      <span className="text-[10px] font-mono text-sx-green-text font-bold">
                        {selectedTourney.entry_fee_kes === 0
                          ? "FREE"
                          : `KES ${selectedTourney.entry_fee_kes}`}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-base font-bold text-sx-ink font-display">
                        {selectedTourney.title}
                      </h3>
                      {selectedTourney.subtitle && (
                        <p className="text-xs text-sx-muted mt-1">
                          {selectedTourney.subtitle}
                        </p>
                      )}
                    </div>

                    <div className="p-3.5 rounded-2xl bg-pitch-card border border-pitch-border space-y-2 text-xs">
                      <div className="flex items-center justify-between text-sx-ink-soft">
                        <span>
                          {selectedTourney.status === "registration_open"
                            ? "Projected Prize Pool (if full):"
                            : "Prize Pool:"}
                        </span>
                        <strong className="text-sx-green-text font-mono font-bold">
                          {formatCurrency(selectedTourney.prize_pool_kes, "KES")}
                        </strong>
                      </div>
                      <div className="flex items-center justify-between text-sx-muted text-[11px] border-t border-pitch-border/60 pt-1.5">
                        <span>Format:</span>
                        <strong className="text-sx-ink-soft">12-Min Matches</strong>
                      </div>
                      <div className="flex items-center justify-between text-sx-muted text-[11px]">
                        <span>Slots:</span>
                        <strong className="text-sx-ink-soft">
                          {filledSlots} / {selectedTourney.max_players}
                        </strong>
                      </div>
                    </div>

                    {tournaments.length > 1 && (
                      <div>
                        <label
                          htmlFor="switch-tournament"
                          className="block text-[11px] font-semibold text-sx-muted mb-1"
                        >
                          Switch Tournament:
                        </label>
                        <select
                          id="switch-tournament"
                          className="w-full max-w-full px-3 py-2 rounded-xl bg-pitch-card border border-pitch-border text-sx-ink text-xs focus:outline-none focus:border-amber-500"
                          value={selectedTourney.id}
                          onChange={(e) => {
                            const t = tournaments.find(
                              (item) => item.id === e.target.value
                            );
                            if (t) {
                              resetFormStatus();
                              setSelectedTourney(t);
                            }
                          }}
                        >
                          {tournaments.map((t) => {
                            const tFilled = Math.max(
                              t.registered_count || 0,
                              t.participants?.length || 0
                            );
                            const tUnavailable =
                              t.status !== "registration_open"
                                ? "Closed"
                                : tFilled >= t.max_players
                                ? "Full"
                                : null;
                            return (
                              <option key={t.id} value={t.id}>
                                {t.title} (
                                {t.entry_fee_kes === 0
                                  ? "Free"
                                  : `KES ${t.entry_fee_kes}`}
                                {tUnavailable ? ` — ${tUnavailable}` : ""})
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Registration Form or Closed/Full Guard */}
                <div className="md:col-span-2 min-w-0">
                  {isRegistrationUnavailable ? (
                    <div className="p-6 sm:p-8 rounded-3xl bg-pitch-surface border border-sx-amber-border space-y-4 shadow-2xl">
                      <div className="flex items-start gap-3">
                        <AlertCircle className="w-5 h-5 text-sx-amber-text shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <h3 className="text-lg font-bold text-sx-ink font-display">
                            {isSelectedFull
                              ? "All Slots Are Filled"
                              : "Registration Is Closed"}
                          </h3>
                          <p className="text-xs text-sx-ink-soft leading-relaxed">
                            {selectedTourney.title} is currently{" "}
                            {isSelectedFull
                              ? `at full capacity (${filledSlots}/${selectedTourney.max_players} players)`
                              : `in ${selectedTourney.status.replace("_", " ")} status`}
                            . View its live bracket or host a new 1v1 challenge.
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-3 pt-1">
                        <Link
                          href={`/tournaments?join=${selectedTourney.id}`}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sx-contrast text-sx-contrast-fg text-xs font-bold"
                        >
                          <span>View Live Bracket</span>
                        </Link>
                        <Link
                          href="/tournaments/host?type=1v1"
                          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sx-green hover:bg-sx-green-hover text-white text-xs font-bold"
                        >
                          <Swords className="w-4 h-4" />
                          <span>Host a 1v1 Match</span>
                        </Link>
                      </div>
                    </div>
                  ) : (
                    <form
                      onSubmit={handleSubmit}
                      className="p-6 sm:p-8 rounded-3xl bg-pitch-surface border border-pitch-border space-y-5 shadow-2xl"
                    >
                      <div className="border-b border-pitch-border pb-4">
                        <h3 className="text-lg font-bold text-sx-ink font-display">
                          Player Registration Details
                        </h3>
                        <p className="text-xs text-sx-muted mt-0.5">
                          Fill in your in-game details. Upfront payment confirmation is
                          required for paid entry.
                        </p>
                      </div>

                      {pendingResumeId && (
                        <div className="p-3.5 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <span className="text-sx-ink font-medium">
                            You have an earlier M-Pesa STK prompt recorded for this cup.
                          </span>
                          <Button
                            type="button"
                            variant="gold"
                            size="sm"
                            onClick={() => {
                              setStkCheckoutId(pendingResumeId);
                              setStkTimedOut(false);
                              setStkMessage("Checking your previous M-Pesa prompt...");
                              setIsStkWaiting(true);
                            }}
                          >
                            Resume Status Check
                          </Button>
                        </div>
                      )}

                      {hasUnconfirmedEntry && !pendingResumeId && (
                        <div className="p-3.5 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <span className="text-sx-ink font-medium">
                            Need help verifying an older payment or clearing a pending slot?
                          </span>
                          <a
                            href={`https://wa.me/254105472373?text=${encodeURIComponent(
                              `Hello eFootballMarket Tournament Desk, please verify my pending entry for "${selectedTourney.title}" (${profile?.username || user?.email || "registered account"}).`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-sx-green hover:bg-sx-green-hover text-white font-bold text-xs shrink-0"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Message Desk on WhatsApp</span>
                          </a>
                        </div>
                      )}

                      {error && (
                        <div
                          role="alert"
                          className="p-3.5 rounded-xl bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs flex items-start gap-2.5"
                        >
                          <AlertCircle className="w-4 h-4 text-sx-red-text shrink-0 mt-0.5" />
                          <span>{error}</span>
                        </div>
                      )}

                      <Input
                        label="eFootball Gamer Tag / In-game Name"
                        placeholder="e.g. Otieno_Striker"
                        value={gamerTag}
                        onChange={(e) => setGamerTag(e.target.value)}
                        required
                      />

                      <Input
                        label="eFootball Mobile Friend ID"
                        placeholder="e.g. 123-456-789 (Find in Extras → User Details)"
                        value={friendId}
                        onChange={(e) => setFriendId(e.target.value)}
                        required
                      />

                      <div className="space-y-1.5">
                        <Input
                          label="Safaricom Phone Number (for M-Pesa STK Push and tournament contact)"
                          placeholder="e.g. 0712345678 or 254712345678"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          required
                        />
                        {phonePreview && (
                          <p className="text-[11px] font-medium text-sx-green-text flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5" />
                            <span>Ready for M-Pesa STK Push: {phonePreview}</span>
                          </p>
                        )}
                      </div>

                      {/* Payment Method Selector if Entry Fee > 0 */}
                      {selectedTourney.entry_fee_kes > 0 ? (
                        <div className="space-y-3 pt-1">
                          <div className="flex items-center justify-between">
                            <label className="block text-xs font-semibold text-sx-ink-soft">
                              Choose Upfront Payment Method
                            </label>
                            <span className="text-xs font-mono font-bold text-sx-amber-text">
                              Entry Fee: KES{" "}
                              {selectedTourney.entry_fee_kes.toLocaleString()}
                            </span>
                          </div>

                          {/* Option 1: Safaricom M-Pesa STK Push */}
                          <div
                            onClick={() => setPaymentMethod("mpesa_stk")}
                            className={`p-4 rounded-2xl border transition cursor-pointer ${
                              paymentMethod === "mpesa_stk"
                                ? "bg-sx-amber-tint border-amber-500 ring-1 ring-amber-500/40 shadow-md"
                                : "bg-pitch-card border-pitch-border hover:border-sx-border-strong"
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <div
                                className={`w-4 h-4 mt-0.5 rounded-full border flex items-center justify-center shrink-0 ${
                                  paymentMethod === "mpesa_stk"
                                    ? "border-amber-400 bg-amber-500"
                                    : "border-sx-border-strong"
                                }`}
                              >
                                {paymentMethod === "mpesa_stk" && (
                                  <div className="w-1.5 h-1.5 rounded-full bg-white" />
                                )}
                              </div>
                              <div className="flex-1">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="text-xs font-bold text-sx-ink flex items-center gap-1.5">
                                    <Smartphone className="w-4 h-4 text-sx-amber-text" />
                                    <span>M-Pesa STK Push Prompt (Till 1572931)</span>
                                  </span>
                                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-sx-amber-tint text-sx-amber-text border border-sx-amber-border">
                                    Instant PIN Prompt
                                  </span>
                                </div>
                                <p className="text-[11px] text-sx-muted mt-1 leading-relaxed">
                                  A prompt will pop up on your phone (
                                  {phonePreview || phone || "Safaricom handset"}). Enter
                                  your PIN to pay KES{" "}
                                  {selectedTourney.entry_fee_kes.toLocaleString()}. Your
                                  slot locks in automatically upon confirmation.
                                </p>
                              </div>
                            </div>
                          </div>

                          {/* Option 2: Account Wallet Balance */}
                          {(() => {
                            const balance = profile?.available_balance || 0;
                            const hasEnough =
                              balance >= selectedTourney.entry_fee_kes;

                            return (
                              <div
                                onClick={() => {
                                  if (hasEnough) setPaymentMethod("wallet");
                                }}
                                className={`p-4 rounded-2xl border transition ${
                                  !hasEnough
                                    ? "bg-sx-subtle border-sx-border opacity-60 cursor-not-allowed"
                                    : paymentMethod === "wallet"
                                    ? "bg-sx-green-tint border-emerald-500 ring-1 ring-emerald-500/40 cursor-pointer shadow-md"
                                    : "bg-pitch-card border-pitch-border hover:border-sx-border-strong cursor-pointer"
                                }`}
                              >
                                <div className="flex items-start gap-3">
                                  <div
                                    className={`w-4 h-4 mt-0.5 rounded-full border flex items-center justify-center shrink-0 ${
                                      paymentMethod === "wallet" && hasEnough
                                        ? "border-emerald-400 bg-emerald-500"
                                        : "border-sx-border-strong"
                                    }`}
                                  >
                                    {paymentMethod === "wallet" && hasEnough && (
                                      <div className="w-1.5 h-1.5 rounded-full bg-white" />
                                    )}
                                  </div>
                                  <div className="flex-1">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <span className="text-xs font-bold text-sx-ink flex items-center gap-1.5">
                                        <Wallet className="w-4 h-4 text-sx-green-text" />
                                        <span>Pay with Account Balance</span>
                                      </span>
                                      <span
                                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                                          hasEnough
                                            ? "bg-sx-green-tint text-sx-green-text border border-sx-green-border"
                                            : "bg-sx-red-tint text-sx-red-text border border-sx-red-border"
                                        }`}
                                      >
                                        KES {balance.toLocaleString()} Available
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-sx-muted mt-1 leading-relaxed">
                                      {hasEnough
                                        ? `Instant deduction of KES ${selectedTourney.entry_fee_kes.toLocaleString()} from your earnings balance. Zero SMS waiting.`
                                        : `Insufficient wallet balance (KES ${balance.toLocaleString()} available / KES ${selectedTourney.entry_fee_kes.toLocaleString()} required). Please choose M-Pesa STK Push above.`}
                                    </p>
                                  </div>
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      ) : (
                        <div className="p-4 rounded-2xl bg-sx-green-tint border border-sx-green-border text-xs text-sx-green-text flex items-center justify-between">
                          <span>Entry Fee:</span>
                          <strong className="font-bold">
                            FREE ENTRY (Community Cup)
                          </strong>
                        </div>
                      )}

                      <div className="pt-3">
                        {!authLoading && !user ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <Link
                              href={`/login?redirect=${encodeURIComponent(
                                `/tournaments/register?id=${selectedTourney.id}`
                              )}`}
                              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-sm shadow-xl shadow-amber-500/10"
                            >
                              <LogIn className="w-4 h-4" />
                              <span>Sign In to Complete Entry</span>
                            </Link>
                            <Link
                              href={`/register?redirect=${encodeURIComponent(
                                `/tournaments/register?id=${selectedTourney.id}`
                              )}`}
                              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-pitch-card hover:bg-sx-stone border border-pitch-border text-sx-ink font-semibold text-sm"
                            >
                              <UserPlus className="w-4 h-4" />
                              <span>Create Free Account</span>
                            </Link>
                          </div>
                        ) : (
                          <Button
                            type="submit"
                            variant="gold"
                            size="lg"
                            className="w-full font-bold cursor-pointer shadow-xl shadow-amber-500/10 flex items-center justify-center gap-2"
                            isLoading={submitting}
                          >
                            {selectedTourney.entry_fee_kes === 0 ? (
                              <span>Confirm Free Registration</span>
                            ) : paymentMethod === "wallet" ? (
                              <span>
                                Pay KES {selectedTourney.entry_fee_kes} from Balance &amp; Join
                              </span>
                            ) : (
                              <span>
                                Pay KES {selectedTourney.entry_fee_kes} via M-Pesa STK Push
                              </span>
                            )}
                          </Button>
                        )}
                      </div>
                    </form>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function RegisterTournamentPage() {
  return (
    <Suspense fallback={null}>
      <RegisterTournamentPageInner />
    </Suspense>
  );
}

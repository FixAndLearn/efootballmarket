"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { DetailTabLink } from "@/components/ui/DetailTabLink";
import { QuietAlertOptIn } from "@/components/common/QuietAlertOptIn";
import { TournamentBracketView } from "@/components/tournaments/TournamentBracketView";
import { TournamentCard } from "@/components/tournaments/TournamentCard";
import { TournamentScoreModal } from "@/components/tournaments/TournamentScoreModal";
import { useAuth } from "@/hooks/useAuth";
import { isSuperAdminEmail, isUserAdmin } from "@/lib/security/adminAuth";
import { createClient } from "@/lib/supabase/client";
import { formatCurrency } from "@/lib/utils";
import { Tournament, TournamentMatch } from "@/types/database";
import {
  AlertCircle,
  CheckCircle2,
  Lock,
  LogIn,
  RotateCw,
  ShieldCheck,
  Swords,
  Trophy,
  UserPlus,
  X,
} from "lucide-react";

type ArenaFilter = "all" | "1v1" | "tournament" | "open" | "completed";

interface TournamentsPageProps {
  /** Rendered on the server so the cup list is in the HTML, not in a spinner. */
  initialTournaments?: Tournament[];
}

export default function TournamentsClient({
  initialTournaments = [],
}: TournamentsPageProps = {}) {
  const { user, profile } = useAuth();
  const isAdmin =
    !profile?.is_suspended &&
    (isSuperAdminEmail(user?.email) ||
      isUserAdmin(user?.email, profile?.role, profile?.is_suspended));

  const [tournaments, setTournaments] =
    useState<Tournament[]>(initialTournaments);
  const [loading, setLoading] = useState(initialTournaments.length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [activeFilter, setActiveFilter] = useState<ArenaFilter>("all");
  const [selectedTourney, setSelectedTourney] = useState<Tournament | null>(
    initialTournaments[0] ?? null
  );

  const [copiedTourneyId, setCopiedTourneyId] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null
  );
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [generatingBracketsId, setGeneratingBracketsId] = useState<
    string | null
  >(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Score modal state
  const [isScoreOpen, setIsScoreOpen] = useState(false);
  const [selectedMatch, setSelectedMatch] = useState<TournamentMatch | null>(
    null
  );
  const [score1, setScore1] = useState("0");
  const [score2, setScore2] = useState("0");
  const [matchCode, setMatchCode] = useState("");
  const [submittingScore, setSubmittingScore] = useState(false);
  const [scoreError, setScoreError] = useState("");
  const hasScrolledToJoinRef = useRef(false);

  // Handle URL parameters (?join=<id>&created=true)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const urlParams = new URLSearchParams(window.location.search);
    const joinId = urlParams.get("join");
    const created = urlParams.get("created") === "true";

    if (created) {
      setFeedbackBanner({
        type: "success",
        text: "Tournament published! Invite opponents via WhatsApp or copy your bracket link below.",
      });
    }

    if (joinId && tournaments.length > 0) {
      const found = tournaments.find((t) => t.id === joinId);
      if (found) {
        setSelectedTourney(found);
        if (!hasScrolledToJoinRef.current) {
          hasScrolledToJoinRef.current = true;
          setTimeout(() => {
            document
              .getElementById("live-bracket-center")
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
          }, 120);
        }
      }
    }
  }, [tournaments]);

  const fetchTourneys = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await fetch("/api/tournaments");
      const data = await res.json();
      if (data.tournaments) {
        setTournaments(data.tournaments);
        setSelectedTourney((prev) => {
          if (data.tournaments.length === 0) return null;
          if (!prev) return data.tournaments[0];
          const updated = data.tournaments.find(
            (t: Tournament) => t.id === prev.id
          );
          return updated || data.tournaments[0];
        });
      }
    } catch (err) {
      console.warn("Failed to load tournaments:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (initialTournaments.length === 0) {
      fetchTourneys();
    }

    const supabase = createClient();
    const channel = supabase
      .channel("tournaments-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tournaments" },
        () => fetchTourneys()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tournament_matches" },
        () => fetchTourneys()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tournament_participants" },
        () => fetchTourneys()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchTourneys, initialTournaments.length]);

  const arenaStats = useMemo(() => {
    const active = tournaments.filter((t) => t.status !== "completed");
    const openOnly = tournaments.filter((t) => {
      const filled = Math.max(t.registered_count || 0, t.participants?.length || 0);
      return t.status === "registration_open" && filled < t.max_players;
    });
    const openSlots = openOnly.reduce((sum, t) => {
      const filled = Math.max(t.registered_count || 0, t.participants?.length || 0);
      return sum + Math.max(0, t.max_players - filled);
    }, 0);
    const totalPrizePool = active.reduce(
      (sum, t) => sum + Number(t.prize_pool_kes || 0),
      0
    );
    const fees = openOnly.map((t) => Number(t.entry_fee_kes || 0));
    const lowestEntry = fees.length > 0 ? Math.min(...fees) : null;
    const duelCount = tournaments.filter(
      (t) => t.tournament_type === "1v1" || t.max_players <= 2
    ).length;
    const cupCount = tournaments.filter(
      (t) => t.tournament_type !== "1v1" && t.max_players > 2
    ).length;
    const completedCount = tournaments.filter(
      (t) => t.status === "completed"
    ).length;

    return {
      openCupsCount: openOnly.length,
      openSlots,
      totalPrizePool,
      lowestEntry,
      duelCount,
      cupCount,
      completedCount,
    };
  }, [tournaments]);

  const filteredTournaments = useMemo(() => {
    return tournaments.filter((t) => {
      if (activeFilter === "1v1") {
        return t.tournament_type === "1v1" || t.max_players <= 2;
      }
      if (activeFilter === "tournament") {
        return t.tournament_type !== "1v1" && t.max_players > 2;
      }
      if (activeFilter === "open") {
        const filled = Math.max(t.registered_count || 0, t.participants?.length || 0);
        return t.status === "registration_open" && filled < t.max_players;
      }
      if (activeFilter === "completed") {
        return t.status === "completed";
      }
      return true;
    });
  }, [tournaments, activeFilter]);

  const handleCopyInvite = async (t: Tournament) => {
    try {
      const inviteUrl = `${window.location.origin}/tournaments?join=${t.id}`;
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedTourneyId(t.id);
      setTimeout(() => setCopiedTourneyId(null), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  const handleSelectTournament = (t: Tournament) => {
    setSelectedTourney(t);
    if (typeof document !== "undefined") {
      document
        .getElementById("live-bracket-center")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleGenerateBrackets = async (
    tournamentId: string,
    shuffle: boolean = false
  ) => {
    setFeedbackBanner(null);
    setGeneratingBracketsId(tournamentId);
    try {
      const res = await fetch("/api/tournaments/brackets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournament_id: tournamentId,
          shuffle,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setFeedbackBanner({
          type: "error",
          text: data.error || "Failed to form brackets.",
        });
        return;
      }

      setFeedbackBanner({
        type: "success",
        text: data.message || "Brackets successfully formed and tournament is live!",
      });
      await fetchTourneys();
    } catch (err: any) {
      setFeedbackBanner({
        type: "error",
        text: err.message || "Error generating brackets.",
      });
    } finally {
      setGeneratingBracketsId(null);
    }
  };

  const handleConfirmDelete = async (tourneyId: string) => {
    setFeedbackBanner(null);
    setDeletingId(tourneyId);
    try {
      const res = await fetch(`/api/tournaments?id=${encodeURIComponent(tourneyId)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setConfirmingDeleteId(null);
        setFeedbackBanner({
          type: "success",
          text: data.message || "Empty tournament removed.",
        });
        await fetchTourneys();
      } else {
        setConfirmingDeleteId(null);
        setFeedbackBanner({
          type: "error",
          text: data.error || "Failed to remove tournament.",
        });
      }
    } catch (e: any) {
      setConfirmingDeleteId(null);
      setFeedbackBanner({
        type: "error",
        text: e.message || "Error removing tournament.",
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleSaveRoomCode = async (
    tournamentId: string,
    matchId: string,
    nextRoomCode: string
  ): Promise<boolean> => {
    setFeedbackBanner(null);
    try {
      const res = await fetch("/api/tournaments/matches", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournament_id: tournamentId,
          match_id: matchId,
          match_code: nextRoomCode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedbackBanner({
          type: "error",
          text: data.error || "Failed to update match room code.",
        });
        return false;
      }
      setFeedbackBanner({
        type: "success",
        text: `Match room code ${nextRoomCode} saved on the bracket.`,
      });
      await fetchTourneys();
      return true;
    } catch (err: any) {
      setFeedbackBanner({
        type: "error",
        text: err.message || "Error updating match room code.",
      });
      return false;
    }
  };

  const handleSubmitScore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTourney || !selectedMatch) return;
    setScoreError("");
    setSubmittingScore(true);

    const s1 = parseInt(score1, 10);
    const s2 = parseInt(score2, 10);

    if (isNaN(s1) || isNaN(s2) || s1 < 0 || s2 < 0) {
      setScoreError("Please enter valid non-negative numerical scores.");
      setSubmittingScore(false);
      return;
    }

    if (s1 === s2) {
      setScoreError(
        "Knockout matches cannot end in a draw! Extra Time or Penalties must decide the winner."
      );
      setSubmittingScore(false);
      return;
    }

    const winnerName =
      s1 > s2 ? selectedMatch.player1_name : selectedMatch.player2_name;

    try {
      const res = await fetch("/api/tournaments/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournament_id: selectedTourney.id,
          match_id: selectedMatch.id,
          score1: s1,
          score2: s2,
          winner_name: winnerName,
          match_code: matchCode,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to submit match score.");
      }

      setIsScoreOpen(false);
      setSelectedMatch(null);
      await fetchTourneys();

      setFeedbackBanner({
        type: "success",
        text: data.isChampionCrowned
          ? `Final result recorded! ${data.championName} is champion — the tournament desk has been alerted to arrange any published prize manually.`
          : `Match result updated! ${winnerName} advances to the next round.`,
      });
    } catch (err: any) {
      setScoreError(err.message || "Failed to post score.");
    } finally {
      setSubmittingScore(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-8">
      {/* Hero Header */}
      <div className="relative rounded-2xl bg-sx-stone border border-sx-border p-6 sm:p-9 overflow-hidden space-y-6">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <span className="inline-block px-2.5 py-0.5 rounded bg-sx-green-tint border border-sx-green-border text-[11px] font-mono font-bold text-sx-green-text uppercase">
              Competitive Tournament Arena
            </span>

            <h1 className="text-2xl sm:text-4xl font-bold text-sx-ink font-display tracking-tight">
              1v1 Matches &amp; Knockout Tournaments
            </h1>

            <p className="text-xs sm:text-sm text-sx-ink-soft leading-relaxed">
              Register with your eFootball Friend ID, compete in tracked 12-minute knockout brackets, and submit final scores for M-Pesa prize payouts.
            </p>
          </div>

          {/* Host Actions */}
          <div className="flex flex-col gap-2 shrink-0 w-full sm:w-auto">
            <Link
              href="/tournaments/host?type=1v1"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-sx-green hover:bg-sx-green-hover text-white font-bold text-xs transition-colors"
            >
              <Swords className="w-4 h-4" />
              <span>Create 1v1 Match</span>
            </Link>

            <Link
              href="/tournaments/host?type=tournament"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-pitch-card hover:bg-sx-elevated border border-sx-border text-sx-ink font-semibold text-xs transition-colors"
            >
              <Trophy className="w-4 h-4 text-sx-amber-text" />
              <span>Host 4–16 Player Cup</span>
            </Link>
          </div>
        </div>

        {/* Live Arena KPIs (only shown when live cups exist) */}
        {!loading && tournaments.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-sx-border">
            <div className="rounded-xl bg-pitch-card border border-pitch-border px-3.5 py-2.5">
              <span className="text-[11px] text-sx-muted block">Open Brackets</span>
              <strong className="text-base sm:text-lg font-extrabold text-sx-ink font-mono">
                {arenaStats.openCupsCount}
              </strong>
            </div>
            <div className="rounded-xl bg-pitch-card border border-pitch-border px-3.5 py-2.5">
              <span className="text-[11px] text-sx-muted block">Open Player Slots</span>
              <strong className="text-base sm:text-lg font-extrabold text-sx-green-text font-mono">
                {arenaStats.openSlots}
              </strong>
            </div>
            <div className="rounded-xl bg-pitch-card border border-pitch-border px-3.5 py-2.5">
              <span className="text-[11px] text-sx-muted block">Entry Starting From</span>
              <strong className="text-base sm:text-lg font-extrabold text-sx-amber-text font-mono">
                {arenaStats.lowestEntry === null
                  ? "—"
                  : arenaStats.lowestEntry === 0
                  ? "Free"
                  : formatCurrency(arenaStats.lowestEntry, "KES")}
              </strong>
            </div>
            <div className="rounded-xl bg-pitch-card border border-pitch-border px-3.5 py-2.5">
              <span className="text-[11px] text-sx-muted block">Active Prize Pools</span>
              <strong className="text-base sm:text-lg font-extrabold text-sx-ink font-mono">
                {formatCurrency(arenaStats.totalPrizePool, "KES")}
              </strong>
            </div>
          </div>
        )}
      </div>

      {/* Inline Status / Error Feedback Banner */}
      {feedbackBanner && (
        <div
          role="status"
          className={`rounded-2xl p-4 border flex items-start justify-between gap-3 text-xs ${
            feedbackBanner.type === "success"
              ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
              : "bg-sx-red-tint border-sx-red-border text-sx-red-text"
          }`}
        >
          <div className="flex items-start gap-2.5">
            {feedbackBanner.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="font-semibold leading-relaxed">
              {feedbackBanner.text}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            aria-label="Dismiss notice"
            className="p-1 rounded-lg hover:bg-black/10 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Membership Banner for Guests (only shown when active brackets exist) */}
      {!loading && !user && tournaments.length > 0 && (
        <div className="rounded-xl store-panel p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-sx-stone border border-sx-border text-sx-amber-text flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-sx-ink font-display">
                Sign In Required to Enter Brackets
              </h3>
              <p className="text-xs text-sx-muted max-w-2xl leading-relaxed">
                Sign in or create an account to lock your Friend ID and Safaricom number via M-Pesa STK Push or account balance.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
            <Link
              href="/register?redirect=/tournaments"
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-sx-green hover:bg-sx-green-hover text-white font-bold text-xs transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Register</span>
            </Link>
            <Link
              href="/login?redirect=/tournaments"
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-sx-stone hover:bg-sx-elevated text-sx-ink-soft border border-sx-border font-semibold text-xs transition-colors"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </Link>
          </div>
        </div>
      )}

      {/* Clean 1-Line Cup Rules Strip */}
      <div className="rounded-xl bg-sx-subtle border border-sx-border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-sx-muted">
        <span className="inline-flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-sx-green-text shrink-0" />
          <span>
            <strong className="text-sx-ink">Free cups: KES 0</strong> · Paid entries require STK Push or account balance · Cancelling does not issue an automatic refund; contact support for review
          </span>
        </span>
        <DetailTabLink href="/escrow-guarantee#fees" variant="pill">
          Cup Rules &amp; Fee Table
        </DetailTabLink>
      </div>

      {/* Tournaments Grid Header + Filters */}
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-sx-border">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
              Active Brackets &amp; Matches
            </h2>
            <span className="text-[11px] font-mono text-sx-muted">
              East Africa Time (EAT)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tournaments.length > 0 && (
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="tablist"
                aria-label="Filter tournaments"
              >
                {(
                  [
                    { id: "all", label: `All (${tournaments.length})` },
                    { id: "1v1", label: `1v1 Duels (${arenaStats.duelCount})` },
                    {
                      id: "tournament",
                      label: `Knockout Cups (${arenaStats.cupCount})`,
                    },
                    {
                      id: "open",
                      label: `Open Slots (${arenaStats.openCupsCount})`,
                    },
                    ...(arenaStats.completedCount > 0
                      ? [
                          {
                            id: "completed" as const,
                            label: `Completed (${arenaStats.completedCount})`,
                          },
                        ]
                      : []),
                  ] as Array<{ id: ArenaFilter; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeFilter === tab.id}
                    onClick={() => setActiveFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                      activeFilter === tab.id
                        ? "bg-sx-contrast text-sx-contrast-fg border-sx-contrast"
                        : "bg-pitch-card border-pitch-border text-sx-ink-soft hover:text-sx-ink"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => fetchTourneys(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-pitch-card hover:bg-sx-stone border border-pitch-border text-xs font-semibold text-sx-ink-soft hover:text-sx-ink transition cursor-pointer disabled:opacity-60"
              aria-label="Refresh brackets"
            >
              <RotateCw
                className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-sx-green-text" : ""}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="py-14 text-center text-sx-muted flex flex-col items-center gap-2.5">
            <RotateCw className="w-6 h-6 animate-spin text-sx-green-text" />
            <span className="text-xs">Loading brackets...</span>
          </div>
        ) : tournaments.length === 0 ? (
          <div className="rounded-2xl bg-sx-subtle border border-sx-border p-6 sm:p-7 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-7 space-y-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sx-green-text">
                <Trophy className="w-4 h-4" />
                <span>Quiet between cups</span>
              </span>
              <h3 className="text-base sm:text-lg font-bold text-sx-ink font-display">
                Get notified when the next tournament opens
              </h3>
              <p className="text-xs text-sx-muted leading-relaxed max-w-lg">
                No brackets are taking entries at this moment. Leave your Kenyan mobile number for a WhatsApp alert when the next cup opens—or start a 1v1 match with a friend right now.
              </p>
              <div className="pt-1 max-w-md">
                <QuietAlertOptIn topic="tournament" />
              </div>
            </div>

            <div className="md:col-span-5 md:border-l md:border-sx-border md:pl-6 flex flex-col gap-2.5">
              <span className="text-xs font-semibold text-sx-ink">
                Want to play today?
              </span>
              <Link
                href="/tournaments/host?type=1v1"
                className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-lg bg-sx-canvas hover:bg-sx-stone border border-sx-border-strong text-sx-ink font-bold text-xs transition-colors"
              >
                <Swords className="w-3.5 h-3.5 text-sx-green-text" />
                <span>Create a 1v1 Match</span>
              </Link>
              <Link
                href="/tournaments/host?type=tournament"
                className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-lg bg-sx-canvas hover:bg-sx-stone border border-sx-border text-sx-ink font-semibold text-xs transition-colors"
              >
                <Trophy className="w-3.5 h-3.5 text-sx-amber-text" />
                <span>Host a 4–16 Player Cup</span>
              </Link>
            </div>
          </div>
        ) : filteredTournaments.length === 0 ? (
          <div className="rounded-2xl bg-sx-subtle border border-sx-border p-8 text-center space-y-3">
            <Trophy className="w-8 h-8 text-sx-muted mx-auto" />
            <p className="text-sm font-bold text-sx-ink">
              No brackets match this filter
            </p>
            <p className="text-xs text-sx-muted">
              Try switching filters or host a new match right now.
            </p>
            <button
              type="button"
              onClick={() => setActiveFilter("all")}
              className="inline-flex items-center justify-center px-4 py-2 rounded-full bg-sx-contrast text-sx-contrast-fg text-xs font-bold cursor-pointer"
            >
              Show All Brackets
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {filteredTournaments.map((t) => {
              const isModerator = Boolean(user && t.created_by === user.id) || isAdmin;
              const isMyTournament = Boolean(user && t.created_by === user.id);
              const isFree = Number(t.entry_fee_kes || 0) === 0;
              const isUserJoined = Boolean(
                user &&
                  (t.participants || []).some(
                    (p) =>
                      p.user_id === user.id &&
                      (isFree
                        ? p.payment_status === "exempt"
                        : p.payment_status === "paid")
                  )
              );

              return (
                <TournamentCard
                  key={t.id}
                  tournament={t}
                  isSelected={selectedTourney?.id === t.id}
                  isModerator={isModerator}
                  isMyTournament={isMyTournament}
                  isUserJoined={isUserJoined}
                  copiedTourneyId={copiedTourneyId}
                  confirmingDeleteId={confirmingDeleteId}
                  generatingBracketsId={generatingBracketsId}
                  deletingId={deletingId}
                  onSelect={handleSelectTournament}
                  onCopyInvite={handleCopyInvite}
                  onGenerateBrackets={handleGenerateBrackets}
                  onRequestDelete={(id) => setConfirmingDeleteId(id)}
                  onCancelDelete={() => setConfirmingDeleteId(null)}
                  onConfirmDelete={handleConfirmDelete}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Selected Tournament Live Bracket & Match Room Center */}
      {selectedTourney && (
        <TournamentBracketView
          tournament={selectedTourney}
          currentUserId={user?.id}
          isAdmin={isAdmin}
          generatingBrackets={generatingBracketsId === selectedTourney.id}
          onGenerateBrackets={handleGenerateBrackets}
          onSaveRoomCode={handleSaveRoomCode}
          onOpenScoreModal={(m) => {
            setSelectedMatch(m);
            setScore1(String(m.score1 ?? 0));
            setScore2(String(m.score2 ?? 0));
            setMatchCode(m.match_code || "");
            setIsScoreOpen(true);
            setScoreError("");
          }}
        />
      )}

      {/* Official Fair Play Rules */}
      <div className="bg-sx-subtle border border-sx-border rounded-3xl p-6 sm:p-8 space-y-4">
        <h3 className="text-lg font-bold text-sx-ink flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-sx-green-text" />
          <span>eFootball Kenya Fair Play Protocol &amp; Rules</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-sx-ink-soft pt-1">
          <div className="p-4 rounded-xl bg-pitch-card border border-pitch-border space-y-1.5">
            <strong className="text-sx-amber-text block font-bold">
              1. Match Settings (12-Minute Game)
            </strong>
            Standard 12-minute match length, Extra Time enabled, PK shootout enabled. Both players set match duration to 12 mins in eFootball Friend Match settings.
          </div>
          <div className="p-4 rounded-xl bg-pitch-card border border-pitch-border space-y-1.5">
            <strong className="text-sx-amber-text block font-bold">
              2. Score Reporting
            </strong>
            Players can share final-score screenshots; the tournament host or administrator records the result. Screenshots are not automatically verified by the system.
          </div>
          <div className="p-4 rounded-xl bg-pitch-card border border-pitch-border space-y-1.5">
            <strong className="text-sx-amber-text block font-bold">
              3. M-Pesa Prize Payouts
            </strong>
            A final result triggers an alert to the tournament desk. Prize disbursement is manual; timing varies, and a recorded result does not mean funds have been sent.
          </div>
        </div>
      </div>

      {/* Submit / Post Match Score Modal */}
      {isScoreOpen && selectedMatch && (
        <TournamentScoreModal
          selectedMatch={selectedMatch}
          score1={score1}
          onChangeScore1={setScore1}
          score2={score2}
          onChangeScore2={setScore2}
          matchCode={matchCode}
          onChangeMatchCode={setMatchCode}
          scoreError={scoreError}
          submittingScore={submittingScore}
          onClose={() => setIsScoreOpen(false)}
          onSubmit={handleSubmitScore}
        />
      )}
    </div>
  );
}

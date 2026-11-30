"use client";

import React, { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";
import { Tournament, TournamentMatch } from "@/types/database";
import {
  Award,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  KeyRound,
  MessageCircle,
  Play,
  Shuffle,
  Swords,
  Users,
} from "lucide-react";

interface TournamentBracketViewProps {
  tournament: Tournament;
  currentUserId?: string;
  isAdmin: boolean;
  generatingBrackets: boolean;
  onGenerateBrackets: (tournamentId: string, shuffle?: boolean) => void;
  onOpenScoreModal: (match: TournamentMatch) => void;
  onSaveRoomCode: (
    tournamentId: string,
    matchId: string,
    matchCode: string
  ) => Promise<boolean>;
}

function isPlaceholderParticipant(name?: string | null): boolean {
  if (!name?.trim()) return true;
  return /^(?:TBD|Slot\s+\d+|Winner\b|Finalist\b)/i.test(name.trim());
}

export function TournamentBracketView({
  tournament,
  currentUserId,
  isAdmin,
  generatingBrackets,
  onGenerateBrackets,
  onOpenScoreModal,
  onSaveRoomCode,
}: TournamentBracketViewProps) {
  const [editingRoomMatchId, setEditingRoomMatchId] = useState<string | null>(null);
  const [roomCodeDraft, setRoomCodeDraft] = useState("");
  const [savingRoomMatchId, setSavingRoomMatchId] = useState<string | null>(null);
  const [copiedRoomMatchId, setCopiedRoomMatchId] = useState<string | null>(null);

  const isModerator =
    Boolean(currentUserId && tournament.created_by === currentUserId) || isAdmin;
  const participants = tournament.participants || [];
  const isFree = Number(tournament.entry_fee_kes || 0) === 0;
  const pendingSlots = participants.filter((p) =>
    isFree ? p.payment_status !== "exempt" : p.payment_status !== "paid"
  ).length;
  const allSlotsReady =
    participants.length === tournament.max_players && pendingSlots === 0;
  const rounds = Array.from(
    new Set((tournament.matches || []).map((m) => m.round))
  );

  const handleCopyRoomCode = async (matchId: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedRoomMatchId(matchId);
      setTimeout(() => setCopiedRoomMatchId(null), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  const handleSaveMatchRoom = async (e: React.FormEvent, matchId: string) => {
    e.preventDefault();
    if (!roomCodeDraft.trim()) return;
    setSavingRoomMatchId(matchId);
    const saved = await onSaveRoomCode(
      tournament.id,
      matchId,
      roomCodeDraft.trim()
    );
    setSavingRoomMatchId(null);
    if (saved) {
      setEditingRoomMatchId(null);
      setRoomCodeDraft("");
    }
  };

  return (
    <div
      id="live-bracket-center"
      className="bg-pitch-surface border border-pitch-border rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl scroll-mt-24"
    >
      {/* Header & Moderator Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-pitch-border pb-5">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs uppercase font-bold text-sx-amber-text tracking-wider">
              Live Knockout Bracket &amp; Score Center
            </span>
            <Badge
              variant={tournament.status === "completed" ? "default" : "brand"}
              size="sm"
            >
              {tournament.status.replace("_", " ").toUpperCase()}
            </Badge>
          </div>
          <h3 className="text-2xl font-bold text-sx-ink font-display mt-1">
            {tournament.title}
          </h3>
          {tournament.format && (
            <p className="text-xs text-sx-muted mt-0.5">{tournament.format}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs text-sx-ink-soft font-semibold bg-pitch-card px-3 py-1.5 rounded-xl border border-pitch-border">
            {tournament.status === "registration_open"
              ? "Projected Prize Pool (if all slots fill)"
              : "Prize Pool"}
            :{" "}
            <strong className="text-sx-green-text">
              {formatCurrency(tournament.prize_pool_kes, "KES")}
            </strong>
          </span>

          {isModerator &&
            tournament.status === "registration_open" &&
            (!tournament.matches || tournament.matches.length === 0) &&
            allSlotsReady && (
              <div className="flex items-center gap-2">
                <Button
                  variant="gold"
                  size="sm"
                  className="text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  disabled={generatingBrackets}
                  onClick={() => onGenerateBrackets(tournament.id, false)}
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{generatingBrackets ? "Forming..." : "Form Brackets"}</span>
                </Button>
                {tournament.max_players > 2 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    disabled={generatingBrackets}
                    onClick={() => onGenerateBrackets(tournament.id, true)}
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Shuffle Seeds</span>
                  </Button>
                )}
              </div>
            )}
        </div>
      </div>

      {/* Champion Celebration Banner */}
      {tournament.status === "completed" && tournament.winner_name && (
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-amber-600 via-amber-500 to-yellow-400 p-6 sm:p-8 text-black shadow-2xl border border-amber-300">
          <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 text-center sm:text-left">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-black/20 backdrop-blur-sm flex items-center justify-center shrink-0">
                <Crown className="w-10 h-10 text-amber-950 fill-white" />
              </div>
              <div>
                <span className="text-xs font-black uppercase tracking-wider text-black/75">
                  Champion recorded · prize payment not confirmed
                </span>
                <h4 className="text-2xl sm:text-3xl font-black text-black">
                  {tournament.winner_name}
                </h4>
                <p className="text-xs font-bold text-black/80 mt-1">
                  Published first-place prize:{" "}
                  {formatCurrency(tournament.first_place_kes, "KES")}. The tournament
                  desk arranges M-Pesa payouts manually after verification.
                  {tournament.second_place_kes > 0 &&
                    ` Runner-up prize: ${formatCurrency(
                      tournament.second_place_kes,
                      "KES"
                    )}.`}
                </p>
              </div>
            </div>

            <a
              href={`https://wa.me/254105472373?text=${encodeURIComponent(
                `Hello eFootballMarket Tournament Desk, the final result for "${tournament.title}" records ${tournament.winner_name} as champion. Please confirm manual prize payout status. First-place prize: KES ${tournament.first_place_kes}${
                  tournament.second_place_kes > 0
                    ? `; runner-up prize: KES ${tournament.second_place_kes}`
                    : ""
                }.`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-5 py-3 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 font-bold text-xs shadow-lg transition flex items-center gap-2 shrink-0"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Ask About Prize Payment</span>
            </a>
          </div>
        </div>
      )}

      {/* Bracket Tree Display */}
      {tournament.matches && tournament.matches.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-3 2xl:grid-cols-4 gap-6 pt-2">
          {rounds.map((roundName) => {
            const roundMatches = tournament.matches!.filter(
              (m) => m.round === roundName
            );

            return (
              <div key={roundName} className="space-y-4 min-w-0">
                <h4 className="text-xs font-bold text-sx-ink-soft uppercase tracking-wider text-center py-1.5 rounded-xl bg-sx-subtle border border-sx-border flex items-center justify-center gap-1.5">
                  <Swords className="w-3.5 h-3.5 text-sx-amber-text" />
                  <span>{roundName}</span>
                </h4>

                <div className="space-y-3">
                  {roundMatches.map((m) => {
                    const playersConfirmed =
                      !isPlaceholderParticipant(m.player1_name) &&
                      !isPlaceholderParticipant(m.player2_name);
                    const isMatchPlayer = Boolean(
                      currentUserId &&
                        (m.player1_user_id === currentUserId ||
                          m.player2_user_id === currentUserId)
                    );
                    const canUpdateRoomCode =
                      (isModerator || isMatchPlayer) &&
                      tournament.status === "in_progress" &&
                      !m.is_completed &&
                      playersConfirmed;
                    const canPostScore =
                      isModerator &&
                      tournament.status === "in_progress" &&
                      !m.is_completed &&
                      playersConfirmed;
                    const screenshotMessage = encodeURIComponent(
                      `Hello eFootballMarket Tournament Desk, here is the final score screenshot for "${tournament.title}" (${m.round} Match #${m.match_number}: ${m.player1_name} vs ${m.player2_name}).`
                    );

                    return (
                      <div
                        key={m.id}
                        className={`p-4 rounded-2xl bg-pitch-card border space-y-2 text-xs shadow-md transition ${
                          m.is_completed
                            ? "border-sx-green-border ring-1 ring-emerald-500/20"
                            : "border-pitch-border hover:border-sx-border-strong"
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] text-sx-muted pb-1 border-b border-sx-border">
                          <span>Match #{m.match_number}</span>
                          {m.is_completed ? (
                            <span className="text-sx-green-text font-semibold flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Completed
                            </span>
                          ) : playersConfirmed ? (
                            <span className="text-sx-amber-text font-semibold">
                              Active Match
                            </span>
                          ) : (
                            <span className="text-sx-muted font-medium">
                              Awaiting Winner
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between py-1 gap-2">
                          <div className="min-w-0">
                            <span
                              className={`block truncate font-semibold ${
                                m.winner_name === m.player1_name
                                  ? "text-sx-green-text font-bold"
                                  : "text-sx-ink-soft"
                              }`}
                            >
                              {m.player1_name}
                            </span>
                            {m.player1_friend_id && (
                              <span className="text-[10px] font-mono text-sx-muted block">
                                ID: {m.player1_friend_id}
                              </span>
                            )}
                          </div>
                          <strong className="text-sx-ink px-2 py-0.5 bg-sx-stone rounded font-mono shrink-0">
                            {m.score1 !== undefined && m.score1 !== null
                              ? m.score1
                              : "-"}
                          </strong>
                        </div>

                        <div className="flex items-center justify-between border-t border-sx-border pt-1.5 pb-1 gap-2">
                          <div className="min-w-0">
                            <span
                              className={`block truncate font-semibold ${
                                m.winner_name === m.player2_name
                                  ? "text-sx-green-text font-bold"
                                  : "text-sx-ink-soft"
                              }`}
                            >
                              {m.player2_name}
                            </span>
                            {m.player2_friend_id && (
                              <span className="text-[10px] font-mono text-sx-muted block">
                                ID: {m.player2_friend_id}
                              </span>
                            )}
                          </div>
                          <strong className="text-sx-ink px-2 py-0.5 bg-sx-stone rounded font-mono shrink-0">
                            {m.score2 !== undefined && m.score2 !== null
                              ? m.score2
                              : "-"}
                          </strong>
                        </div>

                        {(m.match_code || m.winner_name) && (
                          <div className="flex items-center justify-between gap-2 pt-1 text-[10px]">
                            {m.match_code ? (
                              <span className="inline-flex items-center gap-1.5 text-sx-ink-soft font-mono">
                                <span>Room: {m.match_code}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyRoomCode(m.id, m.match_code!)
                                  }
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sx-stone hover:bg-sx-elevated border border-sx-border text-[9px] font-sans font-semibold text-sx-ink cursor-pointer"
                                  aria-label={`Copy room code ${m.match_code}`}
                                >
                                  {copiedRoomMatchId === m.id ? (
                                    <Check className="w-2.5 h-2.5 text-sx-green-text" />
                                  ) : (
                                    <Copy className="w-2.5 h-2.5" />
                                  )}
                                  <span>
                                    {copiedRoomMatchId === m.id ? "Copied" : "Copy"}
                                  </span>
                                </button>
                              </span>
                            ) : (
                              <span />
                            )}
                            {m.winner_name && (
                              <span className="text-sx-green-text font-semibold text-right">
                                Winner: {m.winner_name}
                              </span>
                            )}
                          </div>
                        )}

                        {canUpdateRoomCode && (
                          <div className="pt-1.5 border-t border-sx-border space-y-2">
                            {editingRoomMatchId === m.id ? (
                              <form
                                onSubmit={(e) => handleSaveMatchRoom(e, m.id)}
                                className="flex items-center gap-1.5"
                              >
                                <input
                                  type="text"
                                  maxLength={32}
                                  placeholder="Room ID e.g. 9812-4512"
                                  value={roomCodeDraft}
                                  onChange={(e) => setRoomCodeDraft(e.target.value)}
                                  aria-label={`Konami Match Room code for ${m.player1_name} vs ${m.player2_name}`}
                                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-sx-stone border border-sx-border-strong text-[11px] font-mono text-sx-ink focus:outline-none focus:border-amber-500"
                                  required
                                />
                                <button
                                  type="submit"
                                  disabled={savingRoomMatchId === m.id}
                                  className="px-2.5 py-1.5 rounded-lg bg-sx-green hover:bg-sx-green-hover text-white font-bold text-[10px] cursor-pointer disabled:opacity-60"
                                >
                                  {savingRoomMatchId === m.id ? "Saving..." : "Save"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRoomMatchId(null);
                                    setRoomCodeDraft("");
                                  }}
                                  className="px-2 py-1.5 rounded-lg bg-sx-stone text-sx-muted text-[10px] font-semibold cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </form>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRoomMatchId(m.id);
                                    setRoomCodeDraft(m.match_code || "");
                                  }}
                                  className="flex-1 py-1.5 px-2.5 rounded-xl bg-sx-stone hover:bg-sx-elevated border border-sx-border text-sx-ink-soft font-semibold text-[11px] transition flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <KeyRound className="w-3 h-3 text-sx-amber-text" />
                                  <span>
                                    {m.match_code ? "Update Room Code" : "Set Room Code"}
                                  </span>
                                </button>
                                <a
                                  href={`https://wa.me/254105472373?text=${screenshotMessage}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex-1 py-1.5 px-2.5 rounded-xl bg-sx-green-tint hover:bg-emerald-500/20 border border-sx-green-border text-sx-green-text font-semibold text-[11px] transition flex items-center justify-center gap-1.5"
                                >
                                  <Camera className="w-3 h-3" />
                                  <span>Send Proof</span>
                                </a>
                              </div>
                            )}
                          </div>
                        )}

                        {canPostScore && (
                          <div className="pt-1.5 border-t border-sx-border">
                            <button
                              type="button"
                              onClick={() => onOpenScoreModal(m)}
                              className="w-full py-1.5 px-3 rounded-xl bg-sx-amber-tint hover:bg-amber-500/25 border border-sx-amber-border text-sx-amber-text font-bold text-[11px] transition flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Award className="w-3.5 h-3.5" />
                              <span>Post Match Result</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-8 rounded-2xl bg-pitch-card border border-pitch-border text-center space-y-3">
          <Swords className="w-10 h-10 text-sx-muted mx-auto" />
          <h4 className="text-base font-bold text-sx-ink">
            Knockout Brackets Pending Formation
          </h4>
          <p className="text-xs text-sx-muted max-w-md mx-auto">
            {pendingSlots > 0
              ? `${pendingSlots} registered slot${pendingSlots > 1 ? "s are" : " is"} still awaiting payment confirmation. Once all ${tournament.max_players} slots are confirmed, the moderator can form brackets.`
              : participants.length < tournament.max_players
              ? `${tournament.max_players - participants.length} open slot${tournament.max_players - participants.length > 1 ? "s" : ""} remaining. Share the WhatsApp invite link to fill the bracket.`
              : "All slots are confirmed! The tournament moderator or administrator can now generate the bracket."}
          </p>
        </div>
      )}

      {/* Registered Participants Roster */}
      <div className="border-t border-pitch-border pt-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-sx-ink flex items-center gap-2">
            <Users className="w-4 h-4 text-sx-amber-text" />
            <span>
              Registered Gamers ({participants.length} / {tournament.max_players})
            </span>
          </h4>
          {pendingSlots > 0 && (
            <span className="text-[11px] font-semibold text-sx-amber-text">
              {pendingSlots} pending payment verification
            </span>
          )}
        </div>

        {participants.length === 0 ? (
          <p className="text-xs text-sx-muted italic">
            No players have registered for this tournament yet. Be the first!
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
            {participants.map((p, idx) => {
              const isConfirmed = isFree
                ? p.payment_status === "exempt"
                : p.payment_status === "paid";
              const isYou = Boolean(currentUserId && p.user_id === currentUserId);

              return (
                <div
                  key={p.id || idx}
                  className={`p-3 rounded-xl bg-pitch-card border text-xs flex items-center justify-between gap-2 ${
                    isYou ? "border-sx-green-border" : "border-pitch-border"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <strong className="text-sx-ink truncate block">
                        {p.gamer_tag}
                      </strong>
                      {isYou && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-sx-green-tint text-sx-green-text border border-sx-green-border">
                          You
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-sx-muted font-mono">
                      ID: {p.friend_id}
                    </span>
                  </div>
                  <span
                    className={`text-[10px] font-mono font-bold shrink-0 px-2 py-0.5 rounded-full border ${
                      isConfirmed
                        ? "bg-sx-green-tint text-sx-green-text border-sx-green-border"
                        : "bg-sx-amber-tint text-sx-amber-text border-sx-amber-border"
                    }`}
                  >
                    {isConfirmed ? `#${idx + 1}` : "Pending"}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

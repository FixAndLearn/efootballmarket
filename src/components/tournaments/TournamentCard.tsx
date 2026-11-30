"use client";

import React from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { formatCurrency } from "@/lib/utils";
import { calculateTournamentFee } from "@/lib/utils/tournamentFee";
import { Tournament } from "@/types/database";
import {
  Check,
  Clock,
  Crown,
  MessageCircle,
  Play,
  Share2,
  ShieldCheck,
  Swords,
  Trash2,
  Trophy,
  UserPlus,
} from "lucide-react";

interface TournamentCardProps {
  tournament: Tournament;
  isSelected: boolean;
  isModerator: boolean;
  isMyTournament: boolean;
  isUserJoined: boolean;
  copiedTourneyId: string | null;
  confirmingDeleteId: string | null;
  generatingBracketsId: string | null;
  deletingId: string | null;
  onSelect: (t: Tournament) => void;
  onCopyInvite: (t: Tournament) => void;
  onGenerateBrackets: (tournamentId: string, shuffle?: boolean) => void;
  onRequestDelete: (tournamentId: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (tournamentId: string) => void;
}

export function TournamentCard({
  tournament: t,
  isSelected,
  isModerator,
  isMyTournament,
  isUserJoined,
  copiedTourneyId,
  confirmingDeleteId,
  generatingBracketsId,
  deletingId,
  onSelect,
  onCopyInvite,
  onGenerateBrackets,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: TournamentCardProps) {
  const participants = t.participants || [];
  const isFree = Number(t.entry_fee_kes || 0) === 0;
  const filledCount = Math.max(t.registered_count || 0, participants.length);
  const isFull = filledCount >= t.max_players;
  const progressPercent = Math.min(100, Math.round((filledCount / Math.max(1, t.max_players)) * 100));
  const pendingSlots = participants.filter((p) =>
    isFree ? p.payment_status !== "exempt" : p.payment_status !== "paid"
  ).length;
  const confirmedSlots = Math.max(0, participants.length - pendingSlots);
  const canStartBrackets =
    t.status === "registration_open" &&
    (!t.matches || t.matches.length === 0) &&
    participants.length === t.max_players &&
    pendingSlots === 0;
  const canSafelyRemove =
    isModerator &&
    t.status === "registration_open" &&
    filledCount === 0 &&
    participants.length === 0;

  return (
    <div
      className={`bg-pitch-surface border rounded-3xl p-6 flex flex-col justify-between shadow-2xl transition duration-300 min-w-0 ${
        isSelected
          ? "border-amber-500 shadow-amber-500/10 ring-1 ring-amber-500/50"
          : "border-pitch-border hover:border-sx-border-strong"
      }`}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {t.tournament_type === "1v1" || t.max_players <= 2 ? (
              <span className="text-[10px] font-extrabold text-sx-amber-text bg-sx-amber-tint px-2 py-0.5 rounded-full border border-sx-amber-border flex items-center gap-1">
                <Swords className="w-3 h-3 text-sx-amber-text" />
                <span>1v1 SHOWMATCH</span>
              </span>
            ) : (
              <span className="text-[10px] font-bold text-sx-info-text bg-sx-info-tint px-2 py-0.5 rounded-full border border-sx-info-border flex items-center gap-1">
                <Trophy className="w-3 h-3 text-sx-info-text" />
                <span>{t.max_players}-PLAYER CUP</span>
              </span>
            )}
            <Badge
              variant={
                t.status === "completed"
                  ? "default"
                  : t.status === "in_progress"
                  ? "brand"
                  : "gold"
              }
              size="sm"
            >
              {t.status === "registration_open"
                ? "REGISTRATION OPEN"
                : t.status === "in_progress"
                ? "BRACKETS LIVE"
                : "COMPLETED"}
            </Badge>
            {isUserJoined && (
              <span className="text-[10px] font-bold text-sx-green-text bg-sx-green-tint px-2 py-0.5 rounded-full border border-sx-green-border">
                Slot Confirmed
              </span>
            )}
            {isMyTournament ? (
              <span className="text-[10px] font-bold text-sx-amber-text bg-sx-amber-tint px-2 py-0.5 rounded-full border border-sx-amber-border">
                You are Moderator
              </span>
            ) : t.created_by ? (
              <span className="text-[10px] font-medium text-sx-ink-soft bg-sx-stone px-2 py-0.5 rounded-full border border-sx-border-strong">
                Community Hosted
              </span>
            ) : (
              <span className="text-[10px] font-bold text-sx-green-text bg-sx-green-tint px-2 py-0.5 rounded-full border border-sx-green-border">
                Official Cup
              </span>
            )}
          </div>

          <span className="text-xs font-bold text-sx-green-text font-mono">
            {isFree ? "FREE ENTRY" : `Entry: KES ${t.entry_fee_kes.toLocaleString()}`}
          </span>
        </div>

        <div>
          <h3 className="text-lg font-bold text-sx-ink font-display">{t.title}</h3>
          {t.subtitle && <p className="text-xs text-sx-muted mt-1">{t.subtitle}</p>}
        </div>

        {/* Prize Pool Breakdown */}
        <div className="p-4 rounded-2xl bg-pitch-card border border-pitch-border space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-sx-muted font-semibold">
              {t.status === "registration_open"
                ? "Projected Prize Pool (if all slots fill)"
                : t.tournament_type === "1v1" || t.max_players <= 2
                ? "Winner Takes All (Net Pool)"
                : "Total Prize Pool"}
            </span>
            <span className="text-lg font-extrabold text-sx-amber-text font-display shrink-0">
              {formatCurrency(t.prize_pool_kes, "KES")}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-pitch-border/60 text-[11px] text-sx-ink-soft">
            {t.tournament_type === "1v1" ||
            t.max_players <= 2 ||
            t.payout_split === "winner_takes_all" ? (
              <div className="col-span-2 text-sx-green-text font-bold">
                Champion Takes 100%:{" "}
                <strong>{formatCurrency(t.prize_pool_kes, "KES")}</strong>
              </div>
            ) : (
              <>
                <div>
                  1st: <strong>{formatCurrency(t.first_place_kes, "KES")}</strong>
                </div>
                <div>
                  2nd: <strong>{formatCurrency(t.second_place_kes, "KES")}</strong>
                </div>
              </>
            )}
          </div>
          {!isFree && (
            <div className="pt-1 text-[10px] text-sx-muted flex items-center justify-between border-t border-pitch-border/40">
              <span className="flex items-center gap-1 text-sx-green-text font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Escrowed Prize Pool</span>
              </span>
              <span className="text-sx-amber-text font-mono">
                {t.status === "registration_open"
                  ? "Projected platform fee"
                  : "Platform fee"}
                : KES{" "}
                {t.admin_fee_kes ??
                  calculateTournamentFee(t.entry_fee_kes * t.max_players)}
              </span>
            </div>
          )}
        </div>

        {/* Registered Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-sx-ink-soft font-medium">
            <span>Slots Filled:</span>
            <div className="text-right">
              <strong>
                {filledCount} / {t.max_players} Gamers
              </strong>
              {pendingSlots > 0 && (
                <span className="block text-[10px] font-semibold text-sx-amber-text">
                  {confirmedSlots} confirmed · {pendingSlots} pending payment
                </span>
              )}
            </div>
          </div>
          <div className="w-full h-2 rounded-full bg-sx-stone overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 rounded-full transition"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-sx-muted">
          <div className="flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-sx-muted shrink-0" />
            <span>{t.start_date}</span>
          </div>
          <span className="uppercase text-[10px] font-bold text-sx-muted">
            {t.platform}
          </span>
        </div>

        {/* Winner Banner if Completed */}
        {t.status === "completed" && t.winner_name && (
          <div className="p-3 rounded-2xl bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text text-xs flex items-center gap-2">
            <Crown className="w-4 h-4 text-sx-amber-text shrink-0" />
            <span>
              <strong>Champion:</strong> {t.winner_name}
            </span>
          </div>
        )}
      </div>

      {/* Card Actions */}
      <div className="mt-6 pt-4 border-t border-pitch-border/60 space-y-2">
        <div className="flex items-center gap-2">
          {t.status === "registration_open" &&
            (isUserJoined ? (
              <Link
                href={`/tournaments/register?id=${t.id}`}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl font-bold text-xs bg-sx-green-tint border border-sx-green-border text-sx-green-text hover:bg-emerald-500/20 transition"
              >
                <Check className="w-3.5 h-3.5" />
                <span>View Entry</span>
              </Link>
            ) : isFull ? (
              <span className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl font-bold text-xs bg-sx-stone text-sx-muted cursor-not-allowed">
                <UserPlus className="w-3.5 h-3.5" />
                <span>Tournament Full</span>
              </span>
            ) : (
              <Link
                href={`/tournaments/register?id=${t.id}`}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl font-bold text-xs transition bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black shadow-md shadow-amber-500/10 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Register Slot</span>
              </Link>
            ))}

          <Button
            variant={isSelected ? "gold" : "secondary"}
            size="md"
            className="flex-1 text-xs font-semibold cursor-pointer"
            onClick={() => onSelect(t)}
          >
            {isSelected ? "Viewing Bracket" : "View Bracket"}
          </Button>
        </div>

        {/* Invite Players Trigger */}
        <div className="flex items-center gap-2 pt-1">
          <a
            href={`https://api.whatsapp.com/send?text=${encodeURIComponent(
              `Join my eFootball tournament "${t.title}"!\n${
                t.status === "registration_open"
                  ? "Projected Prize Pool (if all slots fill)"
                  : "Prize Pool"
              }: KES ${t.prize_pool_kes.toLocaleString()}\nEntry Fee: ${
                t.entry_fee_kes > 0 ? `KES ${t.entry_fee_kes}` : "FREE"
              }\nFormat: ${t.format}\n\nRegister now: https://www.efootballmarket.co.ke/tournaments?join=${t.id}`
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-sx-green-tint hover:bg-emerald-500/20 border border-sx-green-border text-sx-green-text font-bold text-[11px] transition shadow-sm cursor-pointer"
          >
            <MessageCircle className="w-3.5 h-3.5 text-sx-green-text" />
            <span>Invite on WhatsApp</span>
          </a>
          <button
            type="button"
            onClick={() => onCopyInvite(t)}
            className="p-2 rounded-xl bg-pitch-card hover:bg-sx-stone border border-pitch-border text-sx-ink-soft hover:text-sx-ink transition text-xs cursor-pointer"
            title="Copy tournament invite link"
            aria-label={`Copy invite link for ${t.title}`}
          >
            {copiedTourneyId === t.id ? (
              <Check className="w-3.5 h-3.5 text-sx-green-text" />
            ) : (
              <Share2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {/* Moderator / Admin Management Controls */}
        {(canStartBrackets || canSafelyRemove) && (
          <div className="pt-1.5 border-t border-pitch-border/40 space-y-1.5">
            {confirmingDeleteId === t.id ? (
              <div className="flex items-center gap-2 p-2 rounded-xl bg-sx-red-tint border border-sx-red-border">
                <span className="text-[10px] font-semibold text-sx-red-text flex-1">
                  Remove empty tournament?
                </span>
                <button
                  type="button"
                  onClick={() => onConfirmDelete(t.id)}
                  disabled={deletingId === t.id}
                  className="px-2.5 py-1 rounded-lg bg-sx-red text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                >
                  {deletingId === t.id ? "Removing..." : "Confirm"}
                </button>
                <button
                  type="button"
                  onClick={onCancelDelete}
                  className="px-2 py-1 rounded-lg bg-pitch-card border border-pitch-border text-sx-ink-soft text-[10px] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {canStartBrackets && (
                  <button
                    type="button"
                    onClick={() => onGenerateBrackets(t.id, false)}
                    disabled={generatingBracketsId === t.id}
                    className="flex-1 text-[11px] font-bold text-sx-amber-text py-1.5 px-2 rounded-xl bg-sx-amber-tint hover:bg-amber-500/25 border border-sx-amber-border transition text-center flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Play className="w-3 h-3" />
                    <span>
                      {generatingBracketsId === t.id ? "Forming..." : "Form Brackets"}
                    </span>
                  </button>
                )}
                {canSafelyRemove && (
                  <button
                    type="button"
                    onClick={() => onRequestDelete(t.id)}
                    className="p-1.5 rounded-xl text-sx-red-text hover:bg-sx-red-tint border border-sx-red-border transition cursor-pointer ml-auto"
                    title="Remove tournament with no registrations"
                    aria-label={`Remove ${t.title}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

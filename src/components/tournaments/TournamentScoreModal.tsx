"use client";

import React from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { TournamentMatch } from "@/types/database";
import { Swords, X } from "lucide-react";

interface TournamentScoreModalProps {
  selectedMatch: TournamentMatch;
  score1: string;
  onChangeScore1: (v: string) => void;
  score2: string;
  onChangeScore2: (v: string) => void;
  matchCode: string;
  onChangeMatchCode: (v: string) => void;
  scoreError: string;
  submittingScore: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function TournamentScoreModal({
  selectedMatch,
  score1,
  onChangeScore1,
  score2,
  onChangeScore2,
  matchCode,
  onChangeMatchCode,
  scoreError,
  submittingScore,
  onClose,
  onSubmit,
}: TournamentScoreModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="score-modal-title"
    >
      <div className="w-full max-w-md bg-pitch-surface border border-pitch-border rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="p-6 border-b border-pitch-border bg-pitch-card/60 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sx-amber-tint text-sx-amber-text flex items-center justify-center">
              <Swords className="w-5 h-5" />
            </div>
            <div>
              <h3 id="score-modal-title" className="text-base font-bold text-sx-ink">
                Post Match Score
              </h3>
              <p className="text-xs text-sx-muted">
                {selectedMatch.round} | Match #{selectedMatch.match_number}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close score modal"
            className="p-1.5 rounded-lg text-sx-muted hover:text-sx-ink hover:bg-sx-stone cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="p-6 overflow-y-auto space-y-4">
          {scoreError && (
            <div className="p-3 rounded-xl bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs">
              {scoreError}
            </div>
          )}

          <div className="p-4 rounded-2xl bg-pitch-card border border-pitch-border space-y-4">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="score-player-1" className="text-xs font-bold text-sx-ink flex-1 truncate">
                {selectedMatch.player1_name}
              </label>
              <input
                id="score-player-1"
                type="number"
                min="0"
                max="99"
                value={score1}
                onChange={(e) => onChangeScore1(e.target.value)}
                aria-label={`${selectedMatch.player1_name} score`}
                className="w-16 px-3 py-2 text-center text-lg font-bold font-mono rounded-xl bg-sx-stone border border-sx-border-strong text-sx-ink focus:outline-none focus:border-amber-500"
                required
              />
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-sx-border pt-3">
              <label htmlFor="score-player-2" className="text-xs font-bold text-sx-ink flex-1 truncate">
                {selectedMatch.player2_name}
              </label>
              <input
                id="score-player-2"
                type="number"
                min="0"
                max="99"
                value={score2}
                onChange={(e) => onChangeScore2(e.target.value)}
                aria-label={`${selectedMatch.player2_name} score`}
                className="w-16 px-3 py-2 text-center text-lg font-bold font-mono rounded-xl bg-sx-stone border border-sx-border-strong text-sx-ink focus:outline-none focus:border-amber-500"
                required
              />
            </div>
          </div>

          <Input
            label="Konami In-game Match Room Code (Optional)"
            placeholder="e.g. 9812-4512"
            value={matchCode}
            onChange={(e) => onChangeMatchCode(e.target.value)}
          />

          <div className="text-[11px] text-sx-muted">
            Note: Submitting this score will automatically advance the winner into the next bracket match. If this is the Grand Final, the winner will be crowned Tournament Champion!
          </div>

          <div className="pt-2">
            <Button
              type="submit"
              variant="gold"
              size="lg"
              className="w-full font-bold"
              isLoading={submittingScore}
            >
              Confirm &amp; Advance Winner
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import { Clock, ShieldAlert } from "lucide-react";

export interface EscrowLiveCountdownProps {
  targetIso: string;
  label: string;
  expiredLabel: string;
  tone?: "info" | "amber" | "green";
  compact?: boolean;
}

function formatRemaining(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    return `${days}d ${hours}h ${minutes}m`;
  }
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

export function EscrowLiveCountdown({
  targetIso,
  label,
  expiredLabel,
  tone = "info",
  compact = false,
}: EscrowLiveCountdownProps) {
  const targetMs = useMemo(() => new Date(targetIso).getTime(), [targetIso]);
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, []);

  if (Number.isNaN(targetMs)) return null;

  const formattedDeadline = new Date(targetMs).toLocaleString("en-KE", {
    timeZone: "Africa/Nairobi",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const remainingMs = nowMs === null ? null : targetMs - nowMs;
  const isExpired = remainingMs !== null && remainingMs <= 0;

  const toneCls = isExpired
    ? "bg-sx-red-tint border-sx-red-border text-sx-red-text"
    : tone === "amber"
    ? "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text"
    : tone === "green"
    ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
    : "bg-sx-info-tint border-sx-info-border text-sx-info-text";

  if (compact) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold font-mono ${toneCls}`}
      >
        {isExpired ? (
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <Clock className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>
          {remainingMs === null
            ? `${label}: ${formattedDeadline} EAT`
            : isExpired
            ? expiredLabel
            : `${label}: ${formatRemaining(remainingMs)}`}
        </span>
      </span>
    );
  }

  return (
    <div
      className={`px-3.5 py-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${toneCls}`}
    >
      <div className="flex items-center gap-2 font-bold">
        {isExpired ? (
          <ShieldAlert className="w-4 h-4 shrink-0" />
        ) : (
          <Clock className="w-4 h-4 shrink-0" />
        )}
        <span>{isExpired ? expiredLabel : label}</span>
      </div>
      <div className="flex items-center gap-2 font-mono text-[11px] font-bold">
        {remainingMs !== null && !isExpired && (
          <span className="px-2 py-0.5 rounded bg-sx-canvas border border-sx-border text-sx-ink">
            {formatRemaining(remainingMs)} left
          </span>
        )}
        <span className="opacity-90">Ends {formattedDeadline} EAT</span>
      </div>
    </div>
  );
}

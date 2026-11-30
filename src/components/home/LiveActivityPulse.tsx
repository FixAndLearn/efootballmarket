import React from "react";
import Link from "next/link";
import { PublicActivityEvent } from "@/lib/home/homepageInsights";
import { ArrowRight, CheckCircle2, Sparkles, Trophy } from "lucide-react";

interface LiveActivityPulseProps {
  events: PublicActivityEvent[];
}

export function LiveActivityPulse({ events }: LiveActivityPulseProps) {
  if (!events || events.length === 0) return null;

  const badgeForEvent = (eventType: PublicActivityEvent["event_type"]) => {
    if (eventType === "escrow_completed") {
      return {
        tag: "ESCROW SETTLED",
        badgeClass: "bg-sx-green-tint border-sx-green-border text-sx-green-text",
        icon: CheckCircle2,
      };
    }
    if (eventType === "tournament_open") {
      return {
        tag: "OPEN CUP",
        badgeClass: "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text",
        icon: Trophy,
      };
    }
    return {
      tag: "NEW SQUAD",
      badgeClass: "bg-sx-info-tint border-sx-info-border text-sx-info-text",
      icon: Sparkles,
    };
  };

  return (
    <div className="rounded-xl bg-sx-canvas border border-sx-border p-3.5 sm:p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-sx-green" aria-hidden="true" />
          <span className="text-xs font-bold text-sx-ink font-display">
            Live Marketplace Ledger Activity
          </span>
        </div>
        <span className="text-[11px] text-sx-muted font-mono">
          Live M-Pesa &amp; Escrow Feed
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {events.slice(0, 4).map((ev, idx) => {
          const meta = badgeForEvent(ev.event_type);
          const Icon = meta.icon;
          return (
            <Link
              key={`${ev.event_type}-${ev.href}-${idx}`}
              href={ev.href}
              className="group p-2.5 rounded-lg bg-sx-subtle hover:bg-sx-stone border border-sx-border hover:border-sx-green-border transition-colors flex flex-col justify-between gap-1.5"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] font-mono font-bold ${meta.badgeClass}`}
                >
                  <Icon className="w-2.5 h-2.5 shrink-0" />
                  <span>{meta.tag}</span>
                </span>
                <span className="text-[10.5px] font-mono text-sx-muted">
                  {ev.timeLabel || "Recent"}
                </span>
              </div>

              <p className="text-xs font-semibold text-sx-ink truncate group-hover:text-sx-green-text transition-colors">
                {ev.label}
              </p>

              <div className="flex items-center justify-between text-[11px]">
                <span className="font-mono font-bold text-sx-ink">
                  KES {Number(ev.amount_kes || 0).toLocaleString("en-KE")}
                </span>
                <ArrowRight className="w-3 h-3 text-sx-muted group-hover:text-sx-green-text transition-colors" />
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

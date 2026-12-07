import React from "react";
import Link from "next/link";
import { AlertCircle } from "lucide-react";

interface HelpfulErrorNoticeProps {
  /** What happened, in plain language. Usually the underlying message. */
  message: string;
  /** Extra classes for layout variants (e.g. text-left on wide auth cards). */
  className?: string;
}

/**
 * Consistent error pattern for auth & upload surfaces:
 *   what happened  →  what to do next  →  where to get help.
 * Pass the real error message; the component adds the actionable guidance
 * so every dead-end error tells the user how to get unstuck.
 */
export function HelpfulErrorNotice({ message, className = "" }: HelpfulErrorNoticeProps) {
  return (
    <div
      role="alert"
      className={`p-3 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs space-y-1.5 ${className}`}
    >
      <div className="flex items-start gap-2">
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        <span className="leading-relaxed">{message}</span>
      </div>
      <p className="pl-6 leading-relaxed text-[11px] text-sx-red-text/90">
        <span className="font-semibold">What to do next:</span> check the details above and try
        again.{" "}
        <Link
          href="/contact"
          className="font-semibold underline underline-offset-2 decoration-sx-red-border hover:text-sx-ink transition-colors whitespace-nowrap"
        >
          Still stuck? Talk to support →
        </Link>
      </p>
    </div>
  );
}

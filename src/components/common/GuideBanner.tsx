"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Compass, X } from "lucide-react";

const STORAGE_PREFIX = "efm_guide_hidden:";

interface GuideBannerProps {
  /** Stable id per placement, e.g. "browse". Remembered in localStorage once dismissed. */
  id: string;
  /** One plain-English line introducing the page to a newcomer. */
  text: string;
  /** Where the "learn more" link goes (usually a rules page). */
  href: string;
  /** Short label for the link, e.g. "How escrow works". */
  linkLabel: string;
  className?: string;
}

/**
 * Slim newcomer guide banner shown on key pages.
 *
 * One plain-English line + one link + a dismiss button. Dismissal is remembered
 * per placement id in localStorage, so returning users are not nagged. Renders
 * nothing until mounted to avoid a hydration flash for returning visitors.
 */
export function GuideBanner({ id, text, href, linkLabel, className = "" }: GuideBannerProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_PREFIX + id) !== "1") {
        setVisible(true);
      }
    } catch {
      // storage disabled — show the banner rather than hide guidance
      setVisible(true);
    }
  }, [id]);

  const dismiss = () => {
    try {
      window.localStorage.setItem(STORAGE_PREFIX + id, "1");
    } catch {
      // storage disabled — just close for this visit
    }
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div
      role="note"
      aria-label="Quick guide for newcomers"
      className={`flex items-start gap-2.5 rounded-xl border border-sx-green-border bg-sx-green-tint px-3.5 py-2.5 text-xs leading-relaxed text-sx-ink ${className}`}
    >
      <Compass className="w-4 h-4 shrink-0 mt-0.5 text-sx-green-text" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        <span className="font-semibold text-sx-green-text">New here?</span>{" "}
        <span className="text-sx-ink">{text}</span>{" "}
        <Link
          href={href}
          className="font-semibold text-sx-green-text underline underline-offset-2 decoration-sx-green-border hover:text-sx-ink transition-colors whitespace-nowrap"
        >
          {linkLabel}
        </Link>
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss this tip"
        className="p-1 -m-1 rounded-md text-sx-muted hover:text-sx-ink hover:bg-sx-stone transition-colors shrink-0 cursor-pointer"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}

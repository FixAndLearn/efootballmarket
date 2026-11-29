"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { UserRoundPen, X } from "lucide-react";

export function GoogleProfileReminder() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const currentUrl = new URL(window.location.href);
    if (currentUrl.searchParams.get("google_profile_reminder") !== "1") return;

    setVisible(true);
    currentUrl.searchParams.delete("google_profile_reminder");
    const query = currentUrl.searchParams.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${currentUrl.pathname}${query ? `?${query}` : ""}${currentUrl.hash}`
    );
  }, []);

  if (!visible) return null;

  return (
    <aside
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 top-3 z-[190] mx-auto flex max-w-xl items-start gap-3 rounded-2xl border border-emerald-500/30 bg-sx-canvas p-4 text-sx-ink shadow-2xl sm:inset-x-auto sm:right-5 sm:top-5"
    >
      <UserRoundPen className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">Google sign-in successful</p>
        <p className="mt-1 text-xs leading-relaxed text-sx-muted">
          Please review your profile settings and confirm your username and contact details.
        </p>
        <Link
          href="/profile"
          className="mt-2 inline-flex min-h-9 items-center rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500"
          onClick={() => setVisible(false)}
        >
          Update profile settings
        </Link>
      </div>
      <button
        type="button"
        aria-label="Dismiss profile reminder"
        onClick={() => setVisible(false)}
        className="rounded-lg p-1 text-sx-muted hover:bg-sx-subtle hover:text-sx-ink"
      >
        <X className="h-4 w-4" />
      </button>
    </aside>
  );
}

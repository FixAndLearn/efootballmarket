"use client";

import React from "react";

interface SectionItem {
  id: string;
  label: string;
  show?: boolean;
}

interface ListingSectionNavProps {
  hasCards: boolean;
  hasReviews: boolean;
  hasRelated: boolean;
}

export function ListingSectionNav({
  hasCards,
  hasReviews,
  hasRelated,
}: ListingSectionNavProps) {
  const items: SectionItem[] = [
    { id: "specs", label: "Specs", show: true },
    { id: "cards", label: "Card Breakdown", show: hasCards },
    { id: "escrow", label: "Escrow Flow", show: true },
    { id: "reviews", label: "Seller Reviews", show: hasReviews },
    { id: "similar", label: "Similar Squads", show: hasRelated },
  ].filter((item) => item.show);

  const jumpTo = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <nav
      aria-label="Squad sections"
      className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 lg:hidden"
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => jumpTo(item.id)}
          className="px-3 py-1.5 rounded-full bg-sx-stone hover:bg-sx-subtle border border-sx-border text-xs font-semibold text-sx-ink whitespace-nowrap transition-colors cursor-pointer shrink-0"
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}

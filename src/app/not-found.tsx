import { Button } from "@/components/ui/Button";
import { SmartSearchBar } from "@/components/marketplace/SmartSearchBar";
import { SearchX, Phone, Store, Target, Trophy, ShieldAlert } from "lucide-react";
import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-xl w-full mx-auto py-16 space-y-6">
      <div className="w-16 h-16 rounded-2xl bg-sx-stone border border-sx-border flex items-center justify-center text-sx-muted mx-auto">
        <SearchX className="w-8 h-8" />
      </div>
      <div>
        <h1 className="text-3xl font-extrabold text-sx-ink font-display mb-2">
          Page or Squad Not Found
        </h1>
        <p className="text-sm text-sx-muted leading-relaxed">
          This link may be mistyped, unavailable, or point to a listing that has been removed. You can search the live catalogue below.
        </p>
      </div>

      <div className="w-full text-left">
        <SmartSearchBar variant="hero" />
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
        {[
          { label: "Android Squads", href: "/browse?platform=android" },
          { label: "iOS Squads", href: "/browse?platform=ios" },
          { label: "3150+ OVR", href: "/browse?minStrength=3150" },
          { label: "Phone Check", href: "/scammer-check" },
        ].map((chip) => (
          <Link
            key={chip.href}
            href={chip.href}
            className="px-3 py-1.5 rounded-full bg-sx-stone hover:bg-sx-elevated border border-sx-border text-sx-ink font-medium transition-colors"
          >
            {chip.label}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2.5 w-full text-left pt-1">
        {[
          { icon: Store, title: "Live Squads", desc: "Browse verified listings", href: "/browse" },
          { icon: Target, title: "Wanted Board", desc: "Post your budget & Epics", href: "/wanted" },
          { icon: Trophy, title: "Tournaments", desc: "1v1 duels & cup brackets", href: "/tournaments" },
          { icon: ShieldAlert, title: "Scammer Check", desc: "Check 07.../01... numbers", href: "/scammer-check" },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.href}
              href={card.href}
              className="p-3.5 rounded-xl bg-sx-subtle hover:bg-sx-stone border border-sx-border hover:border-sx-green-border transition-colors flex items-start gap-2.5"
            >
              <Icon className="w-4 h-4 text-sx-green-text shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="block text-xs font-bold text-sx-ink">{card.title}</span>
                <span className="block text-[11px] text-sx-muted truncate">{card.desc}</span>
              </div>
            </Link>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
        <Link href="/dashboard/buyer">
          <Button variant="outline" size="md">
            My Orders
          </Button>
        </Link>
        <Link href="/">
          <Button variant="primary" size="md">
            Return Home
          </Button>
        </Link>
      </div>

      <div className="p-4 rounded-xl bg-sx-stone border border-sx-border text-xs text-sx-muted space-y-1.5 text-left w-full">
        <p className="font-semibold text-sx-ink">Need help locating an active escrow order?</p>
        <p className="leading-relaxed">
          Message our Nairobi support desk on WhatsApp at{" "}
          <a
            href="https://wa.me/254105472373"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sx-green-text hover:underline font-bold inline-flex items-center gap-1"
          >
            <Phone className="w-3 h-3 inline" />
            WhatsApp Support
          </a>
          .
        </p>
      </div>
    </div>
  );
}

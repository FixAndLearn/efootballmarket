import React from "react";
import Link from "next/link";
import { ChevronDown, CircleHelp } from "lucide-react";

interface FaqEntry {
  question: string;
  answer: React.ReactNode;
}

const FAQ_ENTRIES: FaqEntry[] = [
  {
    question: "What exactly is escrow, and why do I pay Till 1572931?",
    answer: (
      <>
        Your M-Pesa payment goes into escrow on Till 1572931 — never to the seller&rsquo;s
        personal number. The seller is paid only after you inspect the squad in-game and
        confirm it.{" "}
        <FaqLink href="/escrow-guarantee">How escrow works</FaqLink>
      </>
    ),
  },
  {
    question: "When does the seller actually get my money?",
    answer: (
      <>
        After payment, the seller delivers the Konami logins within 12 hours. Your inspection
        window then starts (up to 24h). On confirmation the seller receives 80% at once; the
        remaining 20% stays held for 7 days in case of an account recall.{" "}
        <FaqLink href="/escrow-guarantee">Escrow &amp; fee details</FaqLink>
      </>
    ),
  },
  {
    question: "What if the logins don't work, or the seller never delivers?",
    answer: (
      <>
        Don&rsquo;t confirm release. Screen-record your first login attempt and open a dispute
        from the Order Room — the seller&rsquo;s payout is paused while the dispute desk reviews
        it. Missing the 12h delivery window qualifies for full refund review.{" "}
        <FaqLink href="/dispute-policy">Refund &amp; dispute rules</FaqLink>
      </>
    ),
  },
  {
    question: "How much does it cost me as a buyer?",
    answer: (
      <>
        KES 0. You pay strictly the listed price or the accepted offer amount — no booking,
        checkout or M-Pesa markup fees.{" "}
        <FaqLink href="/pricing">Pricing &amp; fee calculator</FaqLink>
      </>
    ),
  },
  {
    question: "What is my “Order Room”?",
    answer: (
      <>
        Your private page for the order — submit your M-Pesa receipt, receive the Konami logins,
        inspect the squad, chat about the order or open a dispute. Credentials stay inside it;
        only you, the seller and the dispute desk can ever see them.
      </>
    ),
  },
  {
    question: "How do I know a seller is legit?",
    answer: (
      <>
        Look at the badges (EFM Trust Check, verified seller), rating, review count and completed
        sales on their profile. Badges inform your decision — they are not a promise that any
        account has been pre-audited.{" "}
        <FaqLink href="/fraud-prevention">Stay-safe checklist</FaqLink>
      </>
    ),
  },
  {
    question: "The account got recovered after I paid — can I get my money back?",
    answer: (
      <>
        Report it within 7 days of release from the Order Room: the held 20% is frozen while the
        claim is investigated, and approved cases are refunded to your M-Pesa by the desk.{" "}
        <FaqLink href="/dispute-policy">Recall claim process</FaqLink>
      </>
    ),
  },
];

function FaqLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="font-semibold text-sx-green-text underline underline-offset-2 decoration-sx-green-border hover:text-sx-ink transition-colors whitespace-nowrap"
    >
      {children}
    </Link>
  );
}

/**
 * Seven-question newcomer FAQ. Native <details> accordion: works without JS,
 * prints cleanly, and stays accessible by default. Linked from the listing
 * page and checkout so first-time buyers can self-serve before paying.
 */
export function NewcomerFaq({ className = "" }: { className?: string }) {
  return (
    <section
      aria-label="Newcomer FAQ"
      className={`rounded-2xl border border-sx-border bg-sx-subtle p-4 sm:p-5 space-y-3 ${className}`}
    >
      <div className="flex items-center gap-2">
        <CircleHelp className="w-5 h-5 text-sx-green-text shrink-0" aria-hidden="true" />
        <h2 className="text-base sm:text-lg font-bold text-sx-ink font-display">
          New here? 7 questions, answered
        </h2>
      </div>

      <div className="divide-y divide-sx-border rounded-xl border border-sx-border bg-sx-canvas overflow-hidden">
        {FAQ_ENTRIES.map((entry) => (
          <details key={entry.question} className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-left text-xs sm:text-[13px] font-semibold text-sx-ink select-none hover:bg-sx-subtle/60 transition-colors [&::-webkit-details-marker]:hidden">
              <span className="min-w-0">{entry.question}</span>
              <ChevronDown
                className="w-4 h-4 shrink-0 text-sx-muted transition-transform duration-200 group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="px-4 pb-3.5 -mt-0.5 text-xs leading-relaxed text-sx-ink-soft">
              {entry.answer}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

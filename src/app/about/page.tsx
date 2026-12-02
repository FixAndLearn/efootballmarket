import { Metadata } from "next";
import Link from "next/link";
import { WhatsAppIcon } from "@/components/support/WhatsAppSupport";
import { ShieldCheck, Lock, Smartphone, Scale, Building2 } from "lucide-react";
import { buildSupportWhatsAppUrl, SUPPORT_EMAIL } from "@/lib/constants/support";
import { getPlatformSettings } from "@/lib/settings/platformSettings";
import { formatCommissionSchedule } from "@/lib/utils/commission";

export const metadata: Metadata = {
  title: "About Us — Operator Disclosure & How Funds Are Held",
  description:
    "Who operates eFootballMarket.co.ke in Nairobi, Kenya, how M-Pesa Till 1572931 payment holding works vs Safaricom's payment-processor role, and our published fee schedule.",
  alternates: {
    canonical: "https://www.efootballmarket.co.ke/about",
  },
};

export const revalidate = 60;

export default async function AboutPage() {
  const { platformFeePercent, escrowInspectionHours } = await getPlatformSettings();
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12 w-full space-y-10">
      <header className="space-y-3 border-b border-sx-border pb-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-sx-green-text">
          About &amp; Operator Disclosure
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold text-sx-ink font-display tracking-tight">
          A safer way for Kenyan eFootball players to trade squads
        </h1>
        <p className="text-sm sm:text-base text-sx-muted leading-relaxed max-w-3xl">
          eFootballMarket Kenya provides a structured marketplace for eFootball squad listings, with M-Pesa payment holding (Till 1572931) and a {escrowInspectionHours}-hour buyer login check for orders placed and paid through marketplace checkout. Deals arranged and settled outside the platform are not covered.
        </p>
      </header>

      {/* Operator & Official Contact Identity Box */}
      <section className="p-5 rounded-xl bg-sx-stone border border-sx-border space-y-2.5 text-xs sm:text-sm text-sx-ink-soft">
        <div className="flex items-center gap-2 font-bold text-sx-ink">
          <Building2 className="w-4 h-4 text-sx-green-text" />
          <span>Who Operates eFootballMarket.co.ke</span>
        </div>
        <p className="leading-relaxed">
          <strong>eFootballMarket Kenya</strong> is operated as a sole proprietorship in Nairobi, Kenya by <strong>Brian Okibo</strong> (trading as <strong>eFootballMarket Kenya</strong>).
        </p>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
          <li>
            <span className="text-sx-muted">Official Support Email:</span>{" "}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-sx-ink underline">
              {SUPPORT_EMAIL}
            </a>
          </li>
          <li>
            <span className="text-sx-muted">Support WhatsApp:</span>{" "}
            <a
              href={buildSupportWhatsAppUrl()}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Chat with eFootballMarket support on WhatsApp"
              className="font-semibold text-sx-ink underline inline-flex items-center gap-1.5"
            >
              <WhatsAppIcon className="w-3.5 h-3.5" />
              Chat on WhatsApp
            </a>
          </li>
          <li>
            <span className="text-sx-muted">Official Payment Channel:</span>{" "}
            <strong className="text-sx-ink font-mono">M-Pesa Buy Goods Till 1572931</strong>
          </li>
          <li>
            <span className="text-sx-muted">Operating Hours:</span>{" "}
            <strong className="text-sx-ink">Mon – Sun, 8:00 AM – 10:00 PM EAT</strong>
          </li>
        </ul>
      </section>

      <section className="space-y-4 text-sm text-sx-ink-soft leading-relaxed max-w-4xl">
        <h2 className="text-lg font-bold text-sx-ink font-display">
          Who Controls Your Payment During an Order
        </h2>
        <p>
          When you buy through a published marketplace listing and complete checkout, your payment is processed through Safaricom Lipa Na M-Pesa into <strong>eFootballMarket Kenya&apos;s business Buy Goods Till 1572931</strong>:
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Safaricom&apos;s Role:</strong> Safaricom PLC is the mobile-money payment processor that transfers your KES payment to Till 1572931. Safaricom does not manage marketplace orders, hold a third-party bank trust, or decide game-account disputes.
          </li>
          <li>
            <strong>eFootballMarket&apos;s Role:</strong> eFootballMarket Kenya holds the received funds in its platform settlement account while your order is open and administers seller payouts or buyer refunds according to our{" "}
            <Link
              href="/dispute-policy"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sx-green-text underline font-semibold"
            >
              Refund &amp; Dispute Policy ↗
            </Link>
            .
          </li>
          <li>
            <strong>Automated vs Administrator Steps:</strong> STK Push matching, locking the squad, starting the <strong>12-hour seller delivery timer</strong>, and starting the <strong>{escrowInspectionHours}-hour buyer inspection timer</strong> (the moment credentials are submitted in the Order Room) run automatically. On release, seller proceeds are credited to the available balance. Seller balance credits are not M-Pesa transfers. New withdrawal requests and payout dispatch are paused while prior provider transfers are reconciled; existing requests remain visible in Seller Earnings. Approved buyer refunds require separate manual handling. An order status records a refund decision, not proof that an M-Pesa transfer was sent; contact the Escrow Desk with the order or withdrawal ID and any receipt. Dispute evidence is reviewed by the desk.
          </li>
        </ul>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            icon: Smartphone,
            title: "M-Pesa Till 1572931",
            desc: `Buyers pay KES 0 extra platform fees. The current ${formatCommissionSchedule(platformFeePercent)} seller service fee is deducted from the agreed order price before balance credit.`,
          },
          {
            icon: Lock,
            title: `${escrowInspectionHours}-Hour Login Inspection`,
            desc: `Your ${escrowInspectionHours}-hour countdown starts only after the seller submits login details in the Order Room—giving you time to verify permanent cards and Link Data = Not Linked.`,
          },
          {
            icon: ShieldCheck,
            title: "Privacy by Default",
            desc: "Seller email addresses and personal phone numbers are never displayed on public squad cards. Order credentials stay inside your private Order Room.",
          },
          {
            icon: Scale,
            title: "Evidence-Based Dispute Review",
            desc: "Opening a dispute during the pre-release inspection window pauses seller-balance release while evidence is reviewed. Review timing varies; post-release reports do not automatically hold funds or reverse M-Pesa transfers already sent.",
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="p-4 rounded-xl bg-sx-canvas border border-sx-border space-y-2"
            >
              <div className="w-8 h-8 rounded-lg bg-sx-stone flex items-center justify-center text-sx-green-text">
                <Icon className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-semibold text-sx-ink">{item.title}</h3>
              <p className="text-xs text-sx-muted leading-relaxed">{item.desc}</p>
            </div>
          );
        })}
      </section>

      <section className="p-5 rounded-xl bg-sx-stone border border-sx-border space-y-2 text-xs text-sx-muted leading-relaxed">
        <p className="font-semibold text-sx-ink">Independent Platform &amp; Publisher Rules Notice</p>
        <p>
          eFootballMarket Kenya is an independent marketplace and is not affiliated with, endorsed by, or sponsored by Konami Digital Entertainment Co., Ltd. or Safaricom PLC. Konami&apos;s Terms of Use restrict account transfers, and Konami can modify game features or restrict accounts under its own rules. Read our{" "}
          <Link
            href="/escrow-guarantee"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sx-green-text underline font-semibold"
          >
            Payment Protection &amp; Fee Guide ↗
          </Link>{" "}
          and{" "}
          <Link
            href="/terms"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sx-green-text underline font-semibold"
          >
            Terms of Service ↗
          </Link>{" "}
          before trading.
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Link
          href="/browse"
          className="px-5 py-2.5 rounded-lg bg-sx-contrast hover:bg-sx-contrast-hover text-sx-contrast-fg text-sm font-semibold transition-colors"
        >
          Browse Squads
        </Link>
        <Link
          href="/pricing"
          target="_blank"
          rel="noopener noreferrer"
          className="px-5 py-2.5 rounded-lg bg-sx-canvas border border-sx-border hover:border-sx-border-strong text-sx-ink text-sm font-semibold transition-colors"
        >
          Fee &amp; Payout Calculator ↗
        </Link>
        <Link
          href="/scammer-check"
          className="px-5 py-2.5 rounded-lg bg-sx-canvas border border-sx-border hover:border-sx-border-strong text-sx-ink text-sm font-semibold transition-colors"
        >
          Scammer Phone Check
        </Link>
        <Link
          href="/contact"
          className="px-5 py-2.5 rounded-lg bg-sx-canvas border border-sx-border hover:border-sx-border-strong text-sx-ink text-sm font-semibold transition-colors"
        >
          Contact Support
        </Link>
      </div>
    </div>
  );
}

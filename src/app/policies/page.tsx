import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, CheckCircle2, ShieldAlert, Wallet, PlayCircle } from "lucide-react";
import { StandaloneDocLayout } from "@/components/legal/StandaloneDocLayout";
import { PolicyIcon } from "@/components/legal/PolicyIcon";
import { SITE_POLICIES } from "@/lib/policies/catalog";
import { getPlatformSettings } from "@/lib/settings/platformSettings";
import { formatCommissionSchedule } from "@/lib/utils/commission";

export const metadata: Metadata = {
  title: "Trust, Safety & Policies Hub",
  description:
    "Elaborated guide to all 7 eFootballMarket Kenya policies: Terms of Service, Privacy & Cookies (Kenya DPA 2019), Pricing & Fee Transparency, Refunds & Disputes, Escrow Guide, Seller Standards, and Anti-Fraud.",
  alternates: { canonical: "https://www.efootballmarket.co.ke/policies" },
};

export const revalidate = 60;

export default async function PoliciesHubPage() {
  const { platformFeePercent, escrowInspectionHours } = await getPlatformSettings();
  return (
    <StandaloneDocLayout
      badge="Trust & Policy Center"
      title="Trust, Safety & Policies Hub"
      subtitle="Every legal agreement, fee schedule, buyer refund rule, seller handover standard, and anti-fraud control on eFootballMarket Kenya—explained clearly in one place. Select any policy to read smoothly inside the site or open a separate reference tab."
      keyFacts={[
        { value: "7 Policies", label: "Full Marketplace Rulebook" },
        { value: "Till 1572931", label: "Official Payment Hold" },
        { value: formatCommissionSchedule(platformFeePercent), label: "Current Seller Fee" },
        { value: `${escrowInspectionHours}h + 7 Days`, label: "Check & Recovery Hold" },
      ]}
      sections={[
        { id: "policy-directory", label: "1. Complete Policy Directory" },
        { id: "lifecycle-summary", label: "2. How Policies Protect Orders" },
        { id: "quick-tools", label: "3. Interactive Tools & Support" },
      ]}
    >
      <section id="policy-directory" className="scroll-mt-24 space-y-4">
        <div className="space-y-1.5">
          <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
            1. Complete Policy Directory (7 Documents)
          </h2>
          <p className="text-xs sm:text-sm text-sx-muted">
            Each policy covers a clear part of buying, selling, or participating in tournaments. Choose <strong>Open Policy</strong> to read smoothly in this view, or <strong>Open in New Tab</strong> to keep a separate reference tab open alongside checkout or listing setup.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4">
          {SITE_POLICIES.map((policy, idx) => (
            <div
              key={policy.id}
              className="p-5 rounded-2xl bg-sx-subtle border border-sx-border space-y-3.5 hover:border-sx-green-border transition-colors"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sx-green-tint border border-sx-green-border text-[11px] font-bold text-sx-green-text">
                    <PolicyIcon name={policy.icon} className="w-3.5 h-3.5" />
                    <span>
                      {String(idx + 1).padStart(2, "0")} · {policy.category}
                    </span>
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-sx-canvas border border-sx-border text-[11px] font-semibold text-sx-ink-soft">
                    {policy.highlight}
                  </span>
                </div>
                <span className="text-[11px] font-medium text-sx-muted">
                  Applies to: {policy.audience}
                </span>
              </div>

              <div className="space-y-1">
                <h3 className="text-base sm:text-lg font-extrabold font-display text-sx-ink">
                  <Link href={policy.href} className="hover:text-sx-green-text transition-colors">
                    {policy.title}
                  </Link>
                </h3>
                <p className="text-xs sm:text-sm text-sx-ink-soft leading-relaxed">
                  {policy.summary}
                </p>
              </div>

              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {policy.keyPoints.map((point) => (
                  <li
                    key={point}
                    className="flex items-start gap-2 text-xs text-sx-ink-soft leading-relaxed bg-sx-canvas border border-sx-border rounded-xl p-2.5"
                  >
                    <CheckCircle2
                      className="w-3.5 h-3.5 text-sx-green-text shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>

              <div className="pt-2 border-t border-sx-border flex flex-wrap items-center justify-between gap-2">
                <Link
                  href={policy.href}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-sx-green hover:bg-sx-green-hover text-xs font-bold text-white transition-colors"
                >
                  <span>Open Policy</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <Link
                  href={policy.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-sx-canvas hover:bg-sx-stone border border-sx-border text-xs font-bold text-sx-ink transition-colors"
                >
                  <span>Open in New Tab</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-sx-green-text" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="lifecycle-summary" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          2. How These Policies Work Together on an Order
        </h2>
        <div className="overflow-x-auto rounded-2xl border border-sx-border">
          <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
            <thead className="bg-sx-stone text-sx-ink border-b border-sx-border">
              <tr>
                <th className="p-3.5 font-bold">Order Moment</th>
                <th className="p-3.5 font-bold">What Happens</th>
                <th className="p-3.5 font-bold">Governing Policy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sx-border bg-sx-canvas">
              <tr>
                <td className="p-3.5 font-semibold text-sx-ink">Before Listing</td>
                <td className="p-3.5">Seller unlinks Google Play &amp; Apple, keeps 2+ monthly Data Transfers, removes loan players.</td>
                <td className="p-3.5">
                  <Link href="/seller/guidelines" className="font-semibold text-sx-green-text hover:underline">
                    Seller Standards
                  </Link>
                </td>
              </tr>
              <tr>
                <td className="p-3.5 font-semibold text-sx-ink">Checkout (Till 1572931)</td>
                <td className="p-3.5">Buyer pays listed KES price (KES 0 buyer fee); server verifies genuine Daraja M-Pesa receipt.</td>
                <td className="p-3.5">
                  <Link href="/pricing" className="font-semibold text-sx-green-text hover:underline">
                    Pricing &amp; Fees
                  </Link>{" "}
                  ·{" "}
                  <Link href="/fraud-prevention" className="font-semibold text-sx-green-text hover:underline">
                    Anti-Fraud
                  </Link>
                </td>
              </tr>
              <tr>
                <td className="p-3.5 font-semibold text-sx-ink">12h Handover &amp; {escrowInspectionHours}h Check</td>
                <td className="p-3.5">Credentials unlock in AES-256-GCM vault; buyer verifies Link Data = Not Linked &amp; permanent cards.</td>
                <td className="p-3.5">
                  <Link href="/escrow-guarantee" className="font-semibold text-sx-green-text hover:underline">
                    Escrow Guide
                  </Link>{" "}
                  ·{" "}
                  <Link href="/privacy" className="font-semibold text-sx-green-text hover:underline">
                    Privacy &amp; DPA
                  </Link>
                </td>
              </tr>
              <tr>
                <td className="p-3.5 font-semibold text-sx-ink">80/20 Release &amp; 7-Day Hold</td>
                <td className="p-3.5">80% net seller share credits on confirm; 20% stays frozen for 7 days against account recovery.</td>
                <td className="p-3.5">
                  <Link href="/dispute-policy" className="font-semibold text-sx-green-text hover:underline">
                    Refunds &amp; Disputes
                  </Link>{" "}
                  ·{" "}
                  <Link href="/terms" className="font-semibold text-sx-green-text hover:underline">
                    Terms
                  </Link>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section id="quick-tools" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          3. Interactive Tools &amp; Verification Shortcuts
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Link
            href="/escrow-guarantee#walkthrough"
            className="p-4 rounded-2xl bg-sx-subtle border border-sx-border hover:border-sx-green-border transition-colors space-y-1.5"
          >
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-sx-green-text">
              <PlayCircle className="w-4 h-4" />
              <span>Konami ID Walkthrough</span>
            </div>
            <p className="text-xs text-sx-muted">
              Watch the 5-step animated handover loop &amp; Link Data check.
            </p>
          </Link>

          <Link
            href="/pricing#seller-pays"
            className="p-4 rounded-2xl bg-sx-subtle border border-sx-border hover:border-sx-green-border transition-colors space-y-1.5"
          >
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-sx-green-text">
              <Wallet className="w-4 h-4" />
              <span>Live M-Pesa Fee Calculator</span>
            </div>
            <p className="text-xs text-sx-muted">
              Calculate the current {platformFeePercent}% seller fee &amp; 80/20 balance splits.
            </p>
          </Link>

          <Link
            href="/scammer-check"
            className="p-4 rounded-2xl bg-sx-subtle border border-sx-border hover:border-sx-green-border transition-colors space-y-1.5"
          >
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-sx-green-text">
              <ShieldAlert className="w-4 h-4" />
              <span>Trader Scammer Check</span>
            </div>
            <p className="text-xs text-sx-muted">
              Verify 07.../01... phone numbers &amp; run the 5-point red-flag audit.
            </p>
          </Link>
        </div>
      </section>
    </StandaloneDocLayout>
  );
}

import React from "react";
import { Metadata } from "next";
import { StandaloneDocLayout } from "@/components/legal/StandaloneDocLayout";
import { getPlatformSettings } from "@/lib/settings/platformSettings";
import { CheckCircle2, XCircle } from "lucide-react";

export const metadata: Metadata = {
  title: "Buyer Refund & Dispute Policy",
  description:
    "Refund and dispute rules for eFootballMarket Kenya: buyer inspection, 7-day 20% post-confirm recovery hold, step-by-step dispute filing, screen-recording evidence, and manual M-Pesa refund dispatch.",
  alternates: { canonical: "https://www.efootballmarket.co.ke/dispute-policy" },
};

export const revalidate = 60;

export default async function DisputePolicyPage() {
  const { escrowInspectionHours } = await getPlatformSettings();
  return (
    <StandaloneDocLayout
      badge="Refunds & Disputes"
      title="Buyer Refund & Dispute Policy"
      subtitle="Clear rules explaining how checkout escrow holds pause automatically when a problem occurs, when full or partial M-Pesa refunds apply, what screen recording proof resolves claims fastest, and how the 7-day 20% recovery hold protects you after release."
      keyFacts={[
        { value: `${escrowInspectionHours} Hours`, label: "Pre-Release Inspection" },
        { value: "20% · 7 Days", label: "Post-Confirm Hold" },
        { value: "12 Hours", label: "Evidence Reply Window" },
        { value: "Manual", label: "M-Pesa Refund Dispatch" },
      ]}
      sections={[
        { id: "payment-pause", label: "1. Escrow Pause & 80/20 Hold" },
        { id: "refund-eligibility", label: "2. Refundable vs Non-Refundable" },
        { id: "how-to-open-dispute", label: "3. How to Open a Dispute" },
        { id: "proof-review", label: "4. Screen-Recording Evidence" },
        { id: "resolution-payouts", label: "5. Moderator Review & Refunds" },
      ]}
    >
      <section id="payment-pause" className="scroll-mt-24 space-y-3">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          1. How the Escrow Pause &amp; 80/20 Recovery Hold Protect You
        </h2>
        <p>
          For every order created from a published marketplace listing and paid through eFootballMarket checkout via Buy Goods Till <strong>1572931</strong>, your payment is held in three protective stages—never handed straight to the seller upfront:
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Stage A — Pre-Delivery &amp; {escrowInspectionHours}-Hour Inspection (100% Held):</strong> While waiting up to 12 hours for logins and during your full <strong>{escrowInspectionHours}-hour login inspection</strong>, 100% of your payment stays locked. Tapping <strong>Open Dispute</strong> at any point immediately freezes release until a moderator reviews both sides.
          </li>
          <li>
            <strong>Stage B — Days 1 to 7 After Confirming (20% Recovery Hold):</strong> Once you confirm the account matches and works, <strong>80%</strong> of the net seller proceeds credit to the seller&apos;s balance, while <strong>20% remains frozen with eFootballMarket for 7 days</strong>. If the seller tries to reclaim the Konami ID within 7 days, tapping <strong>Account Recovered?</strong> inside your Order Room freezes that 20% instantly for moderator investigation.
          </li>
          <li>
            <strong>Excluded Transactions:</strong> Direct deals negotiated and paid via personal phone numbers, WhatsApp, Telegram, Facebook, or off-platform swaps are outside checkout and cannot be frozen or refunded.
          </li>
        </ul>
      </section>

      <section id="refund-eligibility" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          2. Refundable vs Non-Refundable Scenarios
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-1">
          <div className="p-5 rounded-2xl bg-sx-green-tint/50 border border-sx-green-border space-y-3">
            <div className="flex items-center gap-2 text-sx-green-text font-bold text-sm font-display">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Full Refund Review If Upheld:</span>
            </div>
            <ul className="space-y-2 text-xs sm:text-[13px] text-sx-ink-soft">
              <li>• <strong>Missed 12h Delivery:</strong> Seller fails to submit logins or share the <code>my.konami.net</code> email-change OTP within 12 hours of payment confirmation.</li>
              <li>• <strong>Invalid Credentials or 0 Transfers:</strong> Supplied password fails, unknown 2FA locks entry, or <strong>0</strong> monthly Data Transfers remain.</li>
              <li>• <strong>Google Play or Apple Still Linked:</strong> <em>Extras &rarr; Support &rarr; Link Data</em> shows Google Play or Apple ID / Game Center is still linked—a major hijack risk.</li>
              <li>• <strong>Material Squad Mismatch:</strong> Advertised permanent Epics/Boosters are absent, OVR was inflated using temporary <em>My League</em> loan cards, or native-OS coins are materially below what was listed.</li>
              <li>• <strong>Konami Suspension / Negative Balance:</strong> Account arrives restricted, banned, or carrying a negative coin debt.</li>
            </ul>
          </div>

          <div className="p-5 rounded-2xl bg-sx-subtle border border-sx-border space-y-3">
            <div className="flex items-center gap-2 text-sx-ink font-bold text-sm font-display">
              <XCircle className="w-4 h-4 text-sx-amber-text shrink-0" />
              <span>Seller Payout Proceeds (Not Refundable):</span>
            </div>
            <ul className="space-y-2 text-xs sm:text-[13px] text-sx-ink-soft">
              <li>• <strong>Change of Mind:</strong> Deciding you prefer a different playstyle after receiving a squad matching every listed stat and Clean Konami ID rule.</li>
              <li>• <strong>Android vs iOS Coin Wallet Split:</strong> Logging into an Android-listed squad on iPhone (or vice versa) where Konami separates OS coin balances as disclosed in the listing.</li>
              <li>• <strong>Account Altered After Delivery:</strong> Spending coins/GP, releasing players, or performing Legacy Transfers before raising a dispute.</li>
              <li>• <strong>Uninspected Expiration:</strong> Letting the full {escrowInspectionHours}-hour inspection window pass after valid delivery without inspecting or disputing.</li>
              <li>• <strong>Post-Day-7 Recovery Reports:</strong> Once Day 7 passes cleanly, the held 20% unlocks to the seller; late reports are investigated for account bans and Scammer Check records, though held funds are no longer available.</li>
            </ul>
          </div>
        </div>
      </section>

      <section id="how-to-open-dispute" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          3. Step-by-Step: Opening a Dispute or 7-Day Recovery Claim
        </h2>
        <ol className="list-decimal pl-5 space-y-2">
          <li>
            <strong>Pause Immediately Inside Your Order Room:</strong> Open your active order from <em>Buying &amp; Orders</em> and tap <strong>Open Dispute</strong> (before releasing) or <strong>Account Recovered?</strong> (within 7 days after confirming). Never negotiate off-platform workarounds on WhatsApp.
          </li>
          <li>
            <strong>Select Reason &amp; Upload Proof:</strong> Choose the exact mismatch (e.g., <em>Google/Apple Still Linked</em>, <em>Wrong Squad / Missing Cards</em>, <em>Invalid Login / OTP Timeout</em>) and attach your screen recording or Konami security email.
          </li>
          <li>
            <strong>12-Hour Counter-Evidence Window:</strong> Both buyer and seller receive up to <strong>12 hours</strong> to submit clarifying screenshots, OTP timestamps, or agree on a partial adjustment before final moderator adjudication.
          </li>
        </ol>
      </section>

      <section id="proof-review" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          4. Screen-Recording Evidence Checklist (Best Practice)
        </h2>
        <p>
          To protect yourself against false &ldquo;buyer altered the account&rdquo; counter-claims, turn on your phone&apos;s screen recorder <strong>before revealing credentials</strong> and capture one continuous uncut video showing:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Revealing the credentials inside your eFootballMarket Order Room.</li>
          <li>Entering the login at <em>eFootball Title Screen &rarr; Data Transfer</em> (or showing the exact error screen).</li>
          <li>Navigating to <em>Extras &rarr; Support &rarr; Link Data</em> to prove whether Google Play and Apple ID / Game Center read <em>Not Linked</em>.</li>
          <li>Opening <em>Game Plan / My Team / Shop</em> to verify permanent Epics, Managers, GP, and Coins.</li>
        </ul>
      </section>

      <section id="resolution-payouts" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          5. Moderator Review, Partial Adjustments &amp; Manual M-Pesa Refunds
        </h2>
        <p>
          Our Nairobi moderation team reviews server-side Order Vault reveal timestamps, Order Chat logs, and submitted screen recordings. Review times vary based on evidence completeness.
        </p>
        <p>
          When a full refund (or an agreed partial refund for minor coin/stat discrepancies) is approved, M-Pesa transfers back to the buyer&apos;s paying number are <strong>arranged and sent manually</strong> by staff. Order statuses on the site record the moderation decision rather than automatic instant payout confirmation; for post-Day-7 recovery reports, email your Konami security alert and Order ID to <strong>support@efootballmarket.co.ke</strong> for policy enforcement.
        </p>
      </section>
    </StandaloneDocLayout>
  );
}

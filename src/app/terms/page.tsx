import React from "react";
import { Metadata } from "next";
import Link from "next/link";
import { StandaloneDocLayout } from "@/components/legal/StandaloneDocLayout";
import { getPlatformSettings } from "@/lib/settings/platformSettings";
import { formatCommissionSchedule } from "@/lib/utils/commission";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "Terms of Service for eFootballMarket Kenya: marketplace checkout, Till 1572931 payment holding, Clean Konami ID requirements, delivery, buyer inspection, seller balance holds, tournaments, and Kenyan law.",
  alternates: { canonical: "https://www.efootballmarket.co.ke/terms" },
};

export const revalidate = 60;

export default async function TermsPage() {
  const { platformFeePercent, escrowInspectionHours } = await getPlatformSettings();
  return (
    <StandaloneDocLayout
      badge="Terms of Service"
      title="Terms of Service"
      subtitle={`Agreement governing squad listings, Till 1572931 payment holding, Clean Konami ID delivery, ${escrowInspectionHours}-hour buyer inspections, seller balances, and tournaments on eFootballMarket.co.ke.`}
      keyFacts={[
        { value: "Till 1572931", label: "Official M-Pesa Hold" },
        { value: "KES 0", label: "Added Buyer Fee" },
        { value: `12h → ${escrowInspectionHours}h`, label: "Delivery & Login Check" },
        { value: "80% / 20%", label: "Release & 7-Day Hold" },
      ]}
      sections={[
        { id: "marketplace-role", label: "1. Operator & Marketplace Role" },
        { id: "eligibility-badges", label: "2. Eligibility, Accounts & Badges" },
        { id: "clean-konami-rules", label: "3. Clean Konami ID & Accuracy" },
        { id: "delivery-inspection", label: `4. Payment, 12h Delivery & ${escrowInspectionHours}h Check` },
        { id: "tournament-rules", label: "5. Tournaments & 1v1 Matches" },
        { id: "external-deals", label: "6. Off-Platform Deals & Conduct" },
        { id: "external-governing-law", label: "7. Publisher Rules, Liability & Law" },
      ]}
    >
      <section id="marketplace-role" className="scroll-mt-24 space-y-3">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          1. Who We Are, Definitions &amp; Independent Marketplace Role
        </h2>
        <p>
          <strong>eFootballMarket Kenya</strong> (&ldquo;eFootballMarket,&rdquo; &ldquo;we,&rdquo; or &ldquo;us&rdquo;) is a sole proprietorship operated in Nairobi, Republic of Kenya by <strong>Brian Okibo</strong> through <strong>https://www.efootballmarket.co.ke</strong>. By creating an account, publishing a squad listing, placing an order at checkout, or entering a community tournament, you agree to these Terms of Service and our{" "}
          <Link href="/privacy" className="font-semibold text-sx-green-text underline">
            Privacy &amp; Cookie Policy
          </Link>
          .
        </p>
        <p>
          <strong>Who Controls Payment Funds:</strong> Buyers pay via Safaricom Lipa Na M-Pesa into eFootballMarket Kenya&apos;s official business Buy Goods Till <strong>1572931</strong>. Safaricom PLC acts solely as the licensed mobile-money payment processor transferring funds to Till 1572931; Safaricom does not manage squad orders, hold a third-party bank trust, or arbitrate disputes. eFootballMarket Kenya holds received checkout payments in its platform settlement account while an order is open, credits eligible seller balances under these rules, and reviews refund claims under our{" "}
          <Link href="/dispute-policy" className="font-semibold text-sx-green-text underline">
            Refund &amp; Dispute Policy
          </Link>
          .
        </p>
        <p>
          <strong>Independent Platform:</strong> eFootballMarket Kenya is an independent marketplace and community hub. We are not affiliated with, endorsed by, sponsored by, or connected to <strong>Konami Digital Entertainment Co., Ltd.</strong>, <strong>Safaricom PLC</strong>, <strong>Sony Interactive Entertainment</strong>, <strong>Microsoft Corporation</strong>, <strong>Valve Corporation</strong>, <strong>Google LLC</strong>, or <strong>Apple Inc.</strong>
        </p>
      </section>

      <section id="eligibility-badges" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          2. Eligibility, Account Integrity &amp; Seller Badges
        </h2>
        <ul className="list-disc pl-5 space-y-2.5">
          <li>
            <strong>Age &amp; Legal Capacity:</strong> You must be at least <strong>18 years old</strong> and legally capable of entering a binding contract under Kenyan law, with an active Kenyan M-Pesa phone number (<code>07...</code> or <code>01...</code>) in your own control for payments or payouts.
          </li>
          <li>
            <strong>Account Security:</strong> You are responsible for keeping your password and registered email secure and for maintaining accurate contact details. One person or trading desk may not operate duplicate accounts to evade bans, inflate offers, or manipulate Scammer Check records.
          </li>
          <li>
            <strong>What Seller Badges Mean (And Do Not Mean):</strong>
            <ul className="list-disc pl-5 mt-2 space-y-1.5 text-xs sm:text-[13px] text-sx-muted">
              <li>
                <strong className="text-sx-ink">New Seller:</strong> Registered account email and Kenyan phone number with 0 completed marketplace checkout sales.
              </li>
              <li>
                <strong className="text-sx-ink">Proven Seller:</strong> Completed one or more eligible checkout orders confirmed by buyers without unresolved recall disputes.
              </li>
              <li>
                <strong className="text-sx-ink">ID-Verified Seller:</strong> Kenyan identification and a matching M-Pesa payout phone number were reviewed by our desk.
              </li>
              <li>
                <strong className="text-sx-ink">EFM Checked:</strong> Our desk reviewed the seller&apos;s contact and witnessed a live demonstration of access to the in-game profile; this is not government-ID verification.
              </li>
              <li>
                <strong className="text-sx-ink">Important Boundary:</strong> No seller badge guarantees a game account&apos;s permanent contents before handover or eliminates the need for your <strong>{escrowInspectionHours}-hour buyer inspection</strong>. Always verify everything in-game during checkout inspection.
              </li>
            </ul>
          </li>
        </ul>
      </section>

      <section id="clean-konami-rules" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          3. Clean Konami ID &amp; Listing Accuracy Rules
        </h2>
        <p>
          Every listed mobile or console squad must strictly meet these ownership and transparency rules before publication:
        </p>
        <ol className="list-decimal pl-5 space-y-2.5">
          <li>
            <strong>Lawful &amp; Exclusive Control:</strong> You legitimately created or lawfully hold the Konami ID and have real-time access to its bound email inbox. Stolen, phished, cracked, or shared-access accounts are strictly banned.
          </li>
          <li>
            <strong>Clean Link Data (Mobile):</strong> Inside eFootball under <em>Extras &rarr; Support &rarr; Link Data</em>, the squad must be linked <strong>only to Konami ID</strong>. Both <strong>Google Play</strong> and <strong>Apple ID / Game Center</strong> must show <em>Not Linked</em> so the previous owner cannot silently log back in through a device store account.
          </li>
          <li>
            <strong>Permanent Roster Stats Only:</strong> Uploaded screenshots and listed Team Strength (OVR), Epic / Big Time / Show Time cards, Managers, GP, and eFootball Coins must reflect <strong>permanent assets</strong>—never temporary <em>My League</em> loan cards.
          </li>
          <li>
            <strong>Native Coin Platform Disclosure &amp; Data Transfers:</strong> Konami keeps Android and iOS eFootball Coin wallets separate; sellers must state the exact OS/platform holding listed coins, and the Konami ID must have at least <strong>2 remaining monthly Data Transfers</strong> (out of Konami&apos;s 10-per-month limit) at delivery.
          </li>
        </ol>
      </section>

      <section id="delivery-inspection" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          4. Payment, 12h Delivery, {escrowInspectionHours}h Inspection &amp; 80/20 Release
        </h2>
        <ul className="list-disc pl-5 space-y-2.5">
          <li>
            <strong>Step 1 — Marketplace Checkout Hold (Till 1572931):</strong> For an order placed from a published marketplace listing, the buyer first prepares an order and payment attempt in marketplace checkout, then pays the exact listed or accepted offer price via M-Pesa STK Push or Buy Goods Till <strong>1572931</strong> (<strong>KES 0 added buyer fee</strong>). A Till number shown elsewhere is not an instruction to pay an unprepared or previously attempted order. The squad enters escrow only after server-verified settlement.
          </li>
          <li>
            <strong>Step 2 — Seller Delivery Window (12 Hours):</strong> From payment confirmation, the seller has up to <strong>12 hours</strong> to submit the Konami ID / console credentials inside the AES-256-GCM encrypted Order Room and share the <code>my.konami.net</code> email-change OTP in Order Chat. If the seller misses 12 hours, the buyer may open a dispute or contact support for full refund review.
          </li>
          <li>
            <strong>Step 3 — Buyer Inspection &amp; Rebinding Window ({escrowInspectionHours} Hours):</strong> Your {escrowInspectionHours}-hour inspection countdown starts only when credentials are delivered. During this window, log in, verify permanent cards, check <em>Extras &rarr; Support &rarr; Link Data = Not Linked</em> for Google/Apple, then immediately change the Konami ID email, password, and 2FA at <code>my.konami.net</code> before confirming.
          </li>
          <li>
            <strong>Step 4 — 80/20 Balance Split &amp; 7-Day Recovery Hold:</strong> When the buyer taps <strong>Confirm &amp; Release</strong> after a verified delivery and without an open dispute, the current seller fee of <strong>{formatCommissionSchedule(platformFeePercent)}</strong> is deducted from the agreed price. <strong>80%</strong> of the net seller proceeds credit to the seller&apos;s available balance right away, while the remaining <strong>20% stays held for 7 days</strong> against post-sale Konami account recovery. The inspection timer alone does not authorize release; the held remainder is reviewed after the recall window closes with no upheld claim before it is released. A balance credit is not an M-Pesa payout; withdrawal requests are reviewed and arranged manually.
          </li>
          <li>
            <strong>M-Pesa Withdrawals &amp; Refunds:</strong> Seller withdrawal requests are reviewed and arranged manually by the Escrow Desk (or via B2C when configured); a completed payout records its M-Pesa transaction reference. An in-flight payout is not reversed on a timeout—do not assume a timeout means no transfer was sent. Approved buyer refunds require separate manual handling; an order status is not proof that M-Pesa money was returned.
          </li>
        </ul>
      </section>

      <section id="tournament-rules" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          5. Community Tournaments &amp; 1v1 Matches
        </h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Entry Confirmation &amp; Bracket Formation:</strong> Paid tournament entries are verified against Till 1572931. Displayed prize pools are projected based on full capacity; brackets cannot start until all tournament slots are filled and confirmed.
          </li>
          <li>
            <strong>Pot-Based Platform Fees:</strong> Tournament fees follow our published{" "}
            <Link href="/escrow-guarantee#fees" className="font-semibold text-sx-green-text underline">
              Fee Schedule
            </Link>{" "}
            calculated on the total entry pot (Free = KES 0; &le;100 = 15% min KES 10 / max KES 15; &gt;100–250 = KES 20; &gt;250–500 = KES 35; &gt;500–1,000 = KES 60; &gt;1,000 = 5% min KES 60).
          </li>
          <li>
            <strong>Prizes &amp; Cancellations:</strong> Final match results are verified from submitted evidence, and tournament prizes are dispatched manually by staff—a match result screen is not a payout receipt. Cancelling a tournament does not trigger an automatic refund; contact support for manual review.
          </li>
        </ul>
      </section>

      <section id="external-deals" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          6. External Transactions, Prohibited Conduct &amp; Enforcement
        </h2>
        <p>
          <strong>External Deals Are Excluded:</strong> Any deal, swap, or payment arranged or settled on WhatsApp, Telegram, Facebook, TikTok, Discord, or sent to a personal <code>07...</code>/<code>01...</code> phone number is outside eFootballMarket&apos;s escrow system and is <strong>not protected</strong>. We do not provide off-platform deal-code or manual escrow contracts. Buyer protection applies solely to orders created from published listings and paid through eFootballMarket checkout.
        </p>
        <p>
          <strong>Prohibited Conduct:</strong> Submitting forged M-Pesa confirmation texts, inflating OVR with loan players, withholding the email-change OTP, attempting to sell the same Konami ID to multiple buyers, or recovering a sold account via Konami support will result in immediate payout freezes, permanent account suspension, and verified fraud logging on{" "}
          <Link href="/scammer-check" className="font-semibold text-sx-green-text underline">
            Scammer Check
          </Link>
          .
        </p>
      </section>

      <section id="external-governing-law" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          7. Publisher Terms, Liability Cap &amp; Governing Law
        </h2>
        <p>
          <strong>Publisher Rules Notice:</strong> Game publishers such as Konami Digital Entertainment maintain their own Terms of Use restricting account transfers and reserve the right to alter in-game balances, revoke features, or restrict accounts under their own policies. Once you confirm a Clean Konami ID handover and the 7-day recovery hold period ends, ongoing security and compliance of the game account rest solely with you.
        </p>
        <p>
          <strong>Limitation of Liability &amp; Kenyan Law:</strong> To the maximum extent permitted by the laws of the <strong>Republic of Kenya</strong>, eFootballMarket Kenya&apos;s total aggregate liability on any claim arising from an order or tournament entry is strictly capped at the <strong>exact KES escrow amount actually received into Buy Goods Till 1572931 for that specific transaction</strong>. These Terms are governed by and construed in accordance with the laws of the Republic of Kenya.
        </p>
      </section>
    </StandaloneDocLayout>
  );
}

import React from "react";
import { Metadata } from "next";
import Link from "next/link";
import { StandaloneDocLayout } from "@/components/legal/StandaloneDocLayout";
import { KonamiIdExplainerVideo } from "@/components/common/KonamiIdExplainerVideo";
import { getPlatformSettings } from "@/lib/settings/platformSettings";
import { formatCommissionSchedule } from "@/lib/utils/commission";

export const metadata: Metadata = {
  title: "How Payment Protection & Fees Work",
  description:
    "Payment protection and current fee rules for published-listing checkout orders, including Till 1572931 custody, seller delivery, buyer inspection, an 80/20 balance split and 7-day hold.",
  alternates: { canonical: "https://www.efootballmarket.co.ke/escrow-guarantee" },
};

export const revalidate = 60;

export default async function EscrowGuaranteePage() {
  const { platformFeePercent, escrowInspectionHours } = await getPlatformSettings();
  return (
    <StandaloneDocLayout
      badge="Payment Protection & Fees"
      title="How Payment Protection & Fees Work"
      subtitle="Clear breakdown of how marketplace checkout payments are held on Buy Goods Till 1572931, what runs automatically vs what our Nairobi desk reviews, technical Konami ID checks, and published marketplace and tournament fees."
      keyFacts={[
        { value: "Till 1572931", label: "Official M-Pesa Hold" },
        { value: "KES 0", label: "Extra Buyer Fee" },
        { value: `${escrowInspectionHours} Hours`, label: "In-Game Login Check" },
        { value: formatCommissionSchedule(platformFeePercent), label: "Current Seller Fee" },
      ]}
      sections={[
        { id: "walkthrough", label: "Konami ID Escrow Guide" },
        { id: "who-holds", label: "1. Who Holds Your Money" },
        { id: "four-stages", label: "2. The 4 Order Stages" },
        { id: "fees", label: "3. Complete Fee Schedule" },
        { id: "technical-rules", label: "4. Key Safeguards & Rules" },
      ]}
    >
      <section id="walkthrough" className="scroll-mt-24">
        <KonamiIdExplainerVideo />
      </section>

      <section id="who-holds" className="scroll-mt-24 space-y-3">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          1. Who Holds Your Money During an Order
        </h2>
        <ul className="list-disc pl-5 space-y-2.5">
          <li>
            <strong>Payment Account (Till 1572931):</strong> Buyers pay via Safaricom Lipa Na M-Pesa into <strong>Buy Goods Till 1572931</strong>, the business till of <strong>eFootballMarket Kenya</strong> (operated in Nairobi by Brian Okibo). Never send order money to a seller&apos;s personal phone number.
          </li>
          <li>
            <strong>Safaricom PLC vs eFootballMarket Kenya:</strong> Safaricom is the licensed payment processor transferring your KES payment to Till 1572931; Safaricom does not manage orders or arbitrate disputes. eFootballMarket holds received funds in its platform settlement account while your order is open.
          </li>
          <li>
            <strong>Automated vs Manual Desk Actions:</strong> Verified receipt matching, squad locking, the 12h delivery timer, and the {escrowInspectionHours}h inspection clock are separate from a payout. Seller withdrawal requests are reviewed and arranged manually in Manual Payout Mode (B2C dispatch stays gated on provider configuration); an existing request or timeout does not confirm a transfer. Approved buyer refunds under our{" "}
            <Link href="/dispute-policy" className="font-semibold text-sx-green-text underline">
              Refund &amp; Dispute Policy
            </Link>{" "}
            require separate manual handling; check the M-Pesa statement rather than treating an order status as a receipt.
          </li>
        </ul>
      </section>

      <section id="four-stages" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          2. The 4 Stages on Every Order
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-[13px]">
          {[
            {
              stage: "Stage 1 · Pay Till 1572931",
              detail: "Start in the Checkout Terminal so your order and payment attempt are recorded before any STK or Manual Till 1572931 transfer (KES 0 buyer fee). Do not pay a second time on an existing order. The squad enters escrow only after verified settlement.",
            },
            {
              stage: "Stage 2 · 12h Seller Delivery",
              detail: "Seller has up to 12 hours to submit Konami ID / console credentials inside the AES-256-GCM encrypted Order Room and share the email-change OTP.",
            },
            {
              stage: `Stage 3 · ${escrowInspectionHours}h Buyer Login Check`,
              detail: `Your ${escrowInspectionHours}h clock starts only when credentials arrive. Verify permanent cards & Link Data = Not Linked in-game, then rebind email, password & 2FA at my.konami.net.`,
            },
            {
              stage: "Stage 4 · 80/20 Release & 7-Day Hold",
              detail: "Confirming release credits 80% of net seller proceeds to the seller's balance; 20% stays held for 7 days. A pre-release dispute pauses balance credit; a timely account-recovery claim freezes the remaining hold.",
            },
          ].map((s) => (
            <div key={s.stage} className="p-4 rounded-xl bg-sx-subtle border border-sx-border space-y-1">
              <h3 className="font-bold text-sx-ink font-display">{s.stage}</h3>
              <p className="text-sx-muted leading-relaxed">{s.detail}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="fees" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          3. Complete Platform Fee Schedule
        </h2>
        <div className="overflow-x-auto rounded-2xl border border-sx-border">
          <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
            <thead className="bg-sx-stone text-sx-ink border-b border-sx-border">
              <tr>
                <th className="p-3.5 font-bold">Service</th>
                <th className="p-3.5 font-bold">Buyer / Player Pays</th>
                <th className="p-3.5 font-bold">Platform Fee</th>
                <th className="p-3.5 font-bold">Refund Rule</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sx-border bg-sx-canvas">
              <tr>
                <td className="p-3.5 font-semibold text-sx-ink">Marketplace Squads</td>
                <td className="p-3.5">Listed price (<strong>KES 0</strong> extra fee)</td>
                <td className="p-3.5"><strong>{formatCommissionSchedule(platformFeePercent)}</strong> from seller proceeds (see <Link href="/pricing" className="underline">live calculator</Link>)</td>
                <td className="p-3.5">A full refund may be approved after review for non-delivery or an upheld dispute; approved M-Pesa refunds are arranged manually</td>
              </tr>
              <tr>
                <td className="p-3.5 font-semibold text-sx-ink">Tournaments &amp; 1v1s</td>
                <td className="p-3.5">Posted entry (Free: <strong>KES 0</strong>)</td>
                <td className="p-3.5">
                  On the total pot: Free = <strong>KES 0</strong>; &le;100 = <strong>15% rounded to whole shillings (min KES 10, max KES 15; capped at the pot)</strong>; &gt;100–250 = <strong>KES 20</strong>; &gt;250–500 = <strong>KES 35</strong>; &gt;500–1,000 = <strong>KES 60</strong>; &gt;1,000 = <strong>5%, rounded to whole shillings (min KES 60)</strong>
                </td>
                <td className="p-3.5">No automatic cancellation refund; contact support for manual review</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-xs text-sx-muted pt-1">
          Tournament fees are calculated on the total entry pot (entry fee multiplied by the tournament&apos;s slot count). The displayed prize is projected until all slots are filled and entries are confirmed; brackets cannot be formed sooner. Tournament prizes are arranged manually after the final result, and the result page is not a payout receipt. Cancelling a tournament does not issue an automatic refund; contact support for review.
        </p>
      </section>

      <section id="technical-rules" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          4. Key Technical Safeguards &amp; Scope Rules
        </h2>
        <ul className="list-disc pl-5 space-y-2.5">
          <li>
            <strong>80/20 Post-Confirm Split Explained:</strong> Why do we hold 20% for 7 days after confirmation? Most illegitimate seller recovery attempts happen within the first week. Keeping 20% frozen for 7 days lets you report a recovery immediately inside the Order Room and protects your claim while moderators verify.
          </li>
          <li>
            <strong>Android vs iOS eFootball Coin Separation:</strong> Konami separates coins earned on Android from coins earned on iOS. Always check the listing&apos;s Coin Platform badge before checkout so you do not log into an Android coin wallet from an iPhone expecting coins to migrate across OSes.
          </li>
          <li>
            <strong>10 Monthly Data Transfers Limit:</strong> Konami caps Data Transfers at 10 per calendar month. Sellers must ensure at least <strong>2 remaining transfers</strong> so your initial transfer and any verification relink succeed without locking you out until next month.
          </li>
          <li>
            <strong>Checkout-Only Protection:</strong> Buyer protection applies solely to orders placed from published marketplace listings and paid through eFootballMarket checkout. Deals arranged on WhatsApp, Facebook, or TikTok are never protected.
          </li>
        </ul>
        <p className="text-xs text-sx-muted">
          <strong>Publisher Notice:</strong> Konami&apos;s Terms of Use restrict account transfers and Konami can modify game features or restrict accounts under its own policies. Once you confirm a Clean Konami ID handover and the 7-day recovery hold passes, account care rests with you. Need exact numbers for your squad? Try our{" "}
          <Link href="/pricing#seller-pays" className="font-semibold text-sx-green-text underline">
            Live M-Pesa Fee Calculator
          </Link>
          .
        </p>
      </section>
    </StandaloneDocLayout>
  );
}

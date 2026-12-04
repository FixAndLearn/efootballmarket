import React from "react";
import { Metadata } from "next";
import Link from "next/link";
import { StandaloneDocLayout } from "@/components/legal/StandaloneDocLayout";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { getPlatformSettings } from "@/lib/settings/platformSettings";
import { formatCommissionSchedule, getCommissionCap } from "@/lib/utils/commission";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Seller Standards & M-Pesa Payout Rules",
  description:
    "Complete Seller Handbook for eFootballMarket Kenya: Clean Konami ID preparation, Google/Apple unlink verification, permanent OVR screenshot rules, Escrow Funded checks, 12h OTP handover, dynamic seller fee cap, and M-Pesa withdrawals.",
  alternates: { canonical: "https://www.efootballmarket.co.ke/seller/guidelines" },
};

export default async function SellerGuidelinesPage() {
  const settings = await getPlatformSettings(hasServiceRoleKey() ? createAdminClient() : undefined);
  const feePercent = settings.platformFeePercent;
  const feeCap = getCommissionCap(feePercent);
  const feeSchedule = formatCommissionSchedule(feePercent);
  const inspectionHours = settings.escrowInspectionHours;

  return (
    <StandaloneDocLayout
      badge="Seller Handbook"
      title="Seller Standards & M-Pesa Payout Rules"
      subtitle="How sellers prepare a Clean Konami ID, verify order funding, complete the 12-hour vault handover, track balances, and request reviewed manual M-Pesa withdrawals."
      keyFacts={[
        { value: "KES 0", label: "Free Squad Listing" },
        {
          value: feePercent <= 0 ? "0% Free" : `${feePercent}% (50–${feeCap})`,
          label: "Seller Fee Cap (KES)",
        },
        { value: "12 Hours", label: "Login & OTP Delivery" },
        { value: "80% / 20%", label: "Release & 7-Day Hold" },
      ]}
      sections={[
        { id: "clean-konami-id", label: "1. Prepare Clean Konami ID" },
        { id: "screenshot-accuracy", label: "2. Screenshot & Accuracy Rules" },
        { id: "verify-escrow", label: "3. Verify Escrow Funded First" },
        { id: "handover-payouts", label: "4. 12h Vault Handover & OTP" },
        { id: "payout-withdrawals", label: "5. Fees, 80/20 Hold & Withdrawals" },
        { id: "prohibited-seller-conduct", label: "6. Prohibited Seller Actions" },
      ]}
    >
      <section id="clean-konami-id" className="scroll-mt-24 space-y-3">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          1. Prepare a Clean Konami ID Before Publishing
        </h2>
        <p>
          Buyers only release escrow after confirming your account passes every Clean Konami ID requirement. Checking these items before listing prevents disputes and speeds up payout release:
        </p>
        <ol className="list-decimal pl-5 space-y-2">
          <li>
            <strong>Live Email &amp; <code>my.konami.net</code> Access:</strong> Confirm you can log into both <code>my.konami.net</code> and its registered email inbox right now so you can forward the email-change OTP immediately when an order funds.
          </li>
          <li>
            <strong>Unlink Google Play &amp; Apple ID / Game Center:</strong> Open eFootball and check <em>Extras &rarr; Support &rarr; Link Data</em>. Both <strong>Google Play</strong> and <strong>Apple ID / Game Center</strong> must show <em>Not Linked</em>—only <strong>Konami ID</strong> should be linked.
          </li>
          <li>
            <strong>Check Monthly Data Transfers:</strong> Konami allows 10 Data Transfers per month. Confirm at least <strong>2 monthly Data Transfers</strong> remain before accepting an order so your buyer can sign in cleanly.
          </li>
        </ol>
      </section>

      <section id="screenshot-accuracy" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          2. Screenshot &amp; Listing Accuracy Standards
        </h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Remove Temporary Loan Cards:</strong> Clear any <em>My League</em> temporary loan players out of your squad before capturing your Starting XI Team Strength (OVR). Listing temporary OVR stats triggers automatic refund eligibility.
          </li>
          <li>
            <strong>Protect Your Privacy in Screenshots:</strong> Crop or blur personal email addresses, phone numbers, and passwords on all uploaded images before submitting.
          </li>
          <li>
            <strong>Declare Exact Coin Platform (Android vs iOS):</strong> Konami separates Android and iOS coin wallets. Always specify which native OS holds your listed eFootball Coins so buyers know before checkout.
          </li>
        </ul>
      </section>

      <section id="verify-escrow" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          3. Always Verify &ldquo;Escrow Funded&rdquo; in Your Dashboard First
        </h2>
        <p>
          Scammers frequently send photoshopped M-Pesa confirmation SMS screenshots over WhatsApp claiming they already paid Till 1572931. <strong>Never send a password or OTP based on any screenshot or message.</strong>
        </p>
        <p>
          Open your eFootballMarket <strong>Selling Portfolio / Seller Orders</strong> dashboard directly. Deliver credentials <strong>only</strong> when the live order status badge inside our platform reads <strong>Escrow Funded</strong>.
        </p>
      </section>

      <section id="handover-payouts" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          4. 12-Hour AES-256 Vault Handover &amp; OTP Etiquette
        </h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Deliver Within 12 Hours:</strong> Submit the Konami ID email and password inside the encrypted Order Room vault within <strong>12 hours</strong> of payment confirmation. Never post raw logins inside open comments.
          </li>
          <li>
            <strong>Share the Email-Change OTP Promptly:</strong> Watch Order Chat while the buyer logs into <code>my.konami.net</code> to rebind the account to their own email, and relay the verification OTP accurately.
          </li>
          <li>
            <strong>Allow the Full {inspectionHours}h Buyer Inspection:</strong> Buyers have up to {inspectionHours} hours after vault delivery to verify permanent cards and <em>Link Data = Not Linked</em> before tapping <em>Confirm &amp; Release</em>.
          </li>
        </ul>
      </section>

      <section id="payout-withdrawals" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          5. Fees, 80/20 Hold &amp; Manual M-Pesa Withdrawals
        </h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Flat Capped Commission:</strong> Listing and relisting cost <strong>KES 0</strong>. When a sale completes, our{" "}
            <strong>{feeSchedule}</strong> seller fee is deducted from the agreed price{feeCap > 0 ? ` — capped at KES ${feeCap.toLocaleString()}` : ""}. Minimum M-Pesa withdrawal is{" "}
            <strong>KES {settings.minWithdrawalAmount.toLocaleString()}</strong>. Estimate net proceeds using our{" "}
            <Link href="/pricing#seller-pays" className="font-semibold text-sx-green-text underline">
              Fee &amp; Payout Calculator
            </Link>
            .
          </li>
          <li>
            <strong>80% Immediate Credit + 20% 7-Day Hold:</strong> When the buyer confirms a verified handover without an open dispute, <strong>80%</strong> of your net payout moves to your available Seller Balance. The remaining <strong>20% stays held for 7 days</strong>. Neither the {settings.escrowInspectionHours}h inspection timer nor the 7-day deadline automatically releases money while scheduled decisions are paused; the Escrow Desk reviews the remainder.
          </li>
          <li>
            <strong>Reviewed manual M-Pesa withdrawals:</strong> Request a withdrawal of your available balance from <strong>Payouts &amp; Earnings</strong>. The Escrow Desk reviews each request and arranges the M-Pesa transfer manually (or via B2C when configured), then records the transaction reference. An available balance is not an M-Pesa payment until the transfer is confirmed. An in-flight payout is never reversed on a timeout; track existing withdrawal IDs in <strong>Payouts &amp; Earnings</strong> and contact the Escrow Desk with the ID and receipt rather than requesting another transfer.
          </li>
        </ul>
      </section>

      <section id="prohibited-seller-conduct" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          6. Prohibited Seller Actions &amp; Enforcement
        </h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Attempting to recover or lock a sold Konami ID via Konami Support, Google Play, or Apple ID after sale completion.</li>
          <li>Luring buyers off-platform to pay a personal phone number or bypass Till 1572931 checkout.</li>
          <li>Double-listing or selling an already-funded squad on social media during an active 12h handover window.</li>
        </ul>
        <p className="text-xs text-sx-muted">
          Violations may lead to payout freezes, reviewed buyer-refund decisions where funds are available, account sanctions, and evidence-backed entries on{" "}
          <Link href="/scammer-check" className="font-semibold text-sx-green-text underline">
            Scammer Check
          </Link>
          .
        </p>
      </section>
    </StandaloneDocLayout>
  );
}

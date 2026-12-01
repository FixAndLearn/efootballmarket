import React from "react";
import { Metadata } from "next";
import Link from "next/link";
import { StandaloneDocLayout } from "@/components/legal/StandaloneDocLayout";

export const metadata: Metadata = {
  title: "Safety & Anti-Fraud Policy",
  description:
    "Comprehensive Safety & Anti-Fraud Policy for eFootballMarket Kenya: server-verified M-Pesa Till 1572931 receipts, AES-256-GCM vault logging, Google/Apple dual-link checks, Order Chat phishing filters, and free Scammer Check appeals.",
  alternates: { canonical: "https://www.efootballmarket.co.ke/fraud-prevention" },
};

export default function FraudPreventionPage() {
  return (
    <StandaloneDocLayout
      badge="Safety & Anti-Fraud"
      title="Safety & Anti-Fraud Policy"
      subtitle="How eFootballMarket Kenya blocks fake M-Pesa SMS screenshots, secures Order Vault logins with AES-256-GCM encryption, filters phishing links out of Order Chat, and enforces fair, evidence-backed Scammer Check moderation."
      keyFacts={[
        { value: "Daraja / Till", label: "Real Receipt Verification" },
        { value: "AES-256-GCM", label: "Encrypted Login Vault" },
        { value: "Not Linked", label: "Google/Apple Link Check" },
        { value: "Free", label: "Scammer Check Appeals" },
      ]}
      sections={[
        { id: "verified-receipts", label: "1. Server-Verified M-Pesa Receipts" },
        { id: "encrypted-vault", label: "2. AES-256 Vault & Reveal Logs" },
        { id: "dual-link-checks", label: "3. Dual-Link & Transfer Checks" },
        { id: "phishing-appeals", label: "4. Chat Filters & Staff Rules" },
        { id: "scammer-appeals", label: "5. Scammer Check & Free Appeals" },
      ]}
    >
      <section id="verified-receipts" className="scroll-mt-24 space-y-3">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          1. Server-Verified M-Pesa Receipts (No Screenshot-Based Confirmation)
        </h2>
        <p>
          Pasted Safaricom confirmation messages or edited screenshots never mark an order as paid on eFootballMarket. Eligible orders move to <strong>Escrow Funded</strong> only after our server-side payment gateway verifies:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>The genuine M-Pesa receipt code directly from Safaricom / UnifiedPay / Paywave payment webhooks or confirmation APIs.</li>
          <li>Exact KES shilling match against Buy Goods Till <strong>1572931</strong> and the locked listing order.</li>
          <li>One-time receipt uniqueness—blocking replay attacks where someone tries to reuse an older transaction code on a second order.</li>
        </ul>
      </section>

      <section id="encrypted-vault" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          2. AES-256-GCM Encrypted Login Vault &amp; Audit Logging
        </h2>
        <p>
          Sellers submit Konami ID or console logins inside the dedicated Order Room vault rather than public comments or unencrypted chat. Credentials are encrypted at rest with <strong>AES-256-GCM</strong> and unique initialization vectors before reaching the database.
        </p>
        <p>
          Every credential reveal by a buyer or moderator is timestamped in server logs, creating a clear timeline between delivery, inspection, and any reported discrepancy.
        </p>
      </section>

      <section id="dual-link-checks" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          3. Google Play / Apple Dual-Link &amp; 20% 7-Day Recovery Shield
        </h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Dual-Link Check:</strong> During your buyer inspection window, verify <em>Extras &rarr; Support &rarr; Link Data</em> shows both <strong>Google Play</strong> and <strong>Apple ID / Game Center</strong> are <strong>Not Linked</strong>. If either remains linked, tap <strong>Open Dispute</strong> immediately rather than releasing escrow. Your order room shows the deadline.
          </li>
          <li>
            <strong>7-Day 20% Recovery Reserve:</strong> Holding 20% of the seller&apos;s net proceeds for 7 full days post-confirmation deters post-sale account recalls and ensures funds stay frozen automatically if a recovery claim is opened inside that window.
          </li>
        </ul>
      </section>

      <section id="phishing-appeals" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          4. Order Chat Phishing Filters &amp; Staff Impersonation Warning
        </h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Automated Chat Filtering:</strong> Order Chat actively detects and blocks external URLs, phishing links, and off-platform phone payment lures before escrow settles.
          </li>
          <li>
            <strong>Zero-Secret Policy:</strong> Genuine eFootballMarket administrators will <strong>never</strong> ask for your M-Pesa PIN, Safaricom OTP, Konami password, or request payment to a personal mobile number instead of Buy Goods Till <strong>1572931</strong>.
          </li>
        </ul>
      </section>

      <section id="scammer-appeals" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          5. Moderated Scammer Check Records &amp; Free Recycled-Number Appeals
        </h2>
        <p>
          Before any report appears publicly on{" "}
          <Link href="/scammer-check" className="font-semibold text-sx-green-text underline">
            Scammer Check
          </Link>
          , moderators verify submitted M-Pesa receipts, chat exports, or order logs to prevent false or retaliatory listings.
        </p>
        <p>
          <strong>Free Removal &amp; Correction Appeals:</strong> Because Kenyan mobile carriers periodically recycle inactive <code>07...</code> and <code>01...</code> lines, anyone newly assigned a flagged phone number—or anyone who has settled a past dispute in full—can submit a <strong>100% free appeal</strong> to <strong>support@efootballmarket.co.ke</strong> with ownership or settlement proof for review and removal.
        </p>
      </section>
    </StandaloneDocLayout>
  );
}

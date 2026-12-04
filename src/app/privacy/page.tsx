import React from "react";
import { Metadata } from "next";
import { StandaloneDocLayout } from "@/components/legal/StandaloneDocLayout";
import { ArrowUpRight } from "lucide-react";

export const metadata: Metadata = {
  title: "Privacy & Cookie Policy (Kenya DPA 2019)",
  description:
    "Complete Privacy & Cookie Policy for eFootballMarket Kenya under the Kenya Data Protection Act, 2019: M-Pesa escrow records, AES-256-GCM vault encryption, Google Tag Manager (GTM-KSSS83QZ), Consent Mode v2, retention timelines, and ODPC rights.",
  alternates: { canonical: "https://www.efootballmarket.co.ke/privacy" },
};

export default function PrivacyPage() {
  return (
    <StandaloneDocLayout
      badge="Privacy & Cookies · Kenya DPA 2019"
      title="Privacy & Cookie Policy"
      subtitle="Full transparency on what personal information eFootballMarket Kenya collects, how M-Pesa records and temporary Order Vault credentials are protected with AES-256-GCM encryption, how Consent Mode v2 works, and your statutory rights under Kenyan law."
      keyFacts={[
        { value: "AES-256-GCM", label: "Order Vault Encryption" },
        { value: "Zero PINs", label: "Never See M-Pesa PIN" },
        { value: "Consent v2", label: "Ads Denied by Default" },
        { value: "Kenya DPA", label: "Act No. 24 of 2019" },
      ]}
      sections={[
        { id: "data-controller", label: "1. Data Controller Identity" },
        { id: "data-collected", label: "2. Data Collected & Lawful Bases" },
        { id: "never-collected", label: "3. What We Never Collect or Sell" },
        { id: "cookies-adsense", label: "4. Cookies, GTM & AdSense v2" },
        { id: "subprocessors-retention", label: "5. Sub-Processors & Retention" },
        { id: "subprocessors-rights", label: "6. Your Kenya DPA 2019 Rights" },
      ]}
    >
      <section id="data-controller" className="scroll-mt-24 space-y-3">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          1. Data Controller Identity &amp; Contact Details
        </h2>
        <p>
          Under the <strong>Kenya Data Protection Act, 2019 (Act No. 24 of 2019)</strong>, the data controller responsible for personal information processed through <strong>https://www.efootballmarket.co.ke</strong> is <strong>eFootballMarket Kenya</strong>, a sole proprietorship operated in Nairobi, Republic of Kenya by <strong>Brian Okibo</strong>.
        </p>
        <p>
          If you have any privacy question, wish to withdraw optional cookie consent, or want to exercise a data subject request, contact our Data &amp; Support Desk at <strong>support@efootballmarket.co.ke</strong> or reach our verified WhatsApp desk (Mon–Sun, 8:00 AM – 10:00 PM EAT).
        </p>
      </section>

      <section id="data-collected" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          2. Data We Collect &amp; Lawful Bases (Section 30)
        </h2>
        <p>
          We process only the minimum personal data strictly required to operate marketplace accounts, verify genuine M-Pesa escrow settlements, protect Order Rooms, and prevent trading fraud:
        </p>
        <ul className="list-disc pl-5 space-y-2.5">
          <li>
            <strong>Account &amp; Profile Details (Contract Performance):</strong> Username, email address, hashed authentication password (managed via Supabase Auth), user role, optional WhatsApp contact, and M-Pesa payout phone number used for seller withdrawals.
          </li>
          <li>
            <strong>EFM Seller Trust Check (Consent &amp; Legitimate Interest):</strong> When a seller optionally applies for Trust Check verification, we use their existing username and payout/WhatsApp phone number plus their submitted in-game display name, platform, and schedule note solely to coordinate a brief live ownership check.
          </li>
          <li>
            <strong>M-Pesa Escrow &amp; Tournament Ledgers (Contract &amp; Legal Obligation):</strong> Order ID, KES amount, Safaricom M-Pesa receipt reference, Buy Goods Till <strong>1572931</strong> settlement timestamps, held-balance release dates, and withdrawal approval logs.
          </li>
          <li>
            <strong>Order Vault Handover Credentials (Contract Performance):</strong> Temporary Konami ID or console logins entered by a seller inside an active Order Room are encrypted at rest using <strong>AES-256-GCM</strong> with per-record initialization vectors, and every reveal timestamp is logged for dispute auditing.
          </li>
          <li>
            <strong>Private Support Cases (Service Support):</strong> If you sign in and submit a case, we store its topic, summary, any reference you provide, verified linked order ID (if any), case status and desk response. The case is visible to your account and authorized support staff; it is not a public post. Do not include passwords, OTP codes, or M-Pesa PINs.
          </li>
          <li>
            <strong>Anti-Fraud &amp; Moderation Logs (Legitimate Interest):</strong> Rate-limiting records, Order Chat phishing filter flags, dispute screen recordings uploaded during claims, and evidence-backed <strong>Scammer Check</strong> records.
          </li>
        </ul>
      </section>

      <section id="never-collected" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          3. What We Never Collect, Request, or Sell
        </h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Zero M-Pesa PINs or Bank Passwords:</strong> STK Push prompts happen directly on Safaricom&apos;s SIM Toolkit / M-Pesa screen. eFootballMarket never asks for, transmits, or stores your M-Pesa PIN.
          </li>
          <li>
            <strong>Zero National ID Uploads for EFM Trust Check:</strong> Optional EFM Seller Trust Check applications never require national ID photos, passport scans, game passwords, or email OTP codes.
          </li>
          <li>
            <strong>Never Sold or Rented:</strong> We never sell, rent, or trade user phone numbers, emails, or transaction histories to third-party telemarketers or data brokers.
          </li>
        </ul>
      </section>

      <section id="cookies-adsense" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          4. Cookies, Google Tag Manager &amp; AdSense (Consent Mode v2)
        </h2>
        <ul className="list-disc pl-5 space-y-2.5">
          <li>
            <strong>Strictly Necessary Storage:</strong> Essential Supabase session cookies (<code>sb-*</code>) keep signed-in buyers and sellers authenticated across pages, while <code>efootball_cookie_consent</code> and <code>efm_theme_mode</code> in <code>localStorage</code> remember your privacy and Light/Dark theme preferences.
          </li>
          <li>
            <strong>Google Tag Manager (<code>GTM-KSSS83QZ</code>) &amp; Google AdSense (<code>ca-pub-5924764989915276</code>):</strong> On content-eligible informational routes (such as guides, editorial posts, and policy resources), third-party vendors including <strong>Google</strong> may use cookies to measure traffic or serve ads only when permitted by your consent preference.
          </li>
          <li>
            <strong>Default Denied Until Explicit Consent (Consent Mode v2):</strong> On initial page load, <code>analytics_storage</code>, <code>ad_storage</code>, <code>ad_user_data</code>, and <code>ad_personalization</code> are strictly set to <strong>denied</strong>. Clicking <strong>Essential Only</strong> keeps advertising and analytics storage disabled. You may opt out or manage personalized ads anytime via{" "}
            <a
              href="https://myadcenter.google.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sx-green-text font-semibold underline inline-flex items-center gap-0.5"
            >
              myadcenter.google.com
              <ArrowUpRight className="w-3 h-3" />
            </a>{" "}
            or{" "}
            <a
              href="https://www.aboutads.info/choices/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sx-green-text font-semibold underline inline-flex items-center gap-0.5"
            >
              aboutads.info/choices
              <ArrowUpRight className="w-3 h-3" />
            </a>
            .
          </li>
        </ul>
      </section>

      <section id="subprocessors-retention" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          5. Infrastructure Sub-Processors, Encryption &amp; Retention
        </h2>
        <p>
          To deliver reliable marketplace services, strictly scoped data flows over TLS 1.2+/1.3 encrypted channels to our core infrastructure partners: <strong>Supabase</strong> (PostgreSQL database &amp; session auth), <strong>Safaricom M-Pesa / UnifiedPay / Paywave</strong> (KES payment &amp; receipt verification), <strong>Resend</strong> (transactional email alerts), <strong>Vercel</strong> (application hosting), and <strong>Google LLC</strong> (Google account sign-in when you choose it; analytics and ad scripts require optional consent).
        </p>
        <p>
          <strong>Retention Schedule:</strong> Verified account deletion or anonymization requests are completed within <strong>30 days</strong> provided no open escrow order, unresolved recall claim, or active fraud investigation exists. Private support cases are deleted when the login account record is deleted; requests for anonymization are reviewed separately where case and financial records must be retained. Financial order and payment records follow their separate retention rules. Statutory M-Pesa escrow receipts, settlement ledgers, and payout records are retained for up to <strong>7 years</strong> to comply with Kenyan accounting, tax, and anti-fraud audit obligations.
        </p>
        <p>
          WhatsApp and email buttons open drafts outside this site. We do not create a private case from those drafts or know whether you sent them. If you send one, the receiving service may process it under its own terms and privacy policy.
        </p>
      </section>

      <section id="subprocessors-rights" className="scroll-mt-24 space-y-3 pt-6 border-t border-sx-border">
        <h2 className="text-lg sm:text-xl font-bold text-sx-ink font-display">
          6. Your Rights Under Kenya DPA 2019 &amp; ODPC Complaints
        </h2>
        <p>
          Under <strong>Sections 26 and 40 of the Kenya Data Protection Act, 2019</strong>, you hold the legal right to:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Request confirmation of and access to personal data we hold about you.</li>
          <li>Request correction of inaccurate, outdated, or misleading profile or Scammer Check records.</li>
          <li>Request deletion or anonymization of eligible account data and withdraw optional cookie consent at any time.</li>
          <li>Object to or restrict specific processing activities where lawful grounds permit.</li>
        </ul>
        <p>
          Submit requests to <strong>support@efootballmarket.co.ke</strong> from your registered email address. If you remain dissatisfied with our response, you have the right to lodge a formal complaint with Kenya&apos;s <strong>Office of the Data Protection Commissioner (www.odpc.go.ke)</strong>. eFootballMarket services are strictly intended for individuals aged <strong>18 years and older</strong>.
        </p>
      </section>
    </StandaloneDocLayout>
  );
}

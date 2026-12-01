export type PolicyIconName =
  | "scale"
  | "lock"
  | "receipt"
  | "shield-alert"
  | "shield-check"
  | "book-open"
  | "badge-check";

export interface SitePolicyItem {
  id: string;
  href: string;
  title: string;
  shortTitle: string;
  footerLabel: string;
  footerSummary: string;
  category: string;
  highlight: string;
  audience: string;
  summary: string;
  keyPoints: string[];
  icon: PolicyIconName;
}

export const SITE_POLICIES: SitePolicyItem[] = [
  {
    id: "terms",
    href: "/terms",
    title: "Terms of Service",
    shortTitle: "Terms of Service",
    footerLabel: "Terms",
    footerSummary: "18+ rules, Clean ID & Till 1572931 law",
    category: "Core Agreement",
    highlight: "Till 1572931 · Kenya Law",
    audience: "All Buyers & Sellers (18+)",
    summary:
      "Rules covering 18+ eligibility, Clean Konami ID handover, 12h seller delivery, the current buyer inspection window, tournaments, and Kenyan law.",
    keyPoints: [
      "Eligible marketplace checkout payments go strictly to Buy Goods Till 1572931 (KES 0 added buyer fee).",
      "Sellers have 12 hours after payment confirmation to deliver working logins and the email-change OTP.",
      "Buyers inspect permanent cards and Google/Apple Link Data during their order's displayed inspection window, then rebind my.konami.net.",
      "Off-platform WhatsApp, Facebook, or TikTok deals are outside escrow and are not covered.",
    ],
    icon: "scale",
  },
  {
    id: "privacy",
    href: "/privacy",
    title: "Privacy & Cookies",
    shortTitle: "Privacy & Cookies",
    footerLabel: "Privacy",
    footerSummary: "Kenya DPA 2019, AES-256 & Consent v2",
    category: "Kenya DPA 2019",
    highlight: "AES-256 · Consent v2",
    audience: "All Site Visitors",
    summary:
      "How personal data, M-Pesa settlement ledgers, AES-256-GCM encrypted Order Vault logins, and Consent Mode v2 cookies are handled.",
    keyPoints: [
      "Operated by eFootballMarket Kenya in compliance with the Kenya Data Protection Act, 2019 (Act No. 24 of 2019).",
      "Handover credentials inside the Order Room are encrypted at rest using AES-256-GCM; we never store M-Pesa PINs.",
      "Analytics and AdSense cookies default to denied (Consent Mode v2) until you choose Accept All.",
      "Request data access, correction, or deletion anytime via support@efootballmarket.co.ke.",
    ],
    icon: "lock",
  },
  {
    id: "pricing",
    href: "/pricing",
    title: "Pricing & Fees",
    shortTitle: "Pricing & Fees",
    footerLabel: "Pricing",
    footerSummary: "KES 0 buyer fee · live seller fee",
    category: "Fees & Payouts",
    highlight: "KES 0 Buyer · Live Seller Fee",
    audience: "Buyers & Sellers",
    summary:
      "Live shilling-for-shilling calculator: KES 0 added buyer fee, the current seller service fee, and 80/20 balance split.",
    keyPoints: [
      "Buyers pay strictly the listed or accepted offer price — zero booking fees or M-Pesa checkout markups.",
      "The seller service fee, minimum and cap are shown with a live calculator on the pricing page before checkout.",
      "80% of net seller proceeds credit on buyer confirmation; 20% stays held for 7 days against account recovery.",
      "Listing, relisting, countering offers, opening disputes, and support chat are always KES 0.",
    ],
    icon: "receipt",
  },
  {
    id: "dispute-policy",
    href: "/dispute-policy",
    title: "Refunds & Disputes",
    shortTitle: "Refunds & Disputes",
    footerLabel: "Disputes",
    footerSummary: "Buyer check, 7-day 20% hold & proof",
    category: "Buyer Protection",
    highlight: "Buyer Check · 7-Day Hold",
    audience: "Buyers & Moderators",
    summary:
      "When full M-Pesa refunds are approved, what screen-recording proof helps most, and how the 7-day 20% recovery hold freezes disputes.",
    keyPoints: [
      "Missed 12h delivery, still-linked Google/Apple accounts, or missing permanent Epics qualify for full refund review.",
      "Screen-record your first login (Title Screen -> Link Data -> Game Plan) for fast evidence review.",
      "Opening a dispute before release pauses seller payout; reporting a recall within 7 days freezes the held 20%.",
      "Approved M-Pesa refunds are reviewed and dispatched manually by our Nairobi operations desk.",
    ],
    icon: "shield-alert",
  },
  {
    id: "escrow-guarantee",
    href: "/escrow-guarantee",
    title: "Escrow & Fees",
    shortTitle: "Escrow & Fees",
    footerLabel: "Escrow",
    footerSummary: "4 order stages, video guide & fees",
    category: "4-Stage Walkthrough",
    highlight: "Video Guide · Fees",
    audience: "First-Time Traders",
    summary:
      "Interactive 5-step Konami ID walkthrough, Safaricom vs eFootballMarket money custody roles, and the complete squad + tournament fee schedule.",
    keyPoints: [
      "Includes the interactive 5-step animated Konami ID handover & Link Data verification guide.",
      "Explains Safaricom PLC's payment-processor role vs eFootballMarket's settlement account custody on Till 1572931.",
      "Breaks down Stage 1 (Pay) -> Stage 2 (12h Deliver) -> Stage 3 (Buyer Check) -> Stage 4 (Balance Credit / 7-Day Hold).",
      "Publishes full fee tiers for both marketplace squad orders and community 1v1 / cup tournaments.",
    ],
    icon: "shield-check",
  },
  {
    id: "seller-guidelines",
    href: "/seller/guidelines",
    title: "Seller Standards",
    shortTitle: "Seller Standards",
    footerLabel: "Seller Rules",
    footerSummary: "Unlinked Link Data, OVR & 12h OTP",
    category: "Seller Rules",
    highlight: "Not Linked · 12h OTP",
    audience: "Sellers",
    summary:
      "Mandatory Clean Konami ID preparation, permanent OVR screenshot guidelines, 12-hour OTP delivery rules, and manual M-Pesa withdrawal flow.",
    keyPoints: [
      "Confirm Google Play & Apple ID / Game Center both read Not Linked under Extras -> Support -> Link Data.",
      "Ensure at least 2 monthly Konami Data Transfers remain and remove temporary My League loan cards before screenshotting.",
      "Never release credentials from a WhatsApp screenshot — verify your Seller Dashboard shows Escrow Funded first.",
      "Request M-Pesa withdrawals from Seller Earnings once net balances credit (reviewed and processed manually).",
    ],
    icon: "book-open",
  },
  {
    id: "fraud-prevention",
    href: "/fraud-prevention",
    title: "Anti-Fraud Policy",
    shortTitle: "Anti-Fraud Policy",
    footerLabel: "Anti-Fraud",
    footerSummary: "Verified receipts & free appeals",
    category: "Account Defense",
    highlight: "Daraja · Free Appeals",
    audience: "All Traders",
    summary:
      "Server-verified M-Pesa receipt checks blocking fake SMS screenshots, Order Chat phishing filters, and free Scammer Check appeals.",
    keyPoints: [
      "Orders unlock only after real Safaricom Till 1572931 verification — pasted SMS texts never confirm escrow.",
      "Each M-Pesa receipt code is locked to a single order to block duplicate receipt replay attacks.",
      "Order Chat strips external phishing links and personal payment numbers before escrow is funded.",
      "Recycled Safaricom/Airtel number owners can appeal Scammer Check entries free via support@efootballmarket.co.ke.",
    ],
    icon: "badge-check",
  },
];

export function getPolicyById(id: string): SitePolicyItem | undefined {
  return SITE_POLICIES.find((p) => p.id === id);
}

export function getPolicyByPath(pathname?: string | null): SitePolicyItem | undefined {
  if (!pathname) return undefined;
  return SITE_POLICIES.find((p) => pathname === p.href || pathname.startsWith(`${p.href}/`));
}

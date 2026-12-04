import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Private Seller Trust Check | eFootballMarket",
  robots: { index: false, follow: false },
};

export default function SellerVerificationLayout({ children }: { children: React.ReactNode }) {
  return children;
}

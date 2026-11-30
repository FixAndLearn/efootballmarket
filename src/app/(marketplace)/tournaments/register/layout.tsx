import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Register for eFootball Tournament | eFootballMarket Kenya",
  description:
    "Lock in your slot for an open eFootball Kenya tournament or 1v1 match using M-Pesa STK Push or your eFootballMarket wallet balance.",
  alternates: { canonical: "https://www.efootballmarket.co.ke/tournaments/register" },
};

export default function RegisterTournamentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

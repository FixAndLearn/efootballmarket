import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Host eFootball Tournament or 1v1 Match Kenya",
  description:
    "Create an eFootball 1v1 wager match or 4–16 player knockout bracket in Kenya. Published prize pools, M-Pesa STK Push or wallet entries, and moderator score tracking.",
  alternates: { canonical: "https://www.efootballmarket.co.ke/tournaments/host" },
};

export default function HostTournamentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

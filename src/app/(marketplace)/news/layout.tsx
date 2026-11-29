import { Metadata } from "next";

export const metadata: Metadata = {
  title: "eFootball Intelligence, Guides & Scammer Alerts",
  description:
    "eFootball update explainers, player builds, marketplace safety guides, and scammer alerts. Listing prices are seller-set; editorial gameplay guides are not platform valuations.",
};

export default function NewsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}

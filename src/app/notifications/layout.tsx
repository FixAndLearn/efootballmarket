import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Private Notifications Center",
  description: "Review your private eFootballMarket account updates after signing in.",
  robots: { index: false, follow: false },
};

export default function NotificationsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}

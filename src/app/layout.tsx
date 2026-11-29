import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { CookieConsentBanner } from "@/components/common/CookieConsentBanner";
import { AdSenseScript } from "@/components/common/AdSenseScript";
import { GoogleTagRouteTracker } from "@/components/common/GoogleTagRouteTracker";
import { GoogleTagLoader } from "@/components/common/GoogleTagLoader";
import { SupportHubWidget } from "@/components/support/SupportHubWidget";
import { LiveNotificationManager } from "@/components/notifications/LiveNotificationManager";
import { SquadCompareTray } from "@/components/marketplace/SquadCompareTray";
import { GoogleProfileReminder } from "@/components/auth/GoogleProfileReminder";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-display",
  weight: ["600", "700"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["500", "600", "700"],
  display: "swap",
});

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://www.efootballmarket.co.ke";
const DEFAULT_ADSENSE_CLIENT_ID = "ca-pub-5924764989915276";
const DEFAULT_GTM_ID = "GTM-KSSS83QZ";

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FFFFFF" },
    { media: "(prefers-color-scheme: dark)", color: "#0E1014" },
  ],
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: {
    default: "eFootballMarket — eFootball Guides, Tactics & Squad Marketplace Kenya",
    template: "%s | eFootballMarket",
  },
  description:
    "Browse seller-listed eFootball squads, tactical guides and builds in Kenya. Seller badges cover identity checks and sale history—not game-account audits. Checkout protection applies to eligible orders.",
  keywords: [
    "eFootball guides Kenya",
    "eFootball player builds",
    "eFootball tactics Division 1",
    "buy eFootball account Kenya",
    "Konami ID transfer guide",
    "eFootballMarket",
  ],
  authors: [{ name: "eFootballMarket Editorial", url: APP_URL }],
  creator: "eFootballMarket",
  publisher: "eFootballMarket",
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/icon-48.png", sizes: "48x48", type: "image/png" },
      { url: "/icon-96.png", sizes: "96x96", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    shortcut: "/favicon.ico",
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  manifest: "/manifest.webmanifest",
  openGraph: {
    type: "website",
    locale: "en_KE",
    url: APP_URL,
    siteName: "eFootballMarket",
    title: "eFootballMarket — eFootball Guides, Tactics & Squad Marketplace Kenya",
    description:
      "Seller-listed eFootball squads, tactical guides and player builds in Kenya. Seller badges describe identity checks and sale history, not a pre-audit of the game account. Checkout protection applies to eligible orders.",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "eFootballMarket Kenya",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "eFootballMarket — eFootball Guides, Tactics & Squad Marketplace Kenya",
    description:
      "Seller-listed eFootball squads, tactical guides and player builds in Kenya. Seller badges describe identity checks and sale history, not a pre-audit of the game account. Checkout protection applies to eligible orders.",
    images: ["/opengraph-image"],
  },
  // Do NOT hardcode index/follow here. This metadata is inherited by every
  // route, including 404s: Next injects its own `noindex` when notFound()
  // fires, but this tag still rendered alongside it, so every not-found URL
  // served `noindex` AND `index, follow` at once, and crawlers resolve that
  // contradiction inconsistently. Omitting it from the root lets each route
  // state its own policy; Next's default already means "indexable".
  robots: {
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  verification: {
    google: [
      process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION ||
        "jArU_x-bgCj3AzwB_o8h7757C6udJVplNQuhkAiYPvQ",
      "googlee8e97a3f5a54db68",
    ],
  },
  other: {
    "google-adsense-account":
      process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID || DEFAULT_ADSENSE_CLIENT_ID,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const adsenseId =
    process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID || DEFAULT_ADSENSE_CLIENT_ID;
  const gtmId = process.env.NEXT_PUBLIC_GTM_ID || DEFAULT_GTM_ID;
  const gaId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  const rawSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseOrigin =
    rawSupabaseUrl.startsWith("https://") &&
    !rawSupabaseUrl.includes("placeholder")
      ? new URL(rawSupabaseUrl).origin
      : null;

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        {supabaseOrigin && (
          <>
            <link rel="preconnect" href={supabaseOrigin} crossOrigin="anonymous" />
            <link rel="dns-prefetch" href={supabaseOrigin} />
          </>
        )}
        {/* Zero-FOUC Theme Bootstrap */}
        <script
          id="efm-theme-init"
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var savedTheme = localStorage.getItem('efm_theme_mode');
                  if (savedTheme === 'dark' || savedTheme === 'light') {
                    document.documentElement.setAttribute('data-theme', savedTheme);
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
        {/* Consent defaults to denied; vendor scripts are only injected after opt-in. */}
        <script
          id="google-consent-mode"
          dangerouslySetInnerHTML={{
            __html: `
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              gtag('consent', 'default', {
                'analytics_storage': 'denied',
                'ad_storage': 'denied',
                'ad_user_data': 'denied',
                'ad_personalization': 'denied',
                'wait_for_update': 500
              });
            `,
          }}
        />
      </head>
      <body className="font-sans antialiased flex flex-col min-h-screen bg-sx-canvas text-sx-ink selection:bg-sx-green selection:text-white">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-sx-green focus:text-white focus:text-xs focus:font-bold focus:shadow-lg"
        >
          Skip to main content
        </a>
        <GoogleProfileReminder />
        <GoogleTagLoader gtmId={gtmId} gaId={gaId || ""} />
        <GoogleTagRouteTracker />
        <Header />
        <main id="main-content" className="flex-1 flex flex-col w-full min-w-0 max-w-full overflow-x-clip">
          {children}
        </main>
        <Footer />
        <MobileBottomNav />
        <CookieConsentBanner />
        <SquadCompareTray />
        <SupportHubWidget />
        <LiveNotificationManager />
        <AdSenseScript clientId={adsenseId} />
      </body>
    </html>
  );
}

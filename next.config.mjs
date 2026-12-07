/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  compiler: {
    removeConsole:
      process.env.NODE_ENV === 'production'
        ? { exclude: ['error', 'warn'] }
        : false,
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    dangerouslyAllowSVG: false,
    contentDispositionType: 'attachment',
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    deviceSizes: [360, 420, 640, 768, 1024, 1280],
    imageSizes: [64, 96, 160, 256, 384],
    minimumCacheTTL: 86400,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
    ],
  },
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  headers: async () => [
    {
      // HTML must never be served stale from a shared cache: the edge
      // revalidates against the origin on every request. Unhashed files under
      // /public also revalidate, which is correct for them. Static build
      // output keeps long-lived immutable caching via the override below.
      source: '/:path*',
      headers: [
        { key: 'X-DNS-Prefetch-Control', value: 'on' },
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=63072000; includeSubDomains; preload',
        },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        {
          key: 'Permissions-Policy',
          value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
        },
        {
          key: 'Cross-Origin-Opener-Policy',
          value: 'same-origin-allow-popups',
        },
        {
          key: 'Cache-Control',
          value: 'public, max-age=0, s-maxage=0, must-revalidate',
        },
      ],
    },
    {
      // Fingerprinted build output: safe to cache forever. Declared AFTER the
      // catch-all so this immutable directive is the one that applies.
      source: '/_next/static/:path*',
      headers: [
        {
          key: 'Cache-Control',
          value: 'public, max-age=31536000, immutable',
        },
      ],
    },
    {
      source: '/(admin|api|orders|pay|dashboard)/:path*',
      headers: [
        { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
        { key: 'Cache-Control', value: 'private, no-store, max-age=0' },
      ],
    },
  ],
  redirects: async () => [
    {
      source: '/app',
      destination: '/',
      permanent: true,
    },
    {
      source: '/mobile',
      destination: '/',
      permanent: true,
    },
    {
      source: '/marketplace',
      destination: '/browse',
      permanent: true,
    },
    {
      source: '/seller/orders/:id',
      destination: '/orders/:id',
      permanent: true,
    },
    {
      source: '/seller/orders',
      destination: '/dashboard/seller',
      permanent: true,
    },
    {
      source: '/seller/dashboard',
      destination: '/dashboard/seller',
      permanent: true,
    },
    {
      source: '/seller',
      destination: '/dashboard/seller',
      permanent: true,
    },
    {
      source: '/valuator',
      destination: '/seller/create-listing',
      permanent: true,
    },
  ],
};

export default nextConfig;

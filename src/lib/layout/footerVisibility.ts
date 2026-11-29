const FOOTER_EXACT_ROUTES = new Set([
  "/",
  "/browse",
  "/marketplace",
  "/tournaments",
  "/about",
  "/contact",
]);

const FOOTER_PREFIX_ROUTES = ["/news", "/blog"];

/**
 * Normalizes Next.js App Router pathnames across build-time static export (`"/"`)
 * and minimal-mode / Vercel ISR revalidation requests where Next.js 15's
 * internal `initURL` can preserve `"/index"` during server rendering.
 */
export function normalizeAppPathname(pathname?: string | null): string | null {
  if (!pathname) return null;
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (cleanPath === "" || cleanPath === "/index") return "/";
  return cleanPath;
}

/**
 * Show the compact legal footer only on primary public discovery, editorial,
 * and informational pages — hiding it on auth, dashboards, admin, checkout,
 * order rooms, forms, tools, listing details, and standalone policy docs where
 * it adds unnecessary vertical clutter.
 */
export function shouldShowFooter(pathname?: string | null): boolean {
  const cleanPath = normalizeAppPathname(pathname);
  if (!cleanPath) return false;
  if (FOOTER_EXACT_ROUTES.has(cleanPath)) return true;
  return FOOTER_PREFIX_ROUTES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
  );
}

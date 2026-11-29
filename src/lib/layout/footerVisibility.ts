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
 * Show the compact legal footer only on primary public discovery, editorial,
 * and informational pages — hiding it on auth, dashboards, admin, checkout,
 * order rooms, forms, tools, listing details, and standalone policy docs where
 * it adds unnecessary vertical clutter.
 */
export function shouldShowFooter(pathname?: string | null): boolean {
  if (!pathname) return false;
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (FOOTER_EXACT_ROUTES.has(cleanPath)) return true;
  return FOOTER_PREFIX_ROUTES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
  );
}

/**
 * Publication and sitemap timestamp helpers.
 * A public item must not appear before its creation/publication timestamp, and
 * future update timestamps are capped so public metadata never claims a future
 * modification date.
 */
export function isValidNewsIdentifier(value: unknown): value is string {
  return typeof value === "string" && value.length <= 350 &&
    (/^[a-z0-9][a-z0-9-]{0,349}$/.test(value) ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value));
}

/** Only local article assets or public image hosts configured for Next Image.
 * No SVG, data:, protocol-relative, foreign subdomains or credentials.
 */
export function isSafeNewsImageUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 900 || value !== value.trim()) return false;
  if (/^\/images\/[a-z0-9/_-]+\.(?:jpe?g|png|webp|avif)$/i.test(value) && !value.includes("..")) return true;
  try {
    const url = new URL(value);
    const pathname = decodeURIComponent(url.pathname);
    const rasterFile = /\.(?:jpe?g|png|webp|avif)$/i.test(pathname);
    return url.protocol === "https:" && !url.username && !url.password && !url.port &&
      !/[\\<>\u0000-\u001f]/.test(pathname) &&
      ((url.hostname === "images.unsplash.com" && /^\/photo-[a-z0-9-]+$/i.test(pathname)) ||
        (/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname) &&
          pathname.startsWith("/storage/v1/object/public/") && rasterFile));
  } catch { return false; }
}

/** Safe editorial links; do not let Markdown turn //evil into a Next Link or
 * javascript:/data: into a clickable action.
 */
export function safeNewsLink(value: unknown): { href: string; external: boolean } | null {
  if (typeof value !== "string" || value.length > 900 || value !== value.trim() ||
      /[\\<>\u0000-\u001f\u007f]/.test(value)) return null;
  if (value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\")) {
    try {
      const url = new URL(value, "https://www.efootballmarket.co.ke");
      if (url.origin === "https://www.efootballmarket.co.ke") return { href: value, external: false };
    } catch { return null; }
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !/^[a-z0-9.-]+$/i.test(url.hostname) || !/\.[a-z]{2,24}$/i.test(url.hostname) ||
        url.hostname.endsWith(".localhost")) return null;
    return { href: url.href, external: true };
  } catch { return null; }
}

export function isContentDateReached(
  createdAt: string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!createdAt) return false;
  const timestamp = Date.parse(createdAt);
  return Number.isFinite(timestamp) && timestamp <= now.getTime();
}

export function safeLastModified(
  value: string | null | undefined,
  now: Date = new Date()
): Date | undefined {
  if (!value) return undefined;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return undefined;
  return new Date(Math.min(timestamp, now.getTime()));
}

export function safeUpdatedAt(
  createdAt: string,
  updatedAt: string | null | undefined,
  now: Date = new Date()
): string {
  const safeDate =
    safeLastModified(updatedAt, now) ??
    safeLastModified(createdAt, now) ??
    new Date(now.getTime());
  return safeDate.toISOString();
}

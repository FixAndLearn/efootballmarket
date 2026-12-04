/** Evidence links are untrusted user input shown to staff. Never turn a
 * javascript:, data:, localhost, numeric IP, or embedded-credential URL into
 * a clickable link. These links are NOT fetched by the server.
 */
export function isSafeEvidenceUrl(input: unknown): input is string {
  if (typeof input !== "string" || input.length < 12 || input.length > 500 ||
      input !== input.trim() || /[\u0000-\u0020\u007f\\<>]/.test(input)) return false;
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash.length > 150) return false;
    const host = url.hostname.toLowerCase();
    // Hostnames must be public DNS names; block single-label hosts, private
    // networks (including IPv6), numeric hosts and local/test domains.
    const parts = host.split(".");
    if (parts.length < 2 || parts.some((part) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)) ||
        !/^[a-z]{2,24}$/.test(parts[parts.length - 1]) ||
        ["localhost", "local", "internal", "test", "invalid"].includes(parts[parts.length - 1])) return false;
    return true;
  } catch { return false; }
}

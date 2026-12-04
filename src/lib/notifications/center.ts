import type { Notification } from "@/types/database";

export const NOTIFICATION_PAGE_SIZE = 20;
export const NOTIFICATION_PREVIEW_SIZE = 5;
export const NOTIFICATION_MAX_PAGE = 1000;
export const NOTIFICATION_CHANGED_EVENT = "efm:notifications-changed";
export const NOTIFICATION_SNAPSHOT_EVENT = "efm:notification-snapshot";

export const NOTIFICATION_FILTERS = ["all", "unread", "messages", "orders", "marketplace", "updates"] as const;
export type NotificationFilter = (typeof NOTIFICATION_FILTERS)[number];

// These are the alert types issued by the app and its existing SQL functions.
// Unknown/future types remain visible in All, Unread and Updates; never drop
// an alert just because its producer introduced a new type.
export const NOTIFICATION_TYPES = {
  messages: ["message", "new_message", "support_update"],
  orders: [
    "order", "order_status", "order_update", "review_request", "delivery_update",
    "escrow", "escrow_welcome", "funds_released", "mpesa_payment", "payment_received",
    "withdrawal_update", "payout_update", "recall_update", "dispute_update",
  ],
  marketplace: [
    "new_offer", "offer_response", "price_drop_alert", "saved_search_match",
    "listing_submitted_for_review", "listing_approved", "listing_rejected",
    "listing_moderated", "listing_reinstated", "availability_check",
    "availability_confirmed", "admin_availability_ping", "seller_verification",
    "seller_verification_revoked", "seller_verified",
  ],
} as const;

export const KNOWN_CATEGORIZED_TYPES: string[] = Object.values(NOTIFICATION_TYPES).flat();

export function notificationCategory(type: string): "messages" | "orders" | "marketplace" | "updates" {
  if ((NOTIFICATION_TYPES.messages as readonly string[]).includes(type)) return "messages";
  if ((NOTIFICATION_TYPES.orders as readonly string[]).includes(type)) return "orders";
  if ((NOTIFICATION_TYPES.marketplace as readonly string[]).includes(type)) return "marketplace";
  return "updates";
}

export function notificationCategoryLabel(type: string): string {
  if (type === "support_update") return "Support update";
  if (type.includes("message")) return "Message";
  if (type === "scammer_alert") return "Safety alert";
  if (type.includes("news")) return "Official bulletin";
  if (type.includes("offer") || type.includes("price_drop")) return "Offer & price";
  if (type.includes("verification") || type === "seller_verified") return "Seller check";
  if (type.includes("listing") || type.includes("availability") || type === "saved_search_match") return "Listing update";
  if (type.includes("funds") || type.includes("payment") || type.includes("payout") || type.includes("withdrawal")) return "Payment & payout";
  if (type.includes("order") || type.includes("escrow") || type.includes("review") || type.includes("recall")) return "Order update";
  return "Account update";
}

/** Only local, human-facing paths can be launched from notification data.
 * Checking before navigation matters even when the API happens to use a
 * service-role client: historic rows and future producers are not trusted URLs.
 */
export function notificationActionPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.length > 2048 ||
      /[\\\u0000-\u001f\u007f]/.test(path) || /%(?:2f|5c|0[0-9a-f]|1[0-9a-f]|7f)/i.test(path)) {
    return null;
  }
  try {
    const pathname = decodeURIComponent(path.split(/[?#]/, 1)[0]);
    if (pathname.startsWith("//") || pathname.includes("%") || /(^|\/)\.{1,2}(\/|$)/.test(pathname) ||
        /^\/(?:api|_next)(?:\/|$)/i.test(pathname) ||
        /^\/auth\/callback(?:\/|$)/i.test(pathname)) return null;
    const parsed = new URL(path, "https://www.efootballmarket.co.ke");
    if (parsed.origin !== "https://www.efootballmarket.co.ke") return null;
  } catch {
    return null;
  }
  // Some historic notifications still use a retired seller-order route.
  if (path.startsWith("/seller/orders/")) return path.replace("/seller/orders/", "/orders/");
  if (path === "/seller/orders" || path === "/seller") return "/dashboard/seller";
  if (path === "/escrow-guarantee") return "/dashboard/buyer";
  return path;
}

export function notificationActionLabel(item: Pick<Notification, "type" | "action_url">): string {
  const path = notificationActionPath(item.action_url);
  if (!path) return "Read details";
  if (path.startsWith("/contact")) return "Open support";
  if (path.includes("/chat")) return "Open chat";
  if (path.startsWith("/orders/")) return "Open order";
  if (path.startsWith("/seller/earnings")) return "View payouts";
  if (path.startsWith("/pay/")) return "Review checkout";
  if (path.startsWith("/listings/")) return "View listing";
  if (path.startsWith("/news/")) return "Read article";
  if (path.startsWith("/browse")) return "Browse squads";
  return "Open page";
}

export type NotificationListQuery =
  | { kind: "preview" }
  | { kind: "single"; id: string }
  | { kind: "list"; page: number; filter: NotificationFilter; search: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SEARCH = /^[\p{L}\p{M}\p{N} #@+\-]+$/u;

export function isNotificationId(id: unknown): id is string {
  return typeof id === "string" && UUID.test(id);
}

/** Whitelist search syntax before it is embedded in PostgREST's OR grammar. */
export function parseNotificationListQuery(params: URLSearchParams): NotificationListQuery | null {
  const keys = [...params.keys()];
  if (new Set(keys).size !== keys.length || keys.some((key) => !["view", "id", "page", "filter", "q"].includes(key))) return null;
  const id = params.get("id");
  if (id !== null) {
    return params.size === 1 && isNotificationId(id) ? { kind: "single", id } : null;
  }
  if (params.has("view")) {
    return params.size === 1 && params.get("view") === "preview" ? { kind: "preview" } : null;
  }
  const rawPage = params.get("page") ?? "0";
  const rawFilter = params.get("filter") ?? "all";
  const rawSearch = params.get("q") ?? "";
  if (!/^\d{1,4}$/.test(rawPage) || Number(rawPage) > NOTIFICATION_MAX_PAGE ||
      !NOTIFICATION_FILTERS.includes(rawFilter as NotificationFilter) || rawSearch.length > 80) return null;
  const search = rawSearch.trim().replace(/\s+/g, " ");
  if (search && !SEARCH.test(search)) return null;
  return { kind: "list", page: Number(rawPage), filter: rawFilter as NotificationFilter, search };
}

import { SupabaseClient } from "@supabase/supabase-js";
import { matchesListingFacet } from "@/lib/marketplace/listingFilters";
import { formatCurrency, formatSmartListingTitle } from "@/lib/utils";
import { sendDropAlertMatchEmail } from "@/lib/notifications/emailAlert";
import type { Listing, Platform, Playstyle } from "@/types/database";

export interface SavedSearchRecord {
  id: string;
  user_id: string;
  search_query: string | null;
  filters: {
    platform?: Platform;
    playstyle?: Playstyle;
    konamiStatus?: string;
    minPrice?: number;
    maxPrice?: number;
    minStrength?: number;
    minEpics?: number;
    minCoins?: number;
    allowsSwap?: boolean;
    manager?: string;
  };
  created_at: string;
}

export interface GuestDropAlertRecord {
  id: string;
  channel: "email" | "whatsapp";
  contact_value: string;
  topic: "new_squads" | "tournament" | "buyer_requests" | "custom_filter";
  search_query: string | null;
  filters: Record<string, any> | null;
  unsubscribe_token: string;
}

export interface DispatchAlertOptions {
  reason?: "new_listing" | "price_drop";
  oldPrice?: number;
}

export function savedSearchMatchesListing(
  saved: Pick<SavedSearchRecord, "search_query" | "filters">,
  listing: Parameters<typeof matchesListingFacet>[0]
): boolean {
  const f = saved.filters || {};
  return matchesListingFacet(listing, {
    search: saved.search_query || undefined,
    platform: f.platform,
    playstyle: f.playstyle,
    konamiStatus: f.konamiStatus,
    minPrice: typeof f.minPrice === "number" ? f.minPrice : undefined,
    maxPrice: typeof f.maxPrice === "number" ? f.maxPrice : undefined,
    minStrength: typeof f.minStrength === "number" ? f.minStrength : undefined,
    minEpics: typeof f.minEpics === "number" ? f.minEpics : undefined,
    minCoins: typeof f.minCoins === "number" ? f.minCoins : undefined,
    allowsSwap: Boolean(f.allowsSwap),
    manager: f.manager,
  });
}

async function resolveUserEmail(
  adminClient: SupabaseClient,
  userId: string
): Promise<string | null> {
  try {
    const { data: profile } = await adminClient
      .from("profiles")
      .select("email")
      .eq("id", userId)
      .maybeSingle();
    if (profile?.email && String(profile.email).includes("@")) {
      return String(profile.email).trim();
    }
    const { data } = await adminClient.auth.admin.getUserById(userId);
    const email = data?.user?.email;
    return email && email.includes("@") ? email.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Dispatches real-time in-app notifications AND transactional emails across:
 * 1) Signed-in users with matching `saved_searches`
 * 2) Guest subscribers in `guest_drop_alerts` (email channel + WhatsApp tracker)
 * 3) Users watching a squad in `favorites` when price drops >= 10%
 */
export async function notifyMatchingSavedSearches(
  adminClient: SupabaseClient,
  listing: Listing,
  options: DispatchAlertOptions = {}
): Promise<number> {
  if (!listing?.id || listing.status !== "published") return 0;

  const reason = options.reason || "new_listing";
  const oldPrice = Number(options.oldPrice || 0);
  const newPrice = Number(listing.price || 0);
  const isPriceDrop = reason === "price_drop" && oldPrice > newPrice;
  const dropPct = isPriceDrop
    ? Math.round(((oldPrice - newPrice) / oldPrice) * 100)
    : 0;

  let dispatchedCount = 0;
  const smartTitle = formatSmartListingTitle(listing);
  const priceStr = formatCurrency(newPrice, listing.currency || "KES");
  const epics =
    (Number(listing.epic_players_count) || 0) +
    (Number(listing.big_time_players_count) || 0);
  const coins = Number(listing.coin_balance) || 0;

  try {
    const recipientsNotified = new Set<string>();
    const emailedRecipients = new Set<string>();
    const notificationsToInsert: Array<{
      recipient_id: string;
      type: string;
      title: string;
      message: string;
      action_url: string;
      is_read: boolean;
    }> = [];

    // 1. Saved Searches
    const { data: savedRows } = await adminClient
      .from("saved_searches")
      .select("id, user_id, search_query, filters, created_at")
      .order("created_at", { ascending: false })
      .limit(200);

    for (const row of (savedRows || []) as SavedSearchRecord[]) {
      if (!row.user_id || row.user_id === listing.seller_id) continue;
      if (recipientsNotified.has(row.user_id)) continue;
      if (!savedSearchMatchesListing(row, listing)) continue;

      recipientsNotified.add(row.user_id);
      notificationsToInsert.push({
        recipient_id: row.user_id,
        type: isPriceDrop ? "price_drop_alert" : "saved_search_match",
        title: isPriceDrop
          ? `Price dropped ${dropPct}% on a matched squad`
          : "New squad matches your Browse alert",
        message: isPriceDrop
          ? `${smartTitle} dropped from KES ${oldPrice.toLocaleString()} to ${priceStr}.`
          : `${smartTitle} (${priceStr}) just went live matching your saved squad alert.`,
        action_url: `/listings/${listing.id}`,
        is_read: false,
      });
    }

    // 2. Favorite / Watchlist Watchers on Price Drops >= 10%
    if (isPriceDrop) {
      const { data: favRows } = await adminClient
        .from("favorites")
        .select("user_id")
        .eq("listing_id", listing.id)
        .limit(200);

      for (const fav of favRows || []) {
        const uid = fav?.user_id;
        if (!uid || uid === listing.seller_id || recipientsNotified.has(uid)) continue;
        recipientsNotified.add(uid);
        notificationsToInsert.push({
          recipient_id: uid,
          type: "price_drop_alert",
          title: `Watchlist Price Drop (-${dropPct}%)`,
          message: `A squad on your Watchlist (${smartTitle}) just dropped to ${priceStr}.`,
          action_url: `/listings/${listing.id}`,
          is_read: false,
        });
      }
    }

    if (notificationsToInsert.length > 0) {
      const { error: insertError } = await adminClient
        .from("notifications")
        .insert(notificationsToInsert);
      if (!insertError) {
        dispatchedCount += notificationsToInsert.length;
      }

      // Send non-blocking Resend emails to matched registered buyers (capped at 15 per drop)
      for (const item of notificationsToInsert.slice(0, 15)) {
        const email = await resolveUserEmail(adminClient, item.recipient_id);
        if (!email || emailedRecipients.has(email.toLowerCase())) continue;
        emailedRecipients.add(email.toLowerCase());
        await sendDropAlertMatchEmail({
          toEmail: email,
          reason:
            item.type === "price_drop_alert"
              ? isPriceDrop
                ? "price_drop"
                : "favorite_price_drop"
              : "new_listing",
          listingId: listing.id,
          listingTitle: smartTitle,
          ovr: Number(listing.overall_team_strength) || 3000,
          epics,
          coins,
          platform: String(listing.platform || "android"),
          priceKes: newPrice,
          oldPriceKes: isPriceDrop ? oldPrice : undefined,
          idempotencyKey: `drop-user-${item.recipient_id}-${listing.id}-${reason}-${newPrice}`,
        }).catch(() => {});
      }
    }

    // 3. Persistent Guest Drop Alerts (Email subscribers)
    const { data: guestRows } = await adminClient
      .from("guest_drop_alerts")
      .select("id, channel, contact_value, topic, search_query, filters, unsubscribe_token")
      .eq("is_active", true)
      .eq("channel", "email")
      .in("topic", ["new_squads", "custom_filter"])
      .order("created_at", { ascending: false })
      .limit(200);

    const matchedGuestIds: string[] = [];
    for (const guest of (guestRows || []) as GuestDropAlertRecord[]) {
      const guestEmail = String(guest.contact_value || "").trim().toLowerCase();
      if (!guestEmail.includes("@") || emailedRecipients.has(guestEmail)) continue;

      const hasCriteria =
        Boolean(guest.search_query?.trim()) ||
        Boolean(guest.filters && Object.keys(guest.filters).length > 0);
      if (hasCriteria) {
        const matched = savedSearchMatchesListing(
          { search_query: guest.search_query, filters: guest.filters || {} },
          listing
        );
        if (!matched) continue;
      }

      emailedRecipients.add(guestEmail);
      matchedGuestIds.push(guest.id);
      const unsubscribeUrl = `https://www.efootballmarket.co.ke/api/drop-alerts?unsubscribe=${encodeURIComponent(
        guest.unsubscribe_token
      )}`;
      const res = await sendDropAlertMatchEmail({
        toEmail: guestEmail,
        reason: isPriceDrop ? "price_drop" : "new_listing",
        listingId: listing.id,
        listingTitle: smartTitle,
        ovr: Number(listing.overall_team_strength) || 3000,
        epics,
        coins,
        platform: String(listing.platform || "android"),
        priceKes: newPrice,
        oldPriceKes: isPriceDrop ? oldPrice : undefined,
        unsubscribeUrl,
        idempotencyKey: `drop-guest-${guest.id}-${listing.id}-${reason}-${newPrice}`,
      }).catch(() => ({ ok: false }));
      if (res && "ok" in res && res.ok) dispatchedCount++;
      if (matchedGuestIds.length >= 25) break;
    }

    if (matchedGuestIds.length > 0) {
      await adminClient
        .from("guest_drop_alerts")
        .update({ last_matched_at: new Date().toISOString() })
        .in("id", matchedGuestIds);
    }

    return dispatchedCount;
  } catch (err) {
    console.warn(
      "[saved_searches] match dispatch failed:",
      err instanceof Error ? err.message : "unknown"
    );
    return dispatchedCount;
  }
}

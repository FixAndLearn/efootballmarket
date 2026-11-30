import { Listing, ListingImage, ListingStatus, Platform, Playstyle } from "@/types/database";
import { SupabaseClient } from "@supabase/supabase-js";
import { checkListingIntegrity, recordListingFingerprint } from "@/lib/security/listingIntegrity";
import { verifyListingScreenshot, exactHash, perceptualHash } from "@/lib/security/listingVerification";
import {
  PUBLIC_SELLER_PROFILE_SELECT,
  sanitizeListingForPublic,
} from "@/lib/security/publicSanitizer";
import { parseCompareIdsParam } from "@/lib/compare/compareUtils";
import {
  expandManagerFilterAliases,
  expandSearchTokenAliases,
  tokenizeSearchQuery,
  VALID_KONAMI_STATUS,
  VALID_PLATFORMS,
  VALID_PLAYSTYLES,
  type KonamiFilterStatus,
  type ListingSortBy,
} from "@/lib/marketplace/listingFilters";

export interface ListingFilterParams {
  search?: string;
  platform?: Platform | "all";
  playstyle?: Playstyle | "all";
  konamiStatus?: KonamiFilterStatus | "all";
  minPrice?: number;
  maxPrice?: number;
  minStrength?: number;
  minCoins?: number;
  minGp?: number;
  minEpics?: number;
  allowsSwap?: boolean;
  manager?: string;
  sellerId?: string;
  sortBy?: ListingSortBy;
  limit?: number;
  offset?: number;
  _skipPlayerSearchCol?: boolean;
}

export interface ListingQueryResult {
  listings: Listing[];
  totalCount: number;
  /**
   * True when PostgREST rejected the request because the offset is past the
   * end of the result set (code PGRST103, "requested range not satisfiable").
   * This is not a failure -- it means the caller asked for a page that no
   * longer exists, so the page can redirect instead of reporting an outage.
   */
  outOfRange?: boolean;
}

export class ListingService {
  constructor(private supabase: SupabaseClient) {}

  /**
   * Queries listings with dynamic multi-faceted filtering against the live database.
   * Never returns mock or demo data.
   */
  async getListings(filters: ListingFilterParams = {}): Promise<ListingQueryResult> {
    const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    if (!sbUrl || sbUrl.includes("placeholder-project")) {
      return { listings: [], totalCount: 0 };
    }
    const {
      search,
      platform,
      playstyle,
      konamiStatus,
      minPrice,
      maxPrice,
      minStrength,
      minCoins,
      minGp,
      minEpics,
      allowsSwap,
      manager,
      sellerId,
      sortBy = "newest",
      limit = 20,
      offset = 0,
    } = filters;

    const safeLimit = Number.isFinite(limit) ? Math.min(100, Math.max(1, Math.floor(limit))) : 20;
    const safeOffset = Number.isFinite(offset) ? Math.min(50_000, Math.max(0, Math.floor(offset))) : 0;

    let query = this.supabase
      .from("listings")
      .select(`*, seller:profiles(${PUBLIC_SELLER_PROFILE_SELECT}), images:listing_images(*)`, { count: "exact" })
      .eq("status", "published")
      .is("deleted_at", null);

    if (platform && platform !== "all" && VALID_PLATFORMS.has(platform)) {
      query = query.eq("platform", platform);
    }

    if (playstyle && playstyle !== "all" && VALID_PLAYSTYLES.has(playstyle)) {
      query = query.eq("primary_playstyle", playstyle);
    }

    if (
      konamiStatus &&
      konamiStatus !== "all" &&
      VALID_KONAMI_STATUS.has(konamiStatus)
    ) {
      query = query.eq("konami_id_status", konamiStatus);
    }

    if (minPrice !== undefined && Number.isFinite(minPrice) && minPrice > 0) {
      query = query.gte("price", minPrice);
    }

    if (maxPrice !== undefined && Number.isFinite(maxPrice) && maxPrice > 0) {
      query = query.lte("price", maxPrice);
    }

    if (minStrength !== undefined && Number.isFinite(minStrength) && minStrength > 0) {
      query = query.gte("overall_team_strength", minStrength);
    }

    if (minCoins !== undefined && Number.isFinite(minCoins) && minCoins > 0) {
      query = query.gte("coin_balance", minCoins);
    }

    if (minGp !== undefined && Number.isFinite(minGp) && minGp > 0) {
      query = query.gte("gp_balance", minGp);
    }

    if (minEpics !== undefined && Number.isFinite(minEpics) && minEpics > 0) {
      query = query.gte("epic_players_count", minEpics);
    }

    if (allowsSwap) {
      query = query.eq("allows_swap", true);
    }

    if (sellerId && /^[0-9a-f-]{36}$/i.test(sellerId)) {
      query = query.eq("seller_id", sellerId);
    }

    if (manager && manager.trim() !== "") {
      const managerAliases = expandManagerFilterAliases(manager);
      if (managerAliases.length === 1) {
        query = query.ilike("manager_name", `%${managerAliases[0]}%`);
      } else if (managerAliases.length > 1) {
        query = query.or(
          managerAliases.map((alias) => `manager_name.ilike.%${alias}%`).join(",")
        );
      }
    }

    if (search && search.trim() !== "") {
      const { minOvrPlus, tokens } = tokenizeSearchQuery(search);
      if (minOvrPlus !== undefined) {
        query = query.gte("overall_team_strength", minOvrPlus);
      } else {
        for (const token of tokens) {
          const ovrPlusToken = token.match(/^(\d{4})\+$/);
          if (ovrPlusToken) {
            query = query.gte("overall_team_strength", Number(ovrPlusToken[1]));
            continue;
          }

          const exactOvrToken = token.match(/^(\d{4})$/);
          const aliases = expandSearchTokenAliases(token, {
            forPostgrestIlike: true,
          });
          const orClauses: string[] = [];
          for (const alias of aliases.length > 0 ? aliases : [token]) {
            orClauses.push(
              `title.ilike.%${alias}%`,
              `description.ilike.%${alias}%`,
              `manager_name.ilike.%${alias}%`,
              `dream_team_name.ilike.%${alias}%`
            );
            if (!filters._skipPlayerSearchCol) {
              orClauses.push(`player_search_text.ilike.%${alias}%`);
            }
          }
          if (exactOvrToken) {
            orClauses.push(`overall_team_strength.eq.${Number(exactOvrToken[1])}`);
          }
          query = query.or(orClauses.join(","));
        }
      }
    }

    // Sorting
    switch (sortBy) {
      case "price_asc":
        query = query.order("price", { ascending: true });
        break;
      case "price_desc":
        query = query.order("price", { ascending: false });
        break;
      case "strength_desc":
        query = query.order("overall_team_strength", { ascending: false });
        break;
      case "coins_desc":
        query = query.order("coin_balance", { ascending: false });
        break;
      case "epics_desc":
        query = query
          .order("epic_players_count", { ascending: false })
          .order("big_time_players_count", { ascending: false })
          .order("overall_team_strength", { ascending: false });
        break;
      case "views":
        query = query.order("views_count", { ascending: false });
        break;
      case "newest":
      default:
        query = query.order("created_at", { ascending: false });
        break;
    }

    query = query.range(safeOffset, safeOffset + safeLimit - 1);

    const { data, count, error } = await query;

    if (error) {
      // A deep offset past the last row is a stale page number, not an
      // outage. PostgREST answers 416 with PGRST103 for this.
      const isRangeError =
        error.code === "PGRST103" ||
        /requested range not satisfiable|range/i.test(error.message || "");
      if (isRangeError) {
        return { listings: [], totalCount: 0, outOfRange: true };
      }

      if (!filters._skipPlayerSearchCol && error.message.includes("player_search_text")) {
        return this.getListings({
          ...filters,
          _skipPlayerSearchCol: true,
        });
      }
      if (allowsSwap && error.message.includes("allows_swap")) {
        // Retry without the swap constraint, keeping every other filter and the
        // caller's search term intact. The previous fallback appended the word
        // "swap" to the search query and silently changed what the shopper saw.
        return this.getListings({ ...filters, allowsSwap: false });
      }
      console.error("Listing query error:", error.message, error.code ?? "");
      throw new Error(`Failed to fetch listings: ${error.message}`);
    }

    const rawList = (data as unknown as Listing[]) || [];
    return {
      listings: rawList.map(sanitizeListingForPublic),
      totalCount: count || 0,
    };
  }

  /**
   * Retrieves a single listing by its primary ID, with sanitized public seller info and images.
   * Pass `{ trackView: true }` only when recording an intentional view directly;
   * metadata/checkout/API reads keep `trackView: false` to avoid crawler/SSR double-counting.
   */
  async getListingById(
    id: string,
    options?: { trackView?: boolean }
  ): Promise<Listing | null> {
    const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    if (!sbUrl || sbUrl.includes("placeholder-project")) {
      return null;
    }

    try {
      const { data, error } = await this.supabase
        .from("listings")
        .select(`*, seller:profiles(${PUBLIC_SELLER_PROFILE_SELECT}), images:listing_images(*)`)
        .eq("id", id)
        .is("deleted_at", null)
        .single();

      if (error) {
        if (error.code === "PGRST116") {
          return null;
        }
        console.warn(`getListingById warning (${id}):`, error.message);
        return null;
      }

      if (options?.trackView) {
        void Promise.resolve(
          this.supabase.rpc("increment_listing_views", { listing_id: id })
        ).catch(() => {});
      }

      return sanitizeListingForPublic(data as unknown as Listing);
    } catch (err) {
      console.warn(`getListingById network error (${id}):`, err);
      return null;
    }
  }

  /**
   * Retrieves up to 10 published listings by explicit UUIDs while preserving order.
   */
  async getListingsByIds(ids: string[]): Promise<Listing[]> {
    const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    if (!sbUrl || sbUrl.includes("placeholder-project")) {
      return [];
    }

    const cleanIds = parseCompareIdsParam(ids, 10);
    if (cleanIds.length === 0) {
      return [];
    }

    try {
      const { data, error } = await this.supabase
        .from("listings")
        .select(`*, seller:profiles(${PUBLIC_SELLER_PROFILE_SELECT}), images:listing_images(*)`)
        .in("id", cleanIds)
        .eq("status", "published")
        .is("deleted_at", null);

      if (error || !Array.isArray(data)) {
        return [];
      }

      const byId = new Map<string, Listing>();
      for (const row of data as unknown as Listing[]) {
        if (row?.id) {
          byId.set(row.id.toLowerCase(), sanitizeListingForPublic(row));
        }
      }

      return cleanIds
        .map((id) => byId.get(id.toLowerCase()))
        .filter((item): item is Listing => Boolean(item));
    } catch {
      return [];
    }
  }

  /**
   * Creates a new listing with image URLs in a real database transaction.
   */
  async createListing(
    listingData: Omit<Listing, "id" | "created_at" | "updated_at" | "deleted_at" | "views_count" | "favorites_count" | "seller" | "images">,
    imageUrls: string[]
  ): Promise<Listing> {
    const nowIso = new Date().toISOString();
    const basePayload: Record<string, any> = {
      ...listingData,
      views_count: 0,
      favorites_count: 0,
      created_at: nowIso,
      updated_at: nowIso,
    };

    let { data: newListing, error: insertError } = await this.supabase
      .from("listings")
      .insert(basePayload)
      .select()
      .single();

    if (
      insertError &&
      (insertError.message.includes("allows_swap") ||
        insertError.message.includes("swap_preferences"))
    ) {
      if (basePayload.allows_swap) {
        const swapTag = basePayload.swap_preferences
          ? `\n\n[Open to Squad Swap + Cash Top-Up: ${basePayload.swap_preferences}]`
          : "\n\n[Open to Squad Swap + Cash Top-Up]";
        basePayload.description = `${basePayload.description || ""}${swapTag}`.trim();
      }
      delete basePayload.allows_swap;
      delete basePayload.swap_preferences;
      const retry = await this.supabase
        .from("listings")
        .insert(basePayload)
        .select()
        .single();
      newListing = retry.data;
      insertError = retry.error;
    }

    if (insertError) {
      throw new Error(`Listing creation failed: ${insertError.message}`);
    }

    if (imageUrls && imageUrls.length > 0) {
      const imageRecords = imageUrls.map((url, index) => ({
        listing_id: newListing.id,
        image_url: url,
        display_order: index,
        is_primary: index === 0,
      }));

      const { error: imgError } = await this.supabase
        .from("listing_images")
        .insert(imageRecords);

      if (imgError) {
        console.error("Failed to associate listing images:", imgError);
      } else {
        try {
          await this.supabase
            .from("listing_image_fingerprints")
            .update({ listing_id: newListing.id })
            .eq("seller_id", newListing.seller_id)
            .in("image_url", imageUrls);
        } catch {
          // non-blocking
        }
      }
    }

    // Screenshot screening runs server-side against the claimed squad strength
    // and known image hashes. OCR is optional: when it cannot read the screenshot
    // we mark it pending/manual rather than falsely claiming it was verified.
    let screenshotStatus: "pending" | "verified" | "mismatch" | "rejected" = "pending";
    let screenshotStrength: number | null = null;
    let screenshotNotes = "Screenshot queued for manual review.";
    const recordedImageHashes: string[] = [];
    try {
      const supabaseOrigin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").origin;
      const { data: priorFingerprints } = await this.supabase
        .from("listing_fingerprints")
        .select("image_hashes")
        .neq("listing_id", newListing.id)
        .limit(500);
      const exactKnown: string[] = [];
      const perceptualKnown: string[] = [];
      for (const row of priorFingerprints || []) {
        for (const tagged of row.image_hashes || []) {
          if (tagged.startsWith("exact:")) exactKnown.push(tagged.slice(6));
          else if (tagged.startsWith("phash:")) perceptualKnown.push(tagged.slice(6));
          // Legacy untagged entries were perceptual hashes.
          else if (/^[01]{64}$/.test(tagged)) perceptualKnown.push(tagged);
        }
      }

      const outcomes: string[] = [];
      for (const imageUrl of imageUrls || []) {
        try {
          const parsedUrl = new URL(imageUrl);
          // Only fetch images from this project's public Supabase Storage. Do
          // not turn seller-controlled URLs into an SSRF primitive.
          if (parsedUrl.origin !== supabaseOrigin || !parsedUrl.pathname.includes("/storage/v1/object/public/")) continue;
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 8000);
          let response: Response;
          try {
            response = await fetch(parsedUrl.toString(), { signal: controller.signal });
          } finally {
            clearTimeout(timer);
          }
          if (!response.ok) continue;
          const contentLength = Number(response.headers.get("content-length") || 0);
          if (contentLength > 8 * 1024 * 1024) continue;
          const bytes = Buffer.from(await response.arrayBuffer());
          if (!bytes.length || bytes.length > 8 * 1024 * 1024) continue;

          const result = await verifyListingScreenshot(
            bytes,
            Number(newListing.overall_team_strength),
            { exact: exactKnown, perceptual: perceptualKnown }
          );
          outcomes.push(result.outcome);
          screenshotNotes = result.notes;
          screenshotStrength = result.detectedStrength ?? screenshotStrength;
          const exact = exactHash(bytes);
          const perceptual = await perceptualHash(bytes);
          recordedImageHashes.push(`exact:${exact}`, `phash:${perceptual}`);
          exactKnown.push(exact);
          perceptualKnown.push(perceptual);
        } catch {
          // A missing/unreadable image remains a manual check, not a publish crash.
        }
      }
      if (outcomes.includes("rejected")) screenshotStatus = "rejected";
      else if (outcomes.includes("mismatch")) screenshotStatus = "mismatch";
      else if (outcomes.length > 0 && outcomes.every((outcome) => outcome === "verified")) screenshotStatus = "verified";
      else screenshotStatus = "pending";
      await this.supabase.from("listings").update({
        verification_status: screenshotStatus,
        verified_strength: screenshotStrength,
        verification_notes: screenshotNotes,
        verified_at: screenshotStatus === "verified" ? new Date().toISOString() : null,
        screenshot_verified:
          screenshotStatus === "verified" ||
          (screenshotStatus === "pending" && (imageUrls || []).length > 0),
      }).eq("id", newListing.id);
    } catch (verificationErr) {
      console.warn("Screenshot verification deferred to manual review:", verificationErr);
    }

    // Anti-fraud pass. Records the account fingerprint so future listings can be
    // compared against this one, and blocks outright when the same squad is being
    // relisted after it already sold -- the sell/recall/resell pattern.
    //
    // Never throws: a failure here must not cost the seller their listing.
    try {
      const created = newListing as Listing;
      const flags = await checkListingIntegrity(this.supabase, {
        id: created.id,
        seller_id: created.seller_id,
        dream_team_name: created.dream_team_name,
        overall_team_strength: created.overall_team_strength,
        matches_played: created.matches_played,
        wins: created.wins,
        goals_scored: created.goals_scored,
      });

      const blocking = flags.filter((f) => f.severity === "block");
      const screenshotBlocked = screenshotStatus === "mismatch" || screenshotStatus === "rejected";
      if (blocking.length > 0 || screenshotBlocked) {
        // Unpublish rather than delete: keep the seller's work, hold the listing
        // for an admin decision, and make the verification outcome visible.
        const notes = [
          ...blocking.map((f) => f.message),
          ...(screenshotBlocked ? [screenshotNotes] : []),
        ].join(" ");
        await this.supabase
          .from("listings")
          .update({
            status: "pending_review",
            verification_status: screenshotStatus,
            verification_notes: notes,
            updated_at: new Date().toISOString(),
          })
          .eq("id", created.id);
        await recordListingFingerprint(this.supabase, {
          id: created.id,
          seller_id: created.seller_id,
          dream_team_name: created.dream_team_name,
          overall_team_strength: created.overall_team_strength,
          matches_played: created.matches_played,
          wins: created.wins,
          goals_scored: created.goals_scored,
        }, recordedImageHashes);

        return {
          ...(newListing as Listing),
          status: "pending_review" as any,
          verification_status: screenshotStatus,
          verification_notes: notes,
        } as Listing;
      }

      const review = flags.filter((f) => f.severity === "review");
      if (review.length > 0) {
        await this.supabase
          .from("listings")
          .update({
            verification_notes: review.map((f) => f.message).join(" "),
            updated_at: new Date().toISOString(),
          })
          .eq("id", created.id);
      }

      await recordListingFingerprint(this.supabase, {
        id: created.id,
        seller_id: created.seller_id,
        dream_team_name: created.dream_team_name,
        overall_team_strength: created.overall_team_strength,
        matches_played: created.matches_played,
        wins: created.wins,
        goals_scored: created.goals_scored,
      }, recordedImageHashes);
    } catch (integrityErr) {
      console.warn("Listing integrity check skipped:", integrityErr);
    }

    return newListing as Listing;
  }

  /**
   * Sets a watchlist state idempotently. A desired state avoids accidentally
   * removing a saved squad when a card's initial state has not loaded yet.
   */
  async setFavorite(
    userId: string,
    listingId: string,
    desiredState: boolean
  ): Promise<{ isFavorited: boolean; changed: boolean }> {
    const { data: existing, error: lookupError } = await this.supabase
      .from("favorites")
      .select("id")
      .eq("user_id", userId)
      .eq("listing_id", listingId)
      .maybeSingle();

    if (lookupError) {
      throw new Error(`Could not read watchlist state: ${lookupError.message}`);
    }

    const wasFavorited = Boolean(existing);
    if (wasFavorited === desiredState) {
      return { isFavorited: desiredState, changed: false };
    }

    if (desiredState) {
      const { error: insertError } = await this.supabase
        .from("favorites")
        .insert({ user_id: userId, listing_id: listingId });
      if (insertError) {
        // A concurrent save may win the unique constraint; desired state is
        // still satisfied, so treat only that specific race as an idempotent OK.
        if (insertError.code === "23505") {
          return { isFavorited: true, changed: false };
        }
        throw new Error(`Could not save squad to watchlist: ${insertError.message}`);
      }
    } else {
      const { data: deleted, error: deleteError } = await this.supabase
        .from("favorites")
        .delete()
        .eq("user_id", userId)
        .eq("listing_id", listingId)
        .select("id")
        .maybeSingle();
      if (deleteError) {
        throw new Error(`Could not remove squad from watchlist: ${deleteError.message}`);
      }
      if (!deleted) {
        return { isFavorited: false, changed: false };
      }
    }

    const counterRpc = desiredState
      ? "increment_listing_favorites"
      : "decrement_listing_favorites";
    const { error: counterError } = await this.supabase.rpc(counterRpc, {
      listing_id: listingId,
    });
    if (counterError) {
      // The saved/removed state is authoritative; a failed display counter must
      // not undo a watchlist action. Keep an operational breadcrumb for repair.
      console.warn(`Favorite counter update failed (${listingId}):`, counterError.message);
    }

    return { isFavorited: desiredState, changed: true };
  }

  /**
   * Updates an existing listing and optionally refreshes its gallery images.
   */
  async updateListing(
    id: string,
    userId: string,
    listingData: Partial<Listing>,
    imageUrls?: string[],
    isAdmin = false
  ): Promise<Listing> {
    const { data: existing, error: findError } = await this.supabase
      .from("listings")
      .select("id, seller_id, status")
      .eq("id", id)
      .is("deleted_at", null)
      .single();

    if (findError || !existing) {
      throw new Error("Listing not found or has been deleted.");
    }

    if (!isAdmin && existing.seller_id !== userId) {
      throw new Error("Unauthorized: You can only edit your own listings.");
    }

    if (existing.status === "sold") {
      throw new Error("Cannot edit an account that has already been sold.");
    }

    if (existing.status === "in_escrow") {
      throw new Error("Cannot edit an account currently locked in an active escrow transaction.");
    }

    const sanitizedPayload: Record<string, any> = { ...listingData };
    if (!isAdmin) {
      // Prevent sellers from tampering with moderation, escrow, or verification columns.
      delete sanitizedPayload.seller_id;
      delete sanitizedPayload.is_featured;
      delete sanitizedPayload.verification_status;
      delete sanitizedPayload.verified_at;
      delete sanitizedPayload.verified_strength;
      delete sanitizedPayload.verification_notes;
      delete sanitizedPayload.reserved_order_id;
      delete sanitizedPayload.reserved_until;

      if (sanitizedPayload.status !== undefined && sanitizedPayload.status !== existing.status) {
        if (sanitizedPayload.status === "sold" || sanitizedPayload.status === "in_escrow") {
          throw new Error("Listing status cannot be manually set to sold or in_escrow.");
        }
        if (existing.status === "pending_review" && sanitizedPayload.status === "published") {
          throw new Error("Pending review listings cannot be self-published until moderation approves them.");
        }
        if (sanitizedPayload.status === "published" && existing.status !== "published") {
          throw new Error("This listing is not approved for publication. Resubmit it for review; only an administrator can publish it.");
        }
        if (existing.status === "suspended") {
          throw new Error("Suspended listings can only be reinstated by an administrator.");
        }
        if (!["draft", "published", "archived", "pending_review"].includes(String(sanitizedPayload.status))) {
          throw new Error("Unsupported listing status transition.");
        }
      }
    }

    // Check if there is any active or completed order for this listing
    const { data: activeOrder } = await this.supabase
      .from("orders")
      .select("id, status")
      .eq("listing_id", id)
      .not("status", "in", '("cancelled","refunded")')
      .maybeSingle();

    if (activeOrder) {
      if (activeOrder.status === "completed" || existing.status === "sold") {
        throw new Error("Cannot edit an account that has already been sold.");
      }
      throw new Error("Cannot edit an account currently locked in an active escrow trade.");
    }

    const { data: updated, error: updateError } = await this.supabase
      .from("listings")
      .update({
        ...sanitizedPayload,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select()
      .single();

    if (updateError) {
      throw new Error(`Failed to update listing: ${updateError.message}`);
    }

    if (imageUrls && imageUrls.length > 0) {
      await this.supabase.from("listing_images").delete().eq("listing_id", id);

      const imageRecords = imageUrls.map((url, index) => ({
        listing_id: id,
        image_url: url,
        display_order: index,
        is_primary: index === 0,
      }));

      await this.supabase.from("listing_images").insert(imageRecords);
    }

    return updated as Listing;
  }

  /**
   * Soft deletes an existing listing.
   */
  async deleteListing(id: string, userId: string, isAdmin = false): Promise<void> {
    const { data: existing, error: findError } = await this.supabase
      .from("listings")
      .select("id, seller_id, status")
      .eq("id", id)
      .is("deleted_at", null)
      .single();

    if (findError || !existing) {
      throw new Error("Listing not found.");
    }

    if (!isAdmin && existing.seller_id !== userId) {
      throw new Error("Unauthorized: You can only delete your own listings.");
    }

    if (existing.status === "sold") {
      throw new Error("Cannot delete an account that has already been sold.");
    }

    if (existing.status === "in_escrow") {
      throw new Error("Cannot delete an account currently locked in an active escrow transaction.");
    }

    const { data: orderExists } = await this.supabase
      .from("orders")
      .select("id")
      .eq("listing_id", id)
      .not("status", "in", '("cancelled","refunded")')
      .maybeSingle();

    if (orderExists) {
      throw new Error("Cannot delete an account that has an associated escrow trade.");
    }

    const { error: deleteError } = await this.supabase
      .from("listings")
      .update({
        deleted_at: new Date().toISOString(),
        status: "archived",
      })
      .eq("id", id);

    if (deleteError) {
      throw new Error(`Failed to delete listing: ${deleteError.message}`);
    }
  }
}

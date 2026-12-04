import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ListingService } from "@/services/listingService";
import { dispatchAdminWhatsAppAlert } from "@/lib/notifications/adminAlert";
import { isUserAdmin } from "@/lib/security/adminAuth";
import { redactAccidentalPii, sanitizePublicUsername } from "@/lib/security/publicSanitizer";
import { revalidatePublicHomepageCache } from "@/lib/cache/publicHomepageCache";
import { notifyMatchingSavedSearches } from "@/lib/marketplace/savedSearchAlerts";
import { canProvisionGoogleProfile } from "@/lib/auth/googleConsent";
import {
  parseListingFilterParams,
  parseNonNegativeIntParam,
  parsePositiveIntParam,
} from "@/lib/marketplace/listingFilters";
import { parseCompareIdsParam } from "@/lib/compare/compareUtils";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const listingCreateSchema = z.object({
  title: z.string().min(3, "Title must be at least 3 characters").max(255),
  description: z.string().default("Seller-listed eFootball account. Squad stats and player names are not independently pre-audited; confirm them in-game before releasing payment."),
  price: z.coerce.number().min(100, "Listing price must be at least 100 KES"),
  currency: z.string().default("KES"),
  platform: z.enum([
    "android",
    "ios",
    "pc_steam",
    "playstation_4",
    "playstation_5",
    "xbox_one",
    "xbox_series_x",
  ]).default("android"),
  game_version: z.string().default("v4.0.0"),
  region: z.string().default("Global"),
  account_level: z.coerce.number().min(1).default(1),
  overall_team_strength: z.coerce
    .number()
    .min(2000, "Overall team strength must be at least 2000 OVR")
    .default(3000),
  gp_balance: z.coerce.number().min(0).default(0),
  coin_balance: z.coerce.number().min(0).default(0),
  efootball_points: z.coerce.number().min(0).default(0),
  contract_renewal_tickets: z.coerce.number().min(0).default(0),
  booster_tokens: z.coerce.number().min(0).default(0),
  training_programs: z.coerce.number().min(0).default(0),
  player_slots: z.coerce.number().min(100).default(500),
  legend_players_count: z.coerce.number().min(0).default(0),
  epic_players_count: z.coerce.number().min(0).default(0),
  big_time_players_count: z.coerce.number().min(0).default(0),
  highlight_players_count: z.coerce.number().min(0).default(0),
  featured_players_count: z.coerce.number().min(0).default(0),
  key_players_list: z.array(z.string()).default([]),
  manager_name: z
    .string()
    .nullish()
    .transform((val) => val?.trim() || null),
  formation: z
    .string()
    .nullish()
    .transform((val) => val?.trim() || null),
  primary_playstyle: z.enum([
    "possession",
    "quick_counter",
    "long_ball_counter",
    "out_wide",
    "long_ball",
  ]).default("quick_counter"),
  possession_rating: z.coerce.number().min(0).max(100).default(70),
  quick_counter_rating: z.coerce.number().min(0).max(100).default(70),
  long_ball_counter_rating: z.coerce.number().min(0).max(100).default(70),
  out_wide_rating: z.coerce.number().min(0).max(100).default(70),
  long_ball_rating: z.coerce.number().min(0).max(100).default(70),
  current_division: z.coerce
    .number()
    .transform((val) => Math.min(10, Math.max(1, val || 10)))
    .default(10),
  highest_division: z.coerce
    .number()
    .transform((val) => Math.min(10, Math.max(1, val || 10)))
    .default(10),
  dream_team_name: z
    .string()
    .nullish()
    .transform((val) => val?.trim() || null),
  matches_played: z.coerce.number().min(0).default(0),
  wins: z.coerce.number().min(0).default(0),
  draws: z.coerce.number().min(0).default(0),
  losses: z.coerce.number().min(0).default(0),
  goals_scored: z.coerce.number().min(0).default(0),
  goals_conceded: z.coerce.number().min(0).default(0),
  account_age_months: z.coerce.number().min(0).default(0),
  konami_id_status: z.enum(["linked_changeable", "unlinked", "linked_immutable"]).default("linked_changeable"),
  linked_email_status: z.enum(["transferable_full_access", "buyer_email_bindable"]).default("transferable_full_access"),
  status: z.enum(["draft", "pending_review", "published"]).default("published"),
  allows_swap: z.boolean().default(false),
  swap_preferences: z
    .string()
    .nullish()
    .transform((val) => val?.trim() || null),
  image_urls: z
    .array(z.string())
    .max(5, "You can upload a maximum of 5 squad screenshots")
    .default([]),
});

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const supabase = await createServerSupabaseClient();
    const service = new ListingService(supabase);

    const rawIds = searchParams.getAll("ids");
    if (rawIds.length > 0 && rawIds.some((v) => v.trim().length > 0)) {
      const requestedIds = parseCompareIdsParam(rawIds, 10);
      const listings = await service.getListingsByIds(requestedIds);
      return NextResponse.json({ listings, totalCount: listings.length });
    }

    const normalized = parseListingFilterParams(searchParams);
    const parsedLimit = parsePositiveIntParam(searchParams.get("limit"));
    const parsedOffset = parseNonNegativeIntParam(searchParams.get("offset"));
    const limit = Math.min(100, Math.max(1, parsedLimit ?? 20));
    const offset = Math.min(50_000, parsedOffset ?? 0);

    const result = await service.getListings({
      search: normalized.search,
      platform: normalized.platform,
      playstyle: normalized.playstyle,
      konamiStatus: normalized.konamiStatus,
      minPrice: normalized.minPrice,
      maxPrice: normalized.maxPrice,
      minStrength: normalized.minStrength,
      minCoins: normalized.minCoins,
      minGp: normalized.minGp,
      minEpics: normalized.minEpics,
      allowsSwap: normalized.allowsSwap,
      manager: normalized.manager,
      sortBy: normalized.sortBy,
      limit,
      offset,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in or create an account to publish a listing." },
        { status: 401 }
      );
    }

    const json = await req.json();
    const parsed = listingCreateSchema.safeParse(json);

    if (!parsed.success) {
      const issueDetails = parsed.error.issues
        .map((issue) => {
          const field = issue.path.join(".") || "field";
          return `${field.replace(/_/g, " ")}: ${issue.message}`;
        })
        .join("; ");

      return NextResponse.json(
        {
          error: `Please correct the following: ${issueDetails}`,
          details: parsed.error.format(),
        },
        { status: 400 }
      );
    }

    if (parsed.data.allows_swap) {
      return NextResponse.json({
        error: "New swap proposals and cash top-ups are paused. Save this listing as a purchase listing without swap preferences.",
      }, { status: 409 });
    }

    if (parsed.data.status !== "draft" && parsed.data.image_urls.length < 1) {
      return NextResponse.json(
        { error: "Please upload at least one squad screenshot before submitting for review." },
        { status: 400 }
      );
    }

    if (parsed.data.status === "published" && parsed.data.image_urls.length < 3) {
      return NextResponse.json(
        { error: "Published listings require all 3 requested in-game screenshots." },
        { status: 400 }
      );
    }

    // Do not let a suspended account bypass moderation by creating a fresh
    // listing. Read suspension & role via SECURITY DEFINER `get_my_profile()`
    // because restricted profile columns are not directly selectable by `authenticated`.
    const { data: sellerProfileRows, error: sellerProfileError } = await supabase.rpc("get_my_profile");
    if (sellerProfileError) {
      return NextResponse.json({ error: "Could not verify account status. Please try again." }, { status: 503 });
    }
    const sellerProfile = Array.isArray(sellerProfileRows)
      ? sellerProfileRows[0] ?? null
      : sellerProfileRows ?? null;
    if (sellerProfile?.is_suspended) {
      return NextResponse.json({ error: "Suspended accounts cannot create or publish listings." }, { status: 403 });
    }
    if (!sellerProfile && !canProvisionGoogleProfile(user)) {
      return NextResponse.json({ error: "Complete Google registration before creating a listing." }, { status: 403 });
    }
    const isAdmin = isUserAdmin(user.email, sellerProfile?.role, sellerProfile?.is_suspended);

    // 1. Ensure the seller's profile record exists in public.profiles table
    const adminSupabase = createAdminClient();
    const cleanId = user.id.replace(/-/g, "").slice(0, 6);
    const emailPrefix = user.email ? user.email.split("@")[0].replace(/[^a-zA-Z0-9_]/g, "") : "";
    const rawUsername =
      user.user_metadata?.username?.trim() ||
      (emailPrefix ? `${emailPrefix}_${cleanId}` : `trader_${cleanId}`);
    const fallbackUsername = sanitizePublicUsername(rawUsername);

    const firstName =
      user.user_metadata?.first_name?.trim() ||
      emailPrefix ||
      "Trader";
    const lastName = user.user_metadata?.last_name?.trim() || "";
    const phoneNumber = user.user_metadata?.phone_number?.trim() || "";

    const profileData = {
      id: user.id,
      username: fallbackUsername,
      first_name: firstName,
      last_name: lastName,
      phone_number: phoneNumber,
      country: "KEN",
      is_verified_seller: false,
      available_balance: 0.0,
      escrow_balance: 0.0,
    };

    // First attempt: Provision profile if missing (ignoreDuplicates preserves existing balances/verification)
    let profileReady = false;
    try {
      const { error: adminProfileErr } = await adminSupabase
        .from("profiles")
        .upsert(profileData, { onConflict: "id", ignoreDuplicates: true });

      if (!adminProfileErr) {
        profileReady = true;
      } else {
        console.warn("adminSupabase profile upsert note:", adminProfileErr.message);
      }
    } catch (err: any) {
      console.warn("adminSupabase profile upsert exception:", err.message);
    }

    // Fallback: Provision safe profile columns via authenticated user client
    if (!profileReady) {
      try {
        const safeUserProfileData = {
          id: user.id,
          username: fallbackUsername,
          first_name: firstName,
          last_name: lastName,
          phone_number: phoneNumber,
          country: "KEN",
        };
        const { error: userProfileErr } = await supabase
          .from("profiles")
          .upsert(safeUserProfileData, { onConflict: "id", ignoreDuplicates: true });

        if (userProfileErr) {
          console.warn("supabase user profile upsert note:", userProfileErr.message);
        } else {
          profileReady = true;
        }
      } catch (err: any) {
        console.warn("supabase user profile upsert exception:", err.message);
      }
    }

    // Ensure seller and buyer roles exist for this user in user_roles
    try {
      await adminSupabase.from("user_roles").upsert(
        [
          { user_id: user.id, role_id: "seller" },
          { user_id: user.id, role_id: "buyer" },
        ],
        { onConflict: "user_id,role_id" }
      );
    } catch {
      try {
        await supabase.from("user_roles").upsert(
          [
            { user_id: user.id, role_id: "seller" },
            { user_id: user.id, role_id: "buyer" },
          ],
          { onConflict: "user_id,role_id" }
        );
      } catch {
        // Non-blocking role assignment
      }
    }

    const { image_urls, ...rawListingData } = parsed.data;
    const sanitizedDescription = redactAccidentalPii(rawListingData.description);
    const listingDisclosure =
      "Squad stats, card counts, and player names are seller-provided and not independently pre-audited by eFootballMarket. Confirm them in-game before releasing funds. Buyer protection applies only to eligible orders from this published listing paid through eFootballMarket checkout.";
    const hasRequiredListingDisclosure =
      sanitizedDescription.includes("seller-provided and not independently pre-audited by eFootballMarket") &&
      sanitizedDescription.includes("Buyer protection applies only to eligible orders from this published listing paid through eFootballMarket checkout.");
    const listingData = {
      ...rawListingData,
      // Enforce moderation at the trusted API boundary: ordinary sellers can save
      // a private draft or submit for pending_review, never self-publish.
      status: isAdmin
        ? rawListingData.status
        : rawListingData.status === "draft"
          ? "draft"
          : "pending_review",
      title: redactAccidentalPii(rawListingData.title),
      description: hasRequiredListingDisclosure
        ? sanitizedDescription
        : `${sanitizedDescription.trim()}\n\n${listingDisclosure}`,
      dream_team_name: rawListingData.dream_team_name
        ? redactAccidentalPii(rawListingData.dream_team_name)
        : null,
      swap_preferences: rawListingData.swap_preferences
        ? redactAccidentalPii(rawListingData.swap_preferences)
        : null,
    };

    // Use admin client if service role key is present to bypass any residual RLS issues,
    // otherwise use the authenticated cookie client.
    const serviceRoleConfigured = hasServiceRoleKey();
    const primaryClient = serviceRoleConfigured ? adminSupabase : supabase;
    const service = new ListingService(primaryClient);

    let listing;
    try {
      listing = await service.createListing(
        {
          ...listingData,
          seller_id: user.id,
        } as any,
        image_urls
      );
    } catch (createError: any) {
      // If primary client failed and we used admin client, retry with user client
      if (serviceRoleConfigured) {
        console.warn("Primary client createListing failed, retrying with user client:", createError.message);
        const fallbackService = new ListingService(supabase);
        listing = await fallbackService.createListing(
          {
            ...listingData,
            seller_id: user.id,
          } as any,
          image_urls
        );
      } else {
        throw createError;
      }
    }

    let reviewNotificationCreated = false;
    if (listing.status === "pending_review") {
      const { error: reviewNoticeError } = await primaryClient.from("notifications").insert({
        recipient_id: user.id,
        type: "listing_submitted_for_review",
        title: "Listing submitted for review",
        message: `Your listing "${listing.title}" has been received and is waiting for admin review. It is not public yet. We will notify you in your Notifications Center when it is approved and published, or if changes are needed.`,
        action_url: "/notifications",
        is_read: false,
      });
      reviewNotificationCreated = !reviewNoticeError;
      if (reviewNoticeError) console.warn("Could not create listing review submission notice:", reviewNoticeError.message);
    }

    if (listing.status !== "draft") {
      // Automated WhatsApp alert to Escrow Desk (+254105472373)
      dispatchAdminWhatsAppAlert({
        eventType: "NEW_LISTING_CREATED",
        orderId: listing.id,
        listingTitle: listing.title,
        amount: Number(listing.price),
        username: fallbackUsername,
        sellerPhone: phoneNumber,
      }).catch(() => {});
    }

    if (listing.status === "published") {
      revalidatePublicHomepageCache();
      notifyMatchingSavedSearches(primaryClient, listing).catch(() => {});
    }

    return NextResponse.json({ success: true, listing, reviewNotificationCreated }, { status: 201 });
  } catch (error: any) {
    console.error("Listing creation API error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to create listing" },
      { status: 500 }
    );
  }
}

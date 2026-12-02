import { isUserAdmin } from "@/lib/security/adminAuth";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ListingService } from "@/services/listingService";
import { revalidatePublicHomepageCache } from "@/lib/cache/publicHomepageCache";
import { notifyMatchingSavedSearches } from "@/lib/marketplace/savedSearchAlerts";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";

const listingUpdateSchema = z.object({
  title: z.string().min(3).max(255).optional(),
  description: z.string().optional(),
  price: z.coerce.number().min(100).optional(),
  currency: z.string().default("KES").optional(),
  platform: z.enum([
    "android",
    "ios",
    "pc_steam",
    "playstation_4",
    "playstation_5",
    "xbox_one",
    "xbox_series_x",
  ]).optional(),
  game_version: z.string().optional(),
  region: z.string().optional(),
  account_level: z.coerce.number().min(1).optional(),
  overall_team_strength: z.coerce.number().min(2000).optional(),
  gp_balance: z.coerce.number().min(0).optional(),
  coin_balance: z.coerce.number().min(0).optional(),
  efootball_points: z.coerce.number().min(0).optional(),
  contract_renewal_tickets: z.coerce.number().min(0).optional(),
  epic_players_count: z.coerce.number().min(0).optional(),
  big_time_players_count: z.coerce.number().min(0).optional(),
  highlight_players_count: z.coerce.number().min(0).optional(),
  featured_players_count: z.coerce.number().min(0).optional(),
  legend_players_count: z.coerce.number().min(0).optional(),
  key_players_list: z.array(z.string()).optional(),
  manager_name: z.string().nullish().transform((val) => val?.trim() || null).optional(),
  formation: z.string().nullish().transform((val) => val?.trim() || null).optional(),
  primary_playstyle: z.enum([
    "possession",
    "quick_counter",
    "long_ball_counter",
    "out_wide",
    "long_ball",
  ]).optional(),
  current_division: z.coerce.number().transform((val) => Math.min(10, Math.max(1, val || 10))).optional(),
  highest_division: z.coerce.number().transform((val) => Math.min(10, Math.max(1, val || 10))).optional(),
  konami_id_status: z.enum(["linked_changeable", "unlinked", "linked_immutable"]).optional(),
  linked_email_status: z.enum(["transferable_full_access", "buyer_email_bindable"]).optional(),
  status: z.enum(["draft", "pending_review", "published", "sold", "archived"]).optional(),
  allows_swap: z.boolean().optional(),
  swap_preferences: z
    .string()
    .nullish()
    .transform((val) => val?.trim() || null)
    .optional(),
  image_urls: z.array(z.string()).max(5).optional(),
});

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const supabase = await createServerSupabaseClient();
    const service = new ListingService(supabase);
    const listing = await service.getListingById((await params).id);

    if (!listing) {
      return NextResponse.json({ error: "Listing not found" }, { status: 404 });
    }

    return NextResponse.json({ listing });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized: Please log in" }, { status: 401 });
    }

    const json = await req.json();
    const parsed = listingUpdateSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid listing update payload", details: parsed.error.format() },
        { status: 400 }
      );
    }

    if (parsed.data.allows_swap === true) {
      return NextResponse.json({
        error: "New swap proposals and cash top-ups are paused. Remove the swap option before saving this listing.",
      }, { status: 409 });
    }

    const adminSupabase = createAdminClient();
    const primaryClient = hasServiceRoleKey() ? adminSupabase : supabase;

    // Check role & suspension via SECURITY DEFINER `get_my_profile()`
    const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
    const profile = Array.isArray(profileRows) ? profileRows[0] ?? null : profileRows ?? null;
    if (profileError || !profile) {
      return NextResponse.json({ error: "Could not verify account status." }, { status: 503 });
    }
    if (profile.is_suspended) {
      return NextResponse.json({ error: "Suspended accounts cannot edit or remove listings." }, { status: 403 });
    }
    const isAdmin = isUserAdmin(user.email, profile.role, profile.is_suspended);

    const { image_urls, ...listingData } = parsed.data;
    const service = new ListingService(primaryClient);
    const listingId = (await params).id;

    let previousStatus: string | null = null;
    let previousPrice: number | null = null;
    const { data: beforeRow } = await primaryClient
      .from("listings")
      .select("status, price")
      .eq("id", listingId)
      .maybeSingle();
    previousStatus = beforeRow?.status ?? null;
    previousPrice = beforeRow?.price !== undefined && beforeRow?.price !== null
      ? Number(beforeRow.price)
      : null;

    const effectiveStatus = listingData.status ?? previousStatus ?? "draft";
    if (effectiveStatus !== "draft") {
      if (Array.isArray(image_urls) && image_urls.length === 0) {
        return NextResponse.json(
          { error: "Please keep at least one squad screenshot before submitting or publishing." },
          { status: 400 }
        );
      }
      if (image_urls === undefined && listingData.status !== undefined && previousStatus === "draft") {
        const { count: existingImgCount } = await primaryClient
          .from("listing_images")
          .select("id", { count: "exact", head: true })
          .eq("listing_id", listingId);
        if (!existingImgCount || existingImgCount === 0) {
          return NextResponse.json(
            { error: "Please upload at least one squad screenshot before submitting for review." },
            { status: 400 }
          );
        }
      }
    }

    const updated = await service.updateListing(
      listingId,
      user.id,
      listingData,
      image_urls,
      isAdmin
    );

    const becamePublished =
      isAdmin &&
      updated.status === "published" &&
      previousStatus !== null &&
      previousStatus !== "published";

    const droppedSignificantly =
      updated.status === "published" &&
      previousStatus === "published" &&
      previousPrice !== null &&
      previousPrice > 0 &&
      Number(updated.price) < previousPrice &&
      (previousPrice - Number(updated.price)) / previousPrice >= 0.1;

    if (becamePublished) {
      await notifyMatchingSavedSearches(adminSupabase, updated, {
        reason: "new_listing",
      }).catch((notifyErr) =>
        console.warn("Saved search alert notification failed:", notifyErr)
      );
    } else if (droppedSignificantly && previousPrice !== null) {
      await notifyMatchingSavedSearches(adminSupabase, updated, {
        reason: "price_drop",
        oldPrice: previousPrice,
      }).catch((notifyErr) =>
        console.warn("Price drop alert notification failed:", notifyErr)
      );
    }

    // The sitemap only lists status='published' rows, but it is cached. Without
    // this, a squad archived a minute ago keeps being advertised to search
    // engines until the window expires. Cheap and exact: only rebuild when the
    // status actually moved.
    if (listingData.status !== undefined) {
      revalidatePath("/sitemap.xml");
    }
    revalidatePublicHomepageCache();

    return NextResponse.json({
      success: true,
      message: "Listing updated successfully",
      listing: updated,
    });
  } catch (error: any) {
    console.error("Listing update error:", error);
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized: Please log in" }, { status: 401 });
    }

    const adminSupabase = createAdminClient();
    const primaryClient = hasServiceRoleKey() ? adminSupabase : supabase;

    const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
    const profile = Array.isArray(profileRows) ? profileRows[0] ?? null : profileRows ?? null;
    if (profileError || !profile) {
      return NextResponse.json({ error: "Could not verify account status." }, { status: 503 });
    }
    if (profile.is_suspended) {
      return NextResponse.json({ error: "Suspended accounts cannot edit or remove listings." }, { status: 403 });
    }
    const isAdmin = isUserAdmin(user.email, profile.role, profile.is_suspended);

    const service = new ListingService(primaryClient);
    await service.deleteListing((await params).id, user.id, isAdmin);

    // deleteListing sets deleted_at; the sitemap filters those out.
    revalidatePath("/sitemap.xml");
    revalidatePublicHomepageCache();

    return NextResponse.json({
      success: true,
      message: "Listing deleted successfully",
    });
  } catch (error: any) {
    console.error("Listing delete error:", error);
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
}

import { isUserAdmin } from "@/lib/security/adminAuth";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const supabase = createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminSupabase = createAdminClient();
    const primaryClient = hasServiceRoleKey() ? adminSupabase : supabase;

    const { data: callerProfile } = await primaryClient
      .from("profiles")
      .select("role, is_suspended")
      .eq("id", user.id)
      .single();

    if (!isUserAdmin(user.email, callerProfile?.role, callerProfile?.is_suspended)) {
      return NextResponse.json({ error: "Forbidden: Admin access required." }, { status: 403 });
    }

    const { data: listings, error } = await primaryClient
      .from("listings")
      .select("*, seller:profiles(id, username, phone_number, is_verified_seller, is_suspended)")
      .order("created_at", { ascending: false });

    if (error) throw error;

    return NextResponse.json({ listings: listings || [] });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

const listingActionSchema = z.object({
  listingId: z.string().min(1, "Listing ID required"),
  action: z.enum(["take_down", "reinstate", "delete"]),
  reason: z.string().optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const supabase = createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminSupabase = createAdminClient();
    const primaryClient = hasServiceRoleKey() ? adminSupabase : supabase;

    const { data: callerProfile } = await primaryClient
      .from("profiles")
      .select("role, is_suspended")
      .eq("id", user.id)
      .single();

    if (!isUserAdmin(user.email, callerProfile?.role, callerProfile?.is_suspended)) {
      return NextResponse.json({ error: "Forbidden: Admin access required." }, { status: 403 });
    }

    const json = await req.json();
    const parsed = listingActionSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payload", details: parsed.error.format() }, { status: 400 });
    }

    const { listingId, action, reason } = parsed.data;

    // Get listing details
    const { data: listing } = await primaryClient
      .from("listings")
      .select("id, title, seller_id, status")
      .eq("id", listingId)
      .single();

    if (!listing) {
      return NextResponse.json({ error: "Listing not found" }, { status: 404 });
    }

    if (action === "take_down" || action === "delete") {
      if (listing.status === "in_escrow" || listing.status === "sold") {
        return NextResponse.json(
          { error: `Cannot modify a listing that is currently ${listing.status}. Resolve the escrow order first.` },
          { status: 409 }
        );
      }

      const { data: activeOrder } = await primaryClient
        .from("orders")
        .select("id, status")
        .eq("listing_id", listingId)
        .not("status", "in", '("cancelled","refunded")')
        .maybeSingle();

      if (activeOrder) {
        return NextResponse.json(
          { error: "Cannot moderate or delete a listing with an active or completed escrow order." },
          { status: 409 }
        );
      }
    }

    if (action === "take_down") {
      const { error: updErr } = await primaryClient
        .from("listings")
        .update({ status: "suspended", updated_at: new Date().toISOString() })
        .eq("id", listingId);
      if (updErr) throw updErr;

      revalidatePath("/sitemap.xml");

      // Alert the seller
      await primaryClient.from("notifications").insert({
        recipient_id: listing.seller_id,
        type: "listing_moderated",
        title: "Listing Brought Down by Administration",
        message:
          reason ||
          `Your squad listing "${listing.title}" was brought down for non-conformance with platform rules. Please review guidelines.`,
        action_url: "/seller/guidelines",
        is_read: false,
      });

      return NextResponse.json({ success: true, message: "Listing brought down and seller alerted." });
    }

    if (action === "reinstate") {
      if (listing.status === "in_escrow" || listing.status === "sold") {
        return NextResponse.json(
          { error: `Listing is ${listing.status} and cannot be reinstated to published.` },
          { status: 409 }
        );
      }

      const { error: updErr } = await primaryClient
        .from("listings")
        .update({ status: "published", updated_at: new Date().toISOString() })
        .eq("id", listingId);
      if (updErr) throw updErr;

      revalidatePath("/sitemap.xml");

      await primaryClient.from("notifications").insert({
        recipient_id: listing.seller_id,
        type: "listing_reinstated",
        title: "Listing Restored to Marketplace",
        message: `Your squad listing "${listing.title}" has been approved and reinstated to the active browse catalog.`,
        action_url: `/listings/${listing.id}`,
        is_read: false,
      });

      return NextResponse.json({ success: true, message: "Listing reinstated to active catalog." });
    }

    if (action === "delete") {
      const { error: delErr } = await primaryClient
        .from("listings")
        .update({ deleted_at: new Date().toISOString(), status: "archived", updated_at: new Date().toISOString() })
        .eq("id", listingId);
      if (delErr) throw delErr;

      revalidatePath("/sitemap.xml");

      return NextResponse.json({ success: true, message: "Listing deleted." });
    }

    return NextResponse.json({ error: "Unhandled action" }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

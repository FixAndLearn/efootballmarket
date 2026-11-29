import { isUserAdmin } from "@/lib/security/adminAuth";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { revalidatePublicHomepageCache } from "@/lib/cache/publicHomepageCache";
import { sendSellerListingReviewEmail } from "@/lib/notifications/emailAlert";
import { notifyMatchingSavedSearches } from "@/lib/marketplace/savedSearchAlerts";
import { z } from "zod";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminSupabase = createAdminClient();
    const primaryClient = hasServiceRoleKey() ? adminSupabase : supabase;

    const { data: callerProfile, error: callerProfileError } = await primaryClient
      .from("profiles")
      .select("role, is_suspended")
      .eq("id", user.id)
      .single();

    if (callerProfileError || !callerProfile || !isUserAdmin(user.email, callerProfile.role, callerProfile.is_suspended)) {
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
  listingId: z.string().uuid("Listing ID must be a valid UUID"),
  action: z.enum(["take_down", "reinstate", "delete", "approve", "reject"]),
  reason: z.string().trim().max(1000).optional(),
}).superRefine((value, context) => {
  if (value.action === "reject" && (!value.reason || value.reason.length < 10)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["reason"],
      message: "Give the seller a clear rejection reason (at least 10 characters).",
    });
  }
});

export async function PATCH(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminSupabase = createAdminClient();
    const primaryClient = hasServiceRoleKey() ? adminSupabase : supabase;

    const { data: callerProfile, error: callerProfileError } = await primaryClient
      .from("profiles")
      .select("role, is_suspended")
      .eq("id", user.id)
      .single();

    if (callerProfileError || !callerProfile || !isUserAdmin(user.email, callerProfile.role, callerProfile.is_suspended)) {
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
    if (action === "take_down" && !["published", "active"].includes(listing.status)) {
      return NextResponse.json({ error: "Only a live listing can be taken down." }, { status: 409 });
    }
    if (action === "reinstate" && !["archived", "suspended"].includes(listing.status)) {
      return NextResponse.json({ error: "Only an archived or suspended listing can be reinstated." }, { status: 409 });
    }

    if (action === "approve" || action === "reject") {
      if (listing.status !== "pending_review") {
        return NextResponse.json({ error: "Only listings awaiting review can be approved or rejected." }, { status: 409 });
      }

      const decision = action === "approve" ? "approved" : "rejected";
      const nextStatus = action === "approve" ? "published" : "archived";
      const reasonText = reason?.trim() || "";
      const { data: changed, error: decisionError } = await primaryClient
        .from("listings")
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq("id", listingId)
        .eq("status", "pending_review")
        .is("deleted_at", null)
        .select("id")
        .maybeSingle();

      if (decisionError) {
        console.error("Listing review decision failed:", decisionError.message);
        return NextResponse.json({ error: "Could not save the listing review decision." }, { status: 500 });
      }
      if (!changed) {
        return NextResponse.json({ error: "The listing changed before this decision was saved. Refresh and review it again." }, { status: 409 });
      }

      revalidatePath("/browse");
      revalidatePublicHomepageCache();
      revalidatePath(`/listings/${listingId}`);
      revalidatePath("/sitemap.xml");

      if (nextStatus === "published") {
        void Promise.resolve(
          primaryClient
            .from("listings")
            .select("*")
            .eq("id", listingId)
            .maybeSingle()
        )
          .then(({ data: fullListing }) => {
            if (fullListing) {
              return notifyMatchingSavedSearches(primaryClient, fullListing as any);
            }
            return 0;
          })
          .catch(() => {});
      }

      const { data: seller, error: sellerError } = await primaryClient
        .from("profiles")
        .select("id, username, first_name, email, phone_number")
        .eq("id", listing.seller_id)
        .maybeSingle();
      if (sellerError) console.warn("Listing review seller lookup failed:", sellerError.message);

      const sellerName = seller?.first_name || seller?.username || "Seller";
      const editUrl = `https://www.efootballmarket.co.ke/seller/edit-listing/${listingId}`;
      const listingUrl = `https://www.efootballmarket.co.ke/listings/${listingId}`;
      const notificationTitle = decision === "approved"
        ? "Your listing is approved and live"
        : "Your listing needs changes before it can go live";
      const notificationMessage = decision === "approved"
        ? `Your listing "${listing.title}" was approved and is now published in the marketplace.`
        : `Your listing "${listing.title}" was not approved. Reason: ${reasonText} You can correct it and submit it for review again.`;
      const { error: notificationError } = await primaryClient.from("notifications").insert({
        recipient_id: listing.seller_id,
        type: decision === "approved" ? "listing_approved" : "listing_rejected",
        title: notificationTitle,
        message: notificationMessage,
        action_url: decision === "approved" ? listingUrl : editUrl,
        is_read: false,
      });
      const notificationSent = !notificationError;
      if (notificationError) console.error("Listing review in-app notification failed:", notificationError.message);

      const whatsappMessage = decision === "rejected"
        ? `Hello @${seller?.username || "Seller"}, this is eFootballMarket Admin about your listing "${listing.title}". It was not approved for the marketplace. Reason: ${reasonText} Please update the listing and resubmit it here: ${editUrl}`
        : "";

      let sellerEmail = typeof seller?.email === "string" ? seller.email.trim() : "";
      if (!sellerEmail && hasServiceRoleKey()) {
        try {
          const { data: authUser } = await adminSupabase.auth.admin.getUserById(listing.seller_id);
          sellerEmail = authUser.user?.email || "";
        } catch (authLookupError) {
          console.warn("Listing review auth email lookup failed:", authLookupError instanceof Error ? authLookupError.message : "unknown error");
        }
      }

      let emailSent = false;
      if (sellerEmail) {
        try {
          const emailResult = await sendSellerListingReviewEmail({
            sellerEmail,
            sellerName,
            listingTitle: listing.title,
            listingId,
            decision,
            reason: decision === "rejected" ? reasonText : undefined,
            idempotencyKey: `listing-review-${listingId}-${decision}-${Date.now()}`,
          });
          emailSent = emailResult.success;
          if (!emailResult.success) console.warn("Listing review email was not sent:", emailResult.error);
        } catch (emailError) {
          console.warn("Listing review email failed:", emailError instanceof Error ? emailError.message : "unknown error");
        }
      }

      return NextResponse.json({
        success: true,
        status: nextStatus,
        notificationSent,
        emailSent,
        whatsappMessage,
        message: decision === "approved"
          ? "Listing approved and published. Seller notification and email were attempted."
          : "Listing rejected with a reason. Seller notification and email were attempted.",
      });
    }

    const updateListing = async (changes: any) => {
      const { data, error } = await primaryClient
        .from("listings")
        .update(changes)
        .eq("id", listingId)
        .select("id")
        .maybeSingle();
      if (error) {
        console.error("Admin listing update failed:", error.message);
        return NextResponse.json({ error: "The listing update could not be saved." }, { status: 500 });
      }
      if (!data) return NextResponse.json({ error: "Listing not found." }, { status: 404 });
      return null;
    };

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
      const updateError = await updateListing({
        status: "suspended",
        updated_at: new Date().toISOString(),
      });
      if (updateError) return updateError;
      revalidatePath("/browse");
      revalidatePublicHomepageCache();
      revalidatePath(`/listings/${listingId}`);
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

      const updateError = await updateListing({
        status: "published",
        updated_at: new Date().toISOString(),
      });
      if (updateError) return updateError;
      revalidatePath("/browse");
      revalidatePublicHomepageCache();
      revalidatePath(`/listings/${listingId}`);
      revalidatePath("/sitemap.xml");

      void Promise.resolve(
        primaryClient
          .from("listings")
          .select("*")
          .eq("id", listingId)
          .maybeSingle()
      )
        .then(({ data: fullListing }) => {
          if (fullListing) {
            return notifyMatchingSavedSearches(primaryClient, fullListing as any);
          }
          return 0;
        })
        .catch(() => {});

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
      const nowIso = new Date().toISOString();
      const updateError = await updateListing({
        deleted_at: nowIso,
        status: "archived",
        updated_at: nowIso,
      });
      if (updateError) return updateError;
      revalidatePath("/browse");
      revalidatePublicHomepageCache();
      revalidatePath(`/listings/${listingId}`);
      revalidatePath("/sitemap.xml");

      return NextResponse.json({ success: true, message: "Listing deleted." });
    }

    return NextResponse.json({ error: "Unhandled action" }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

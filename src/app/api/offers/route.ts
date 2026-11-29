import { NextRequest, NextResponse } from "next/server";
import { detectProhibitedOffPlatformContent } from "@/lib/security/chatFilter";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ListingOffer } from "@/types/database";
import { normalizePhoneNumber, formatWhatsAppPhone } from "@/lib/utils/phone";
import { dispatchAdminWhatsAppAlert } from "@/lib/notifications/adminAlert";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp, isValidUuid } from "@/lib/security/guards";
import { isUserAdmin } from "@/lib/security/adminAuth";

export const dynamic = "force-dynamic";

function getClient() {
  const adminSupabase = createAdminClient();
  const userSupabase = createServerSupabaseClient();
  return hasServiceRoleKey() ? adminSupabase : userSupabase;
}

export async function GET(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rate = await checkRateLimit(`offer_get:${ip}`, 45, 60000);
    if (!rate.success) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    const { searchParams } = new URL(req.url);
    const offerId = searchParams.get("offerId") || searchParams.get("offer_id");
    const listingId = searchParams.get("listingId");
    const sellerId = searchParams.get("sellerId");
    const buyerId = searchParams.get("buyerId");

    if (offerId && !isValidUuid(offerId)) {
      return NextResponse.json({ error: "Invalid offer ID format." }, { status: 400 });
    }
    if (listingId && !isValidUuid(listingId)) {
      return NextResponse.json({ error: "Invalid listing ID format." }, { status: 400 });
    }

    const userSupabase = createServerSupabaseClient();
    const {
      data: { user: viewer },
    } = await userSupabase.auth.getUser();
    const supabase = getClient();

    let viewerIsAdmin = false;
    if (viewer) {
      const { data: prof } = await supabase
        .from("profiles")
        .select("role, is_suspended")
        .eq("id", viewer.id)
        .maybeSingle();
      viewerIsAdmin = isUserAdmin(viewer.email, prof?.role, prof?.is_suspended);
    }

    // Block unauthenticated bulk scraping of offers across the marketplace
    if (!offerId) {
      if (!viewer) {
        return NextResponse.json({ offers: [] }, { status: 401 });
      }
      if (!viewerIsAdmin) {
        if (!listingId && !sellerId && !buyerId) {
          return NextResponse.json({ offers: [] }, { status: 403 });
        }
        if (sellerId && sellerId !== viewer.id) {
          return NextResponse.json({ offers: [] }, { status: 403 });
        }
        if (buyerId && buyerId !== viewer.id) {
          return NextResponse.json({ offers: [] }, { status: 403 });
        }
        if (listingId) {
          const { data: ownedListing } = await supabase
            .from("listings")
            .select("seller_id")
            .eq("id", listingId)
            .maybeSingle();
          if (ownedListing && ownedListing.seller_id !== viewer.id) {
            // Non-owner authenticated viewer can only see their own offers on this listing
            const { data: ownOffers, error: ownErr } = await supabase
              .from("listing_offers")
              .select(
                "*, listing:listings(id, title, price, platform, overall_team_strength, manager_name, images:listing_images(image_url))"
              )
              .eq("listing_id", listingId)
              .eq("buyer_id", viewer.id)
              .order("created_at", { ascending: false });
            if (ownErr) throw ownErr;
            return NextResponse.json({ offers: ownOffers || [] });
          }
        }
      }
    }

    const formatOfferForViewer = (o: any) => {
      const isAuthorizedParty =
        viewerIsAdmin ||
        (viewer && (o.seller_id === viewer.id || (o.buyer_id && o.buyer_id === viewer.id)));
      if (isAuthorizedParty) return o;
      // Unauthenticated or third-party status check (e.g. DirectCheckoutForm /
      // LiveNotificationManager watching offerId): expose only checkout status
      // and pricing, never buyer PII or notes.
      return {
        id: o.id,
        listing_id: o.listing_id,
        offered_price: o.offered_price,
        counter_price: o.counter_price,
        discount_percentage: o.discount_percentage,
        status: o.status,
        expires_at: o.expires_at,
        listing: o.listing,
      };
    };

    let query = supabase
      .from("listing_offers")
      .select(
        "*, listing:listings(id, title, price, platform, overall_team_strength, manager_name, images:listing_images(image_url))"
      )
      .order("created_at", { ascending: false });

    if (offerId) {
      query = query.eq("id", offerId);
    } else if (listingId) {
      query = query.eq("listing_id", listingId);
    } else if (sellerId) {
      query = query.eq("seller_id", sellerId);
    } else if (buyerId) {
      query = query.eq("buyer_id", buyerId);
    }

    const { data, error } = await query;
    if (error) {
      console.error("[offers] GET query error:", error.message);
      return NextResponse.json({ error: "Could not load offers." }, { status: 500 });
    }

    const now = Date.now();
    const rows = (data || []).map((o: any) => {
      if (o.status === "accepted" && o.expires_at && new Date(o.expires_at).getTime() < now) {
        return { ...o, status: "expired" as const };
      }
      return o;
    });

    if (offerId) {
      if (rows.length === 0) {
        return NextResponse.json({ error: "Offer not found or expired" }, { status: 404 });
      }
      return NextResponse.json({ offer: formatOfferForViewer(rows[0]) });
    }

    return NextResponse.json({ offers: rows.map(formatOfferForViewer) });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rate = await checkRateLimit(`offer_post:${ip}`, 10, 60000);
    if (!rate.success) {
      return NextResponse.json(
        { error: "Too many offers submitted. Please wait 1 minute." },
        { status: 429 }
      );
    }

    const userSupabase = createServerSupabaseClient();
    const {
      data: { user: authBuyer },
    } = await userSupabase.auth.getUser();

    const body = await req.json();
    const { listing_id, buyer_name, buyer_phone, offered_price, note, is_swap_proposal } = body;
    const isSwap = Boolean(
      is_swap_proposal || (typeof note === "string" && note.startsWith("[SWAP PROPOSAL]"))
    );
    const verifiedBuyerId = authBuyer?.id || null;

    if (!listing_id || !isValidUuid(String(listing_id)) || !buyer_name || !buyer_phone || !offered_price) {
      return NextResponse.json(
        { error: "Valid listing ID, buyer name, phone number, and amount in KES are required." },
        { status: 400 }
      );
    }

    if (typeof note === "string" && note.trim().length > 0) {
      const filter = detectProhibitedOffPlatformContent(note);
      if (filter.isBlocked) {
        return NextResponse.json(
          {
            error:
              filter.userWarningMessage ||
              "Prohibited: keep contact and payment inside eFootballMarket. Buyer protection applies only to orders paid through marketplace checkout.",
          },
          { status: 400 }
        );
      }
    }

    const offerNum = Number(offered_price);
    if (!Number.isFinite(offerNum) || offerNum <= 0) {
      return NextResponse.json({ error: "Please enter a valid amount in KES." }, { status: 400 });
    }

    const supabase = getClient();
    const { data: listing, error: listingError } = await supabase
      .from("listings")
      .select(
        "id, title, price, status, seller_id, platform, overall_team_strength, manager_name, deleted_at"
      )
      .eq("id", listing_id)
      .single();

    if (listingError || !listing || listing.deleted_at) {
      return NextResponse.json({ error: "Listing not found or no longer active." }, { status: 404 });
    }

    if (listing.status !== "published") {
      return NextResponse.json(
        { error: "Offers can only be submitted on active published listings." },
        { status: 409 }
      );
    }

    if (authBuyer && listing.seller_id === authBuyer.id) {
      return NextResponse.json(
        { error: "You cannot submit an offer on your own listing." },
        { status: 400 }
      );
    }

    const originalPrice = Number(listing.price);
    const minAllowed = isSwap ? 100 : Math.floor(originalPrice * 0.5);

    if (offerNum < minAllowed) {
      return NextResponse.json(
        {
          error: isSwap
            ? "Swap cash top-up / escrow fee deposit must be at least KES 100."
            : `Offer is too low. Minimum allowed offer is KES ${minAllowed.toLocaleString()} (50% of listing price).`,
        },
        { status: 400 }
      );
    }

    if (!isSwap && offerNum >= originalPrice) {
      return NextResponse.json(
        {
          error: `Your offer is equal to or higher than the listing price (KES ${originalPrice.toLocaleString()}). You can buy now directly!`,
        },
        { status: 400 }
      );
    }

    const discountPercentage = Math.max(
      0,
      Math.round(((originalPrice - offerNum) / originalPrice) * 100)
    );
    const offerId = crypto.randomUUID();

    const normBuyerPhone = normalizePhoneNumber(String(buyer_phone));
    if (!normBuyerPhone.isValid) {
      return NextResponse.json(
        { error: "Enter a valid Kenyan phone number (e.g. 07XX XXX XXX)." },
        { status: 400 }
      );
    }
    const internationalBuyerPhone = normBuyerPhone.international;

    const nowIso = new Date().toISOString();

    const dbPayload = {
      id: offerId,
      listing_id,
      seller_id: listing.seller_id,
      buyer_id: verifiedBuyerId,
      buyer_name: String(buyer_name).trim().slice(0, 80),
      buyer_phone: internationalBuyerPhone,
      offer_amount: offerNum,
      offered_price: offerNum,
      original_price: originalPrice,
      discount_percentage: discountPercentage,
      status: "pending",
      message: note ? String(note).slice(0, 300) : null,
      note: note ? String(note).slice(0, 300) : null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const { error: insErr } = await supabase.from("listing_offers").insert(dbPayload);
    if (insErr) {
      console.error("Supabase listing_offers insert error:", insErr);
      return NextResponse.json(
        { error: "Could not save your offer right now. Please try again." },
        { status: 500 }
      );
    }

    const newOffer: ListingOffer = {
      ...dbPayload,
      buyer_id: verifiedBuyerId || undefined,
      status: "pending",
      note: note ? String(note).slice(0, 300) : undefined,
      listing: {
        id: listing.id,
        title: listing.title,
        price: originalPrice,
        platform: listing.platform,
        overall_team_strength: listing.overall_team_strength,
        manager_name: listing.manager_name,
      },
    };

    if (listing.seller_id) {
      try {
        await supabase.from("notifications").insert({
          recipient_id: listing.seller_id,
          type: "new_offer",
          title: isSwap
            ? `Squad Swap Proposal + KES ${offerNum.toLocaleString()}`
            : `New Price Offer: KES ${offerNum.toLocaleString()}`,
          message: isSwap
            ? `${buyer_name.trim()} proposed a Squad Swap + KES ${offerNum.toLocaleString()} cash top-up for "${listing.title}". Review details in your Seller Hub.`
            : `${buyer_name.trim()} offered KES ${offerNum.toLocaleString()} (${discountPercentage}% off) for "${listing.title}". Review, accept, or counter now!`,
          action_url: `/dashboard/seller`,
          is_read: false,
        });
      } catch (notifErr) {
        console.warn("Seller in-app notification error:", notifErr);
      }
    }

    const waText = encodeURIComponent(
      `Hello eFootballMarket Support! I submitted an offer of KES ${offerNum.toLocaleString()} (${discountPercentage}% off) for "${listing.title}" (https://www.efootballmarket.co.ke/listings/${listing.id}). Escrow via Till 1572931.`
    );
    const whatsappUrl = `https://wa.me/254105472373?text=${waText}`;

    dispatchAdminWhatsAppAlert({
      eventType: "NEW_OFFER_SUBMITTED",
      listingTitle: listing.title,
      amount: offerNum,
      buyerPhone: internationalBuyerPhone,
      details: note || `${discountPercentage}% discount proposed by ${buyer_name}`,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      offer: newOffer,
      whatsappUrl,
      message: "Offer submitted successfully! Seller has been alerted automatically.",
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rate = await checkRateLimit(`offer_patch:${ip}`, 20, 60000);
    if (!rate.success) {
      return NextResponse.json(
        { error: "Too many offer updates. Please wait a moment." },
        { status: 429 }
      );
    }

    const userSupabase = createServerSupabaseClient();
    const {
      data: { user },
    } = await userSupabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized. Only the authenticated seller can respond to offers." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { offer_id, action, counter_price, seller_note } = body;

    if (!offer_id || !isValidUuid(String(offer_id)) || !["accept", "counter", "decline"].includes(action)) {
      return NextResponse.json({ error: "Valid Offer ID and action are required" }, { status: 400 });
    }

    if (typeof seller_note === "string" && seller_note.trim().length > 0) {
      const filter = detectProhibitedOffPlatformContent(seller_note);
      if (filter.isBlocked) {
        return NextResponse.json(
          {
            error:
              filter.userWarningMessage ||
              "Prohibited: keep contact and payment inside eFootballMarket.",
          },
          { status: 400 }
        );
      }
    }

    const supabase = getClient();

    const { data: targetOffer, error: fetchErr } = await supabase
      .from("listing_offers")
      .select("*, listing:listings(id, title, price, seller_id, status)")
      .eq("id", offer_id)
      .maybeSingle();

    if (fetchErr) {
      console.error("[offers] PATCH fetch error:", fetchErr.message);
      return NextResponse.json({ error: "Could not load offer." }, { status: 500 });
    }

    if (!targetOffer) {
      return NextResponse.json({ error: "Offer not found" }, { status: 404 });
    }

    const listingSellerId = (targetOffer.listing as any)?.seller_id;
    const isSellerOwner =
      targetOffer.seller_id === user.id ||
      (listingSellerId && listingSellerId === user.id);

    const { data: callerProfile } = await supabase
      .from("profiles")
      .select("role, is_suspended")
      .eq("id", user.id)
      .maybeSingle();

    if (callerProfile?.is_suspended) {
      return NextResponse.json(
        { error: "Forbidden: Suspended accounts cannot manage offers." },
        { status: 403 }
      );
    }

    if (!isSellerOwner && !isUserAdmin(user.email, callerProfile?.role, callerProfile?.is_suspended)) {
      return NextResponse.json(
        { error: "Forbidden: Only the squad seller can accept, counter, or decline offers." },
        { status: 403 }
      );
    }

    if (targetOffer.status !== "pending") {
      return NextResponse.json(
        { error: `Offer has already been ${targetOffer.status}.` },
        { status: 409 }
      );
    }

    const now = new Date();
    let updatedStatus: ListingOffer["status"] = targetOffer.status;
    let expiresAt: string | undefined = targetOffer.expires_at;
    let finalCounter: number | undefined = targetOffer.counter_price;

    if (action === "accept") {
      updatedStatus = "accepted";
      expiresAt = new Date(now.getTime() + 12 * 3600 * 1000).toISOString();
    } else if (action === "counter") {
      updatedStatus = "countered";
      finalCounter = Number(counter_price);
      const listingPrice = Number((targetOffer.listing as any)?.price || targetOffer.original_price || 0);
      if (!Number.isFinite(finalCounter) || finalCounter < 100 || (listingPrice > 0 && finalCounter > listingPrice)) {
        return NextResponse.json(
          {
            error:
              listingPrice > 0
                ? `Counter-offer must be between KES 100 and the listing price (KES ${listingPrice.toLocaleString()}).`
                : "Please enter a valid counter-offer price in KES.",
          },
          { status: 400 }
        );
      }
    } else if (action === "decline") {
      updatedStatus = "declined";
    }

    const listingTitle = (targetOffer.listing as any)?.title || "eFootball Squad";
    const checkoutUrl = `/pay/${targetOffer.listing_id}?offer=${targetOffer.id}`;

    const { data: updatedRow, error: updErr } = await supabase
      .from("listing_offers")
      .update({
        status: updatedStatus,
        expires_at: expiresAt || null,
        counter_price: finalCounter || null,
        note: seller_note ? String(seller_note).slice(0, 300) : targetOffer.note || null,
        updated_at: now.toISOString(),
      })
      .eq("id", offer_id)
      .eq("status", "pending")
      .select("*")
      .maybeSingle();

    if (updErr) {
      console.error("Supabase offer update error:", updErr);
      return NextResponse.json({ error: "Could not update offer." }, { status: 500 });
    }

    if (!updatedRow) {
      return NextResponse.json(
        { error: "Offer was already updated concurrently." },
        { status: 409 }
      );
    }

    if (targetOffer.buyer_id) {
      const notifTitle =
        action === "accept"
          ? "Offer Accepted! Proceed to Checkout"
          : action === "counter"
          ? `Seller Countered: KES ${finalCounter?.toLocaleString()}`
          : "Offer Declined by Seller";

      const notifMessage =
        action === "accept"
          ? `The seller accepted your offer of KES ${Number(targetOffer.offered_price).toLocaleString()} for "${listingTitle}". Checkout window expires in 12 hours!`
          : action === "counter"
          ? `The seller proposed KES ${finalCounter?.toLocaleString()} for "${listingTitle}".${seller_note ? ` Note: "${seller_note}"` : ""}`
          : `The seller declined your offer for "${listingTitle}".${seller_note ? ` Reason: "${seller_note}"` : " You can submit a revised offer."}`;

      try {
        await supabase.from("notifications").insert({
          recipient_id: targetOffer.buyer_id,
          type: "offer_response",
          title: notifTitle,
          message: notifMessage,
          action_url: action === "accept" ? checkoutUrl : `/listings/${targetOffer.listing_id}`,
          is_read: false,
        });
      } catch (e) {
        console.warn("Buyer in-app notification error:", e);
      }
    }

    const cleanBuyerPhone = formatWhatsAppPhone(targetOffer.buyer_phone);
    let buyerWaMessage = "";
    if (action === "accept") {
      buyerWaMessage = encodeURIComponent(
        `Great news ${targetOffer.buyer_name}! Your offer of KES ${Number(targetOffer.offered_price).toLocaleString()} for the eFootball squad was ACCEPTED by the seller on eFootballMarket!\n\nYou have 12 hours to complete checkout via M-Pesa Till 1572931:\nhttps://www.efootballmarket.co.ke${checkoutUrl}`
      );
    } else if (action === "counter") {
      buyerWaMessage = encodeURIComponent(
        `Hello ${targetOffer.buyer_name}, the seller reviewed your offer on eFootballMarket and countered with KES ${finalCounter?.toLocaleString()}.\nReview & accept here: https://www.efootballmarket.co.ke/listings/${targetOffer.listing_id}`
      );
    }

    const buyerWhatsAppUrl = cleanBuyerPhone ? `https://wa.me/${cleanBuyerPhone}?text=${buyerWaMessage}` : null;

    return NextResponse.json({
      success: true,
      offer: updatedRow,
      checkoutUrl,
      buyerWhatsAppUrl,
      message: `Offer ${action}ed successfully. Buyer has been notified.`,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

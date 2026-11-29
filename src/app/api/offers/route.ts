import { NextRequest, NextResponse } from "next/server";
import { detectProhibitedOffPlatformContent } from "@/lib/security/chatFilter";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ListingOffer } from "@/types/database";
import { normalizePhoneNumber, formatWhatsAppPhone } from "@/lib/utils/phone";
import { dispatchAdminWhatsAppAlert } from "@/lib/notifications/adminAlert";
import { sendSellerOfferNotificationEmail } from "@/lib/notifications/emailAlert";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp, maskPhoneNumber } from "@/lib/security/guards";
import { isUserAdmin } from "@/lib/security/adminAuth";

export const dynamic = "force-dynamic";

// In-memory fallback for offline/test environments
const MEMORY_OFFERS: ListingOffer[] = [];

function expireAcceptedOffer(offer: any): any {
  if (offer.status !== "accepted") return offer;
  const expiresAt = offer.expires_at ? Date.parse(offer.expires_at) : NaN;
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return { ...offer, status: "expired" };
  }
  return offer;
}

async function getClient() {
  const adminSupabase = createAdminClient();
  const userSupabase = await createServerSupabaseClient();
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
    const buyerPhone = searchParams.get("phone");
    const buyerId = searchParams.get("buyerId");

    const userSupabase = await createServerSupabaseClient();
    const {
      data: { user: viewer },
    } = await userSupabase.auth.getUser();
    const supabase = await getClient();

    let viewerIsAdmin = false;
    if (viewer) {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role, is_suspended")
        .eq("id", viewer.id)
        .maybeSingle();
      viewerIsAdmin = Boolean(
        !profileError &&
          profile &&
          isUserAdmin(viewer.email, profile.role, profile.is_suspended)
      );
    }

    const redactOfferForViewer = (o: any) => {
      const isParticipant = Boolean(
        viewer && (o.seller_id === viewer.id || o.buyer_id === viewer.id)
      );
      if (viewerIsAdmin || isParticipant) return o;

      // Offer IDs act as limited read capabilities for checkout-page rendering,
      // but never expose internal party IDs, notes, or unmasked contact data.
      return {
        id: o.id,
        listing_id: o.listing_id,
        status: o.status,
        offered_price: o.offered_price ?? o.offer_amount,
        offer_amount: o.offer_amount ?? o.offered_price,
        counter_price: o.counter_price ?? null,
        discount_percentage: Number(o.discount_percentage || 0),
        expires_at: o.expires_at ?? null,
        created_at: o.created_at,
        buyer_name: "Buyer",
        buyer_phone: maskPhoneNumber(o.buyer_phone),
        listing: o.listing
          ? {
              id: o.listing.id,
              title: o.listing.title,
              price: o.listing.price,
              platform: o.listing.platform,
              overall_team_strength: o.listing.overall_team_strength,
              manager_name: o.listing.manager_name,
              images: o.listing.images,
            }
          : undefined,
      };
    };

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
          const { data: ownedListing, error: listingLookupError } = await supabase
            .from("listings")
            .select("seller_id")
            .eq("id", listingId)
            .maybeSingle();
          if (listingLookupError) {
            return NextResponse.json({ error: "Could not verify listing access." }, { status: 503 });
          }
          if (!ownedListing) {
            return NextResponse.json({ error: "Listing not found." }, { status: 404 });
          }
          if (ownedListing.seller_id !== viewer.id) {
            // Non-owner viewers can only see their own offers for this listing.
            const { data: ownOffers, error: ownOffersError } = await supabase
              .from("listing_offers")
              .select("*, listing:listings(id, title, price, platform, overall_team_strength, manager_name, images:listing_images(image_url))")
              .eq("listing_id", listingId)
              .eq("buyer_id", viewer.id)
              .order("created_at", { ascending: false });
            if (ownOffersError) {
              return NextResponse.json({ error: "Could not load your offers." }, { status: 503 });
            }
            return NextResponse.json({ offers: (ownOffers || []).map(expireAcceptedOffer).map(redactOfferForViewer) });
          }
        }
      }
    }



    // 1. Fetch from Supabase
    try {
      let query = supabase
        .from("listing_offers")
        .select("*, listing:listings(id, title, price, platform, overall_team_strength, manager_name, images:listing_images(image_url))")
        .order("created_at", { ascending: false });

      if (offerId) {
        query = query.eq("id", offerId);
      } else if (listingId) {
        query = query.eq("listing_id", listingId);
      } else if (sellerId) {
        query = query.eq("seller_id", sellerId);
      } else if (buyerId) {
        query = query.eq("buyer_id", buyerId);
      } else if (buyerPhone) {
        query = query.eq("buyer_phone", buyerPhone);
      }

      const { data, error } = await query;
      if (!error) {
        if (offerId) {
          return data?.[0]
            ? NextResponse.json({ offer: redactOfferForViewer(expireAcceptedOffer(data[0])) })
            : NextResponse.json({ error: "Offer not found or expired." }, { status: 404 });
        }
        return NextResponse.json({ offers: (data || []).map(expireAcceptedOffer).map(redactOfferForViewer) });
      }
      if (process.env.NODE_ENV === "production") {
        console.error("Offer lookup failed:", error.message);
        return NextResponse.json({ error: "Offers are temporarily unavailable." }, { status: 503 });
      }
      console.warn("Supabase offers query fallback:", error.message);
    } catch (e) {
      if (process.env.NODE_ENV === "production") {
        console.error("Offer lookup failed.");
        return NextResponse.json({ error: "Offers are temporarily unavailable." }, { status: 503 });
      }
      console.warn("Supabase offers query fallback:", e);
    }

    // 2. In-memory fallback is restricted to local development.
    if (offerId) {
      const found = MEMORY_OFFERS.find((o) => o.id === offerId);
      if (!found) {
        return NextResponse.json({ error: "Offer not found or expired" }, { status: 404 });
      }
      return NextResponse.json({ offer: redactOfferForViewer(found) });
    }

    let filtered = [...MEMORY_OFFERS];
    if (listingId) {
      filtered = filtered.filter((o) => o.listing_id === listingId);
    }
    if (sellerId) {
      filtered = filtered.filter((o) => o.seller_id === sellerId);
    }
    if (buyerId) {
      filtered = filtered.filter((o) => o.buyer_id === buyerId);
    }
    if (buyerPhone) {
      filtered = filtered.filter((o) => o.buyer_phone === buyerPhone);
    }

    return NextResponse.json({
      offers: filtered.map(expireAcceptedOffer).map(redactOfferForViewer),
    });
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

    const userSupabase = await createServerSupabaseClient();
    const {
      data: { user: authBuyer },
    } = await userSupabase.auth.getUser();

    const body = await req.json();
    const { listing_id, buyer_name, buyer_phone, offered_price, note, is_swap_proposal } = body || {};
    const buyerNameClean = typeof buyer_name === "string" ? buyer_name.trim().slice(0, 80) : "";
    const buyerPhoneInput = typeof buyer_phone === "string" ? buyer_phone.trim() : "";
    const noteText = typeof note === "string" ? note.trim().slice(0, 300) : "";
    const isSwap = Boolean(
      is_swap_proposal || noteText.startsWith("[SWAP PROPOSAL]")
    );
    const persistedNoteText = isSwap
      ? (noteText.startsWith("[SWAP PROPOSAL]") ? noteText : `[SWAP PROPOSAL] ${noteText}`).slice(0, 300)
      : noteText;
    const verifiedBuyerId = authBuyer?.id || null;

    if (typeof listing_id !== "string" || !listing_id || !buyerNameClean || !buyerPhoneInput || offered_price === undefined || offered_price === null) {
      return NextResponse.json(
        { error: "Listing ID, buyer name, phone number, and amount in KES are required." },
        { status: 400 }
      );
    }

    // The note field was the one place a buyer could type freely: order chat is
    // filtered, but an offer note was not. That made "here is my WhatsApp" a
    // one-field bypass of the whole off-platform defence. Same detector, same
    // rules, both channels.
    if (noteText.length > 0) {
      const filter = detectProhibitedOffPlatformContent(noteText);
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

    const supabase = await getClient();
    const { data: listing, error: listingError } = await supabase
      .from("listings")
      .select("id, title, price, seller_id, platform, overall_team_strength, manager_name, status, deleted_at, seller:profiles(username, first_name, email, phone_number, is_suspended)")
      .eq("id", listing_id)
      .eq("status", "published")
      .is("deleted_at", null)
      .single();

    if (listingError || !listing) {
      return NextResponse.json({ error: "Listing not found or no longer active." }, { status: 404 });
    }
    const listingSellerProfile = Array.isArray(listing.seller) ? listing.seller[0] : listing.seller;
    if (!listingSellerProfile || listingSellerProfile.is_suspended) {
      return NextResponse.json({ error: "This listing is temporarily unavailable." }, { status: 409 });
    }

    if (verifiedBuyerId && listing.seller_id === verifiedBuyerId) {
      return NextResponse.json({ error: "You cannot offer on your own listing." }, { status: 400 });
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
        { error: `Your offer is equal to or higher than the listing price (KES ${originalPrice.toLocaleString()}). You can buy now directly!` },
        { status: 400 }
      );
    }

    const discountPercentage = Math.max(
      0,
      Math.round(((originalPrice - offerNum) / originalPrice) * 100)
    );
    const offerId = crypto.randomUUID();

    const normBuyerPhone = normalizePhoneNumber(buyerPhoneInput);
    if (!normBuyerPhone.isValid) {
      return NextResponse.json({ error: "Enter a valid phone number." }, { status: 400 });
    }
    const internationalBuyerPhone = normBuyerPhone.international;

    const nowIso = new Date().toISOString();

    // 1. Clean DB payload matching exact schema columns of public.listing_offers
    const dbPayload = {
      id: offerId,
      listing_id,
      seller_id: listing.seller_id,
      buyer_id: verifiedBuyerId,
      buyer_name: buyerNameClean,
      buyer_phone: internationalBuyerPhone,
      offer_amount: offerNum,
      offered_price: offerNum,
      original_price: originalPrice,
      discount_percentage: discountPercentage,
      status: "pending",
      message: persistedNoteText || null,
      note: persistedNoteText || null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    // 2. Persist the offer before acknowledging success. Server memory is not
    // durable or shared across production instances, so it is only a local-dev
    // fallback when the database is unavailable.
    try {
      const { error: insErr } = await supabase.from("listing_offers").insert(dbPayload);
      if (insErr) {
        console.error("Supabase listing_offers insert error:", insErr.message);
        if (process.env.NODE_ENV === "production") {
          return NextResponse.json({ error: "Could not save your offer. Please retry." }, { status: 503 });
        }
      }
    } catch (e) {
      console.error("Supabase insert exception:", e);
      if (process.env.NODE_ENV === "production") {
        return NextResponse.json({ error: "Could not save your offer. Please retry." }, { status: 503 });
      }
    }

    const newOffer: ListingOffer = {
      ...dbPayload,
      buyer_id: verifiedBuyerId || undefined,
      status: "pending",
      note: persistedNoteText || undefined,
      listing: {
        id: listing.id,
        title: listing.title,
        price: originalPrice,
        platform: listing.platform,
        overall_team_strength: listing.overall_team_strength,
        manager_name: listing.manager_name,
      },
    };
    MEMORY_OFFERS.unshift(newOffer);

    // 3. Automated In-App Notification to Seller
    if (listing.seller_id) {
      try {
        await supabase.from("notifications").insert({
          recipient_id: listing.seller_id,
          type: "new_offer",
          title: isSwap
            ? `Squad Swap Proposal + KES ${offerNum.toLocaleString()}`
            : `New Price Offer: KES ${offerNum.toLocaleString()}`,
          message: isSwap
            ? `${buyerNameClean} proposed a Squad Swap + KES ${offerNum.toLocaleString()} cash top-up for "${listing.title}". Review details in your Seller Hub.`
            : `${buyerNameClean} offered KES ${offerNum.toLocaleString()} (${discountPercentage}% off) for "${listing.title}". Review, accept, or counter now!`,
          action_url: `/dashboard/seller`,
          is_read: false,
        });
      } catch (notifErr) {
        console.warn("Seller in-app notification error:", notifErr);
      }
    }

    // 4. Email the seller directly as a best-effort companion to the in-app alert.
    if (listingSellerProfile.email) {
      sendSellerOfferNotificationEmail({
        sellerEmail: listingSellerProfile.email,
        sellerName: listingSellerProfile.first_name || listingSellerProfile.username || "Seller",
        buyerName: buyerNameClean,
        listingTitle: listing.title,
        offeredAmount: offerNum,
        originalPrice,
        discountPercentage,
        offerId,
        isSwap,
      }).catch((emailErr) => console.warn("Seller offer email failed:", emailErr));
    }

    // 5. Route WhatsApp follow-up through official Escrow Support Desk (never leak raw seller phone)
    const waText = encodeURIComponent(
      `Hello eFootballMarket Support! I submitted an offer of KES ${offerNum.toLocaleString()} (${discountPercentage}% off) for "${listing.title}" (https://www.efootballmarket.co.ke/listings/${listing.id}). Escrow via Till 1572931.`
    );
    const whatsappUrl = `https://wa.me/254105472373?text=${waText}`;

    // Admin WhatsApp alert
    dispatchAdminWhatsAppAlert({
      eventType: "NEW_OFFER_SUBMITTED",
      listingTitle: listing.title,
      amount: offerNum,
      buyerPhone: internationalBuyerPhone,
      details: noteText || `${discountPercentage}% discount proposed by ${buyerNameClean}`,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      offer: newOffer,
      whatsappUrl,
      message: "Offer submitted successfully.",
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

    const userSupabase = await createServerSupabaseClient();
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
    const { offer_id, action, counter_price, seller_note } = body || {};
    const sellerNoteText = typeof seller_note === "string" ? seller_note.trim().slice(0, 300) : "";
    if (sellerNoteText) {
      const noteFilter = detectProhibitedOffPlatformContent(sellerNoteText);
      if (noteFilter.isBlocked) {
        return NextResponse.json(
          { error: noteFilter.userWarningMessage || "Keep contact and payment inside eFootballMarket." },
          { status: 400 }
        );
      }
    }

    if (!offer_id || !["accept", "counter", "decline"].includes(action)) {
      return NextResponse.json({ error: "Valid Offer ID and action are required" }, { status: 400 });
    }

    const supabase = await getClient();
    const { data: callerProfile, error: callerProfileError } = await supabase
      .from("profiles")
      .select("role, is_suspended")
      .eq("id", user.id)
      .maybeSingle();
    if (callerProfileError || !callerProfile) {
      return NextResponse.json({ error: "Could not verify account status." }, { status: 503 });
    }
    if (callerProfile.is_suspended) {
      return NextResponse.json({ error: "Suspended accounts cannot respond to offers." }, { status: 403 });
    }
    const callerIsAdmin = isUserAdmin(user.email, callerProfile.role, callerProfile.is_suspended);

    // 1. Fetch current offer + listing state. Production never substitutes a
    // process-local snapshot for a database read.
    let targetOffer: ListingOffer | null = null;
    let persistedOfferFound = false;
    const { data: storedOffer, error: offerLookupError } = await supabase
      .from("listing_offers")
      .select("*, listing:listings(id, title, price, seller_id, status, deleted_at)")
      .eq("id", offer_id)
      .maybeSingle();
    if (offerLookupError) {
      if (process.env.NODE_ENV === "production") {
        return NextResponse.json({ error: "Offers are temporarily unavailable." }, { status: 503 });
      }
      console.warn("Offer lookup failed; local development fallback only.", offerLookupError.message);
    } else if (storedOffer) {
      targetOffer = storedOffer;
      persistedOfferFound = true;
    } else if (process.env.NODE_ENV !== "production") {
      targetOffer = MEMORY_OFFERS.find((o) => o.id === offer_id) || null;
    }

    if (!targetOffer) {
      return NextResponse.json({ error: "Offer not found" }, { status: 404 });
    }

    // Strict ownership verification: caller MUST be the squad seller or a verified Admin.
    const listingSellerId = (targetOffer.listing as any)?.seller_id;
    const isSellerOwner = targetOffer.seller_id === user.id || listingSellerId === user.id;
    if (!isSellerOwner && !callerIsAdmin) {
      return NextResponse.json(
        { error: "Forbidden: Only the squad seller can accept, counter, or decline offers." },
        { status: 403 }
      );
    }
    if (!["pending", "countered"].includes(targetOffer.status)) {
      return NextResponse.json({ error: "This offer can no longer be changed." }, { status: 409 });
    }
    if (targetOffer.expires_at && Date.parse(targetOffer.expires_at) <= Date.now()) {
      return NextResponse.json({ error: "This offer has expired." }, { status: 409 });
    }
    if (
      ["accept", "counter"].includes(action) &&
      ((targetOffer.listing as any)?.status !== "published" || (targetOffer.listing as any)?.deleted_at)
    ) {
      return NextResponse.json({ error: "The listing is no longer available." }, { status: 409 });
    }

    const now = new Date();
    let updatedStatus: ListingOffer["status"] = targetOffer.status;
    let expiresAt: string | null = targetOffer.expires_at || null;
    let finalCounter: number | null = targetOffer.counter_price ?? null;

    if (action === "accept") {
      updatedStatus = "accepted";
      // Acceptance approves the buyer's original offered price. A prior seller
      // counter is cleared; there is no buyer-accept-counter action in this API.
      finalCounter = null;
      expiresAt = new Date(now.getTime() + 12 * 3600 * 1000).toISOString();
    } else if (action === "counter") {
      updatedStatus = "countered";
      finalCounter = Number(counter_price);
      if (!Number.isFinite(finalCounter) || finalCounter < 100) {
        return NextResponse.json({ error: "Please enter a valid counter-offer price in KES." }, { status: 400 });
      }
    } else if (action === "decline") {
      updatedStatus = "declined";
      expiresAt = null;
    }

    const listingTitle = (targetOffer.listing as any)?.title || "eFootball Squad";
    const checkoutUrl = action === "accept"
      ? `/pay/${targetOffer.listing_id}?offerId=${encodeURIComponent(targetOffer.id)}`
      : "";

    // 2. Persist the transition with a compare-and-swap on its prior state.
    // This prevents concurrent requests from overwriting an already accepted,
    // declined, or newer counter-offer state.
    if (persistedOfferFound) {
      const { data: updatedRow, error: updateError } = await supabase
        .from("listing_offers")
        .update({
          status: updatedStatus,
          expires_at: expiresAt,
          counter_price: finalCounter,
          note: sellerNoteText || targetOffer.note || null,
          updated_at: now.toISOString(),
        })
        .eq("id", offer_id)
        .eq("status", targetOffer.status)
        .select("id")
        .maybeSingle();

      if (updateError) {
        console.error("Offer update failed:", updateError.message);
        return NextResponse.json({ error: "Could not save the offer response." }, { status: 503 });
      }
      if (!updatedRow) {
        return NextResponse.json({ error: "This offer changed while you were responding. Refresh and try again." }, { status: 409 });
      }
    } else if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Offer persistence is unavailable." }, { status: 503 });
    }

    const updatedOffer: ListingOffer = {
      ...targetOffer,
      status: updatedStatus,
      expires_at: expiresAt || undefined,
      counter_price: finalCounter ?? undefined,
      note: sellerNoteText || targetOffer.note,
      updated_at: now.toISOString(),
    };

    const offerIndex = MEMORY_OFFERS.findIndex((o) => o.id === offer_id);
    if (offerIndex !== -1) {
      MEMORY_OFFERS[offerIndex] = updatedOffer;
    } else {
      MEMORY_OFFERS.push(updatedOffer);
    }

    // 3. In-App Notification to Buyer (if registered account)
    if (targetOffer.buyer_id) {
      const notifTitle =
        action === "accept"
          ? "Offer Accepted! Proceed to Checkout"
          : action === "counter"
          ? `Seller Countered: KES ${finalCounter?.toLocaleString()}`
          : "Offer Declined by Seller";

      const notifMessage =
        action === "accept"
          ? `The seller accepted your offer of KES ${targetOffer.offered_price.toLocaleString()} for "${listingTitle}". Checkout window expires in 12 hours!`
          : action === "counter"
          ? `The seller proposed KES ${finalCounter?.toLocaleString()} for "${listingTitle}".${sellerNoteText ? ` Note: "${sellerNoteText}"` : ""}`
          : `The seller declined your offer for "${listingTitle}".${sellerNoteText ? ` Reason: "${sellerNoteText}"` : " You can submit a revised offer."}`;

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

    // 4. WhatsApp Courtesy Notification for Buyer
    const cleanBuyerPhone = formatWhatsAppPhone(targetOffer.buyer_phone);
    let buyerWaMessage = "";
    if (action === "accept") {
      buyerWaMessage = encodeURIComponent(
        `Great news ${targetOffer.buyer_name}! Your offer of KES ${targetOffer.offered_price.toLocaleString()} for the eFootball squad was ACCEPTED by the seller on eFootballMarket!\n\nYou have 12 hours to complete checkout via M-Pesa Till 1572931:\nhttps://www.efootballmarket.co.ke${checkoutUrl}`
      );
    } else if (action === "counter") {
      buyerWaMessage = encodeURIComponent(
        `Hello ${targetOffer.buyer_name}, the seller reviewed your offer on eFootballMarket and countered with KES ${finalCounter?.toLocaleString()}.\nReview & accept here: https://www.efootballmarket.co.ke/listings/${targetOffer.listing_id}`
      );
    }

    const buyerWhatsAppUrl = cleanBuyerPhone ? `https://wa.me/${cleanBuyerPhone}?text=${buyerWaMessage}` : null;

    return NextResponse.json({
      success: true,
      offer: updatedOffer,
      checkoutUrl,
      buyerWhatsAppUrl,
      message:
        action === "accept"
          ? "Offer accepted successfully. The checkout link is ready to share."
          : action === "counter"
            ? "Counter-offer saved successfully."
            : "Offer declined successfully.",
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

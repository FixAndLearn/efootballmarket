import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ListingService } from "@/services/listingService";
import {
  formatCompactNumber,
  formatCurrency,
  formatSmartListingTitle,
  getPlatformLabel,
  getPlaystyleLabel,
} from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function fetchPrimaryImageAsJpegDataUri(
  imageUrl?: string | null
): Promise<string | null> {
  if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    let res: Response;
    try {
      res = await fetch(imageUrl, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) return null;
    const raw = Buffer.from(await res.arrayBuffer());
    if (!raw.length || raw.length > 8 * 1024 * 1024) return null;
    const jpeg = await sharp(raw)
      .resize(960, 540, { fit: "cover" })
      .jpeg({ quality: 86 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    return null;
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!UUID_RE.test(id)) {
      return new Response("Invalid listing ID", { status: 400 });
    }

    const format = req.nextUrl.searchParams.get("format") === "square" ? "square" : "story";
    const download = req.nextUrl.searchParams.get("download") === "1";

    const supabase = await createServerSupabaseClient();
    const service = new ListingService(supabase);
    const listing = await service.getListingById(id);

    if (!listing) {
      return new Response("Listing not found", { status: 404 });
    }

    const primaryUrl =
      listing.images?.find((img) => img.is_primary)?.image_url ||
      listing.images?.[0]?.image_url;
    const coverDataUri = await fetchPrimaryImageAsJpegDataUri(primaryUrl);

    const title = formatSmartListingTitle(listing);
    const ovr = Number(listing.overall_team_strength) || 3000;
    const epics =
      (Number(listing.epic_players_count) || 0) +
      (Number(listing.big_time_players_count) || 0);
    const coins = Number(listing.coin_balance) || 0;
    const gp = Number(listing.gp_balance) || 0;
    const priceStr = formatCurrency(Number(listing.price) || 0, listing.currency || "KES");
    const platformLabel = getPlatformLabel(listing.platform);
    const playstyleLabel = getPlaystyleLabel(listing.primary_playstyle);
    const isUnlinked = listing.konami_id_status === "unlinked";
    const keyPlayers = (listing.key_players_list || []).slice(0, 6);
    const sellerName = listing.seller?.username || "Verified Trader";
    const isEfmChecked = Boolean(listing.seller?.is_efm_trust_verified);
    const width = 1080;
    const height = format === "square" ? 1080 : 1920;

    const imageResponse = new ImageResponse(
      (
        <div
          style={{
            width: `${width}px`,
            height: `${height}px`,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            backgroundColor: "#070b14",
            backgroundImage:
              "radial-gradient(circle at 18% 12%, rgba(16, 185, 129, 0.22), transparent 45%), radial-gradient(circle at 86% 85%, rgba(245, 158, 11, 0.16), transparent 45%)",
            color: "#f8fafc",
            padding: format === "square" ? "44px" : "60px 56px",
            fontFamily: "sans-serif",
          }}
        >
          {/* Top Brand + Badges */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              width: "100%",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <div
                style={{
                  width: "44px",
                  height: "44px",
                  borderRadius: "12px",
                  backgroundColor: "#059669",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "22px",
                  fontWeight: 900,
                  color: "#ffffff",
                }}
              >
                EF
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: "24px", fontWeight: 900, letterSpacing: "0.4px" }}>
                  eFootballMarket
                </span>
                <span style={{ fontSize: "15px", color: "#94a3b8" }}>
                  Kenya Escrow Marketplace · Till 1572931
                </span>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <div
                style={{
                  display: "flex",
                  padding: "10px 18px",
                  borderRadius: "999px",
                  backgroundColor: isUnlinked ? "#064e3b" : "#1e293b",
                  border: isUnlinked ? "2px solid #10b981" : "2px solid #334155",
                  fontSize: "18px",
                  fontWeight: 800,
                  color: isUnlinked ? "#6ee7b7" : "#e2e8f0",
                }}
              >
                {isUnlinked ? "UNLINKED KONAMI ID" : platformLabel.toUpperCase()}
              </div>
            </div>
          </div>

          {/* Squad Preview Frame + Giant OVR Badge */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              backgroundColor: "#0f172a",
              border: "2px solid #1e293b",
              borderRadius: "28px",
              overflow: "hidden",
              marginTop: format === "square" ? "18px" : "28px",
              marginBottom: format === "square" ? "18px" : "28px",
            }}
          >
            <div
              style={{
                display: "flex",
                position: "relative",
                width: "100%",
                height: format === "square" ? "410px" : "580px",
                backgroundColor: "#020617",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {coverDataUri ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={coverDataUri}
                  alt={title}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                  }}
                />
              ) : (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#34d399",
                  }}
                >
                  <span style={{ fontSize: "110px", fontWeight: 900 }}>{ovr}</span>
                  <span style={{ fontSize: "24px", color: "#94a3b8" }}>TEAM STRENGTH</span>
                </div>
              )}

              {/* OVR & Platform pills */}
              <div
                style={{
                  position: "absolute",
                  top: "24px",
                  left: "24px",
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    padding: "10px 20px",
                    borderRadius: "14px",
                    backgroundColor: "rgba(2, 6, 23, 0.88)",
                    border: "2px solid #10b981",
                    fontSize: "28px",
                    fontWeight: 900,
                    color: "#34d399",
                  }}
                >
                  {ovr} OVR
                </div>
                <div
                  style={{
                    display: "flex",
                    padding: "10px 18px",
                    borderRadius: "14px",
                    backgroundColor: "rgba(2, 6, 23, 0.85)",
                    border: "2px solid #334155",
                    fontSize: "20px",
                    fontWeight: 800,
                    color: "#f8fafc",
                  }}
                >
                  {platformLabel}
                </div>
              </div>
            </div>

            {/* Body */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                padding: format === "square" ? "24px 28px" : "34px 36px",
                gap: format === "square" ? "14px" : "22px",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                <span
                  style={{
                    fontSize: format === "square" ? "34px" : "42px",
                    fontWeight: 900,
                    lineHeight: 1.15,
                    color: "#ffffff",
                  }}
                >
                  {title}
                </span>
                <span style={{ fontSize: "20px", color: "#94a3b8" }}>
                  Seller: @{sellerName} {isEfmChecked ? " · EFM Trust-Checked ✓" : ""}
                </span>
              </div>

              {/* 3 Stat Tiles */}
              <div style={{ display: "flex", gap: "16px", width: "100%" }}>
                <div
                  style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    padding: "18px 20px",
                    borderRadius: "18px",
                    backgroundColor: "#09101f",
                    border: "1px solid #1e293b",
                  }}
                >
                  <span style={{ fontSize: "15px", color: "#94a3b8", fontWeight: 700 }}>
                    EPICS / BT
                  </span>
                  <span style={{ fontSize: "34px", fontWeight: 900, color: "#34d399", marginTop: "4px" }}>
                    {epics > 0 ? epics : "Meta"}
                  </span>
                </div>

                <div
                  style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    padding: "18px 20px",
                    borderRadius: "18px",
                    backgroundColor: "#09101f",
                    border: "1px solid #1e293b",
                  }}
                >
                  <span style={{ fontSize: "15px", color: "#94a3b8", fontWeight: 700 }}>
                    {coins > 0 ? "COINS" : "GP RESERVE"}
                  </span>
                  <span style={{ fontSize: "34px", fontWeight: 900, color: "#fbbf24", marginTop: "4px" }}>
                    {coins > 0 ? formatCompactNumber(coins) : formatCompactNumber(gp)}
                  </span>
                </div>

                <div
                  style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    padding: "18px 20px",
                    borderRadius: "18px",
                    backgroundColor: "#09101f",
                    border: "1px solid #1e293b",
                  }}
                >
                  <span style={{ fontSize: "15px", color: "#94a3b8", fontWeight: 700 }}>
                    PLAYSTYLE
                  </span>
                  <span style={{ fontSize: "24px", fontWeight: 800, color: "#f8fafc", marginTop: "8px" }}>
                    {playstyleLabel}
                  </span>
                </div>
              </div>

              {format === "story" && keyPlayers.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
                  {keyPlayers.map((player) => (
                    <div
                      key={player}
                      style={{
                        display: "flex",
                        padding: "10px 18px",
                        borderRadius: "12px",
                        backgroundColor: "#111c33",
                        border: "1px solid #1e293b",
                        fontSize: "20px",
                        fontWeight: 700,
                        color: "#e2e8f0",
                      }}
                    >
                      ★ {player}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Bottom Price + M-Pesa Escrow Callout */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "28px 34px",
              borderRadius: "24px",
              backgroundColor: "#052e16",
              border: "2px solid #059669",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: "16px", color: "#6ee7b7", fontWeight: 800 }}>
                BUY NOW VIA M-PESA ESCROW · KES 0 BUYER FEE
              </span>
              <span style={{ fontSize: "52px", fontWeight: 900, color: "#ffffff", marginTop: "4px" }}>
                {priceStr}
              </span>
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-end",
              }}
            >
              <span style={{ fontSize: "20px", fontWeight: 800, color: "#34d399" }}>
                24h Login Inspection
              </span>
              <span style={{ fontSize: "17px", color: "#a7f3d0", marginTop: "4px" }}>
                efootballmarket.co.ke/listings/{id.slice(0, 8)}
              </span>
            </div>
          </div>
        </div>
      ),
      { width, height }
    );

    if (download) {
      imageResponse.headers.set(
        "Content-Disposition",
        `attachment; filename="efootballmarket-${ovr}ovr-${id.slice(0, 6)}.png"`
      );
    }
    imageResponse.headers.set("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
    return imageResponse;
  } catch (err: any) {
    console.error("Status card generation failed:", err?.message);
    return new Response("Failed to generate squad status card", { status: 500 });
  }
}

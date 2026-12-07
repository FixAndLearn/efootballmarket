"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { DetailTabLink } from "@/components/ui/DetailTabLink";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/hooks/useAuth";
import { watermarkSquadImage } from "@/lib/utils/watermark";
import { calculateEscrowCommission, formatCommissionSchedule } from "@/lib/utils/commission";
import { getShortPlatformLabel, getShortPlaystyleLabel } from "@/lib/utils";
import {
  computeCanvasImageFingerprint,
  parseEfootballSquadText,
} from "@/lib/marketplace/screenshotAnalyzer";
import { FairValueMeter } from "@/components/marketplace/FairValueMeter";
import { ShareStatusCardButton } from "@/components/marketplace/ShareStatusCardButton";
import {
  POPULAR_META_MANAGERS,
  POPULAR_META_PLAYERS,
  POPULAR_SWAP_PRESETS,
  suggestCanonicalListingText,
} from "@/lib/marketplace/listingFilters";
import {
  ArrowLeft,
  ShieldCheck,
  UploadCloud,
  AlertCircle,
  Trash2,
  Loader2,
  Camera,
  Star,
  CheckCircle2,
  Sparkles,
  Repeat2,
  Lock,
} from "lucide-react";

interface UploadedImage {
  url: string;
  fileName: string;
  size: number;
}

const PLATFORMS = [
  { id: "android", label: "Android" },
  { id: "ios", label: "iOS (iPhone)" },
  { id: "playstation_5", label: "PS5" },
  { id: "playstation_4", label: "PS4" },
  { id: "pc_steam", label: "PC / Steam" },
  { id: "xbox_series_x", label: "Xbox" },
];

const PLAYSTYLES = [
  { id: "quick_counter", label: "Quick Counter" },
  { id: "long_ball_counter", label: "Long Ball Counter" },
  { id: "possession", label: "Possession" },
  { id: "out_wide", label: "Out Wide" },
  { id: "long_ball", label: "Long Ball" },
];

const PHOTO_SLOT_LABELS = [
  {
    slot: "Slot 1",
    title: "Starting XI & Collective OVR",
    hint: "Game Plan view showing Team Strength & Playstyle",
  },
  {
    slot: "Slot 2",
    title: "Reserve Epics & Booster Managers",
    hint: "My Team → Players / Managers sorted by Card Type",
  },
  {
    slot: "Slot 3",
    title: "Link Data = Not Linked",
    hint: "Extras → Support → Link Data (Google Play / Apple = Not Linked)",
  },
];

export default function CreateListingPage() {
  const router = useRouter();
  const { isAuthenticated, loading: authLoading, displayName } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [error, setError] = useState("");
  const [submissionResult, setSubmissionResult] = useState<{
    id: string;
    status: "pending_review" | "draft";
    notificationCreated: boolean;
  } | null>(null);
  const [platformFeePercent, setPlatformFeePercent] = useState(5);

  const [title, setTitle] = useState("");
  const [price, setPrice] = useState("");
  const [platform, setPlatform] = useState("android");
  const [overallStrength, setOverallStrength] = useState("");
  const [epicCount, setEpicCount] = useState("");
  const [coinBalance, setCoinBalance] = useState("");
  const [managerName, setManagerName] = useState("");
  const [formation, setFormation] = useState("4-2-1-3");
  const [playstyle, setPlaystyle] = useState("quick_counter");
  const [keyPlayersInput, setKeyPlayersInput] = useState("");
  const [sellerNotes, setSellerNotes] = useState("");
  const [allowsSwap, setAllowsSwap] = useState(false);
  const [swapPreferences, setSwapPreferences] = useState("");
  const [konamiStatus, setKonamiStatus] = useState<"unlinked" | "linked_changeable">("unlinked");
  const [cleanIdConfirmed, setCleanIdConfirmed] = useState(true);
  const [draftHydrated, setDraftHydrated] = useState(false);

  const DRAFT_STORAGE_KEY = "efm_create_listing_draft_v1";

  useEffect(() => {
    let active = true;
    fetch("/api/settings/public")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && typeof data.platformFeePercent === "number") {
          setPlatformFeePercent(data.platformFeePercent);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const qpPrice = params.get("price");
    const qpOvr = params.get("ovr");
    const qpEpics = params.get("epics");
    const qpCoins = params.get("coins");
    const qpPlatform = params.get("platform");
    const hasQueryOverrides = Boolean(qpPrice || qpOvr || qpEpics || qpCoins || qpPlatform);

    if (!hasQueryOverrides) {
      try {
        const rawDraft = window.sessionStorage.getItem(DRAFT_STORAGE_KEY);
        if (rawDraft) {
          const parsed = JSON.parse(rawDraft);
          if (parsed && typeof parsed === "object") {
            if (typeof parsed.title === "string") setTitle(parsed.title);
            if (typeof parsed.price === "string") setPrice(parsed.price);
            if (typeof parsed.platform === "string" && PLATFORMS.some((p) => p.id === parsed.platform)) {
              setPlatform(parsed.platform);
            }
            if (typeof parsed.overallStrength === "string") setOverallStrength(parsed.overallStrength);
            if (typeof parsed.epicCount === "string") setEpicCount(parsed.epicCount);
            if (typeof parsed.coinBalance === "string") setCoinBalance(parsed.coinBalance);
            if (typeof parsed.managerName === "string") setManagerName(parsed.managerName);
            if (typeof parsed.formation === "string") setFormation(parsed.formation);
            if (typeof parsed.playstyle === "string") setPlaystyle(parsed.playstyle);
            if (typeof parsed.keyPlayersInput === "string") setKeyPlayersInput(parsed.keyPlayersInput);
            if (typeof parsed.sellerNotes === "string") setSellerNotes(parsed.sellerNotes);
            // Old saved drafts may advertise swaps. New proposals are paused;
            // do not restore that preference into a purchase-only listing.
            setAllowsSwap(false);
            if (typeof parsed.swapPreferences === "string") setSwapPreferences(parsed.swapPreferences);
            if (parsed.konamiStatus === "unlinked" || parsed.konamiStatus === "linked_changeable") {
              setKonamiStatus(parsed.konamiStatus);
            }
          }
        }
      } catch {
        // Ignore storage errors
      }
    }

    if (qpPrice && /^\d+$/.test(qpPrice)) setPrice(qpPrice);
    if (qpOvr && /^\d+$/.test(qpOvr)) setOverallStrength(qpOvr);
    if (qpEpics && /^\d+$/.test(qpEpics)) setEpicCount(qpEpics);
    if (qpCoins && /^\d+$/.test(qpCoins)) setCoinBalance(qpCoins);
    if (
      qpPlatform &&
      PLATFORMS.some((p) => p.id === qpPlatform)
    ) {
      setPlatform(qpPlatform);
    }
    setDraftHydrated(true);
  }, []);

  useEffect(() => {
    if (!draftHydrated || submissionResult || typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          title,
          price,
          platform,
          overallStrength,
          epicCount,
          coinBalance,
          managerName,
          formation,
          playstyle,
          keyPlayersInput,
          sellerNotes,
          allowsSwap,
          swapPreferences,
          konamiStatus,
        })
      );
    } catch {
      // Ignore quota/private-mode storage issues
    }
  }, [
    draftHydrated,
    submissionResult,
    title,
    price,
    platform,
    overallStrength,
    epicCount,
    coinBalance,
    managerName,
    formation,
    playstyle,
    keyPlayersInput,
    sellerNotes,
    allowsSwap,
    swapPreferences,
    konamiStatus,
  ]);

  const [images, setImages] = useState<UploadedImage[]>([]);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [isDragOver, setIsDragOver] = useState(false);
  const [ocrAutoFilledFields, setOcrAutoFilledFields] = useState<string[]>([]);
  const [linkDataAutoVerified, setLinkDataAutoVerified] = useState(false);
  const [pastePanelOpen, setPastePanelOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");

  const applyExtractedSquadFacts = (
    facts: ReturnType<typeof parseEfootballSquadText>,
    overwriteTyped = false
  ) => {
    const filled: string[] = [];

    if (facts.overallTeamStrength && (overwriteTyped || !overallStrength)) {
      setOverallStrength(String(facts.overallTeamStrength));
      filled.push(`${facts.overallTeamStrength} OVR`);
    }
    if (facts.epicPlayersCount && (overwriteTyped || !epicCount)) {
      setEpicCount(String(facts.epicPlayersCount));
      filled.push(`${facts.epicPlayersCount} Epics`);
    }
    if (facts.coinBalance && (overwriteTyped || !coinBalance)) {
      setCoinBalance(String(facts.coinBalance));
      filled.push(`${facts.coinBalance.toLocaleString()} Coins`);
    }
    if (facts.priceKes && (overwriteTyped || !price)) {
      setPrice(String(facts.priceKes));
      filled.push(`KES ${facts.priceKes.toLocaleString()}`);
    }
    if (facts.platform && overwriteTyped) {
      setPlatform(facts.platform);
      filled.push(getShortPlatformLabel(facts.platform));
    }
    if (facts.playstyle) {
      setPlaystyle(facts.playstyle);
      const playstyleLabel = getShortPlaystyleLabel(facts.playstyle);
      if (playstyleLabel) filled.push(playstyleLabel);
    }
    if (facts.formation) {
      setFormation(facts.formation);
      filled.push(facts.formation);
    }
    if (facts.managerName && (overwriteTyped || !managerName)) {
      setManagerName(facts.managerName);
      filled.push(facts.managerName);
    }
    if (facts.konamiIdStatus) {
      setKonamiStatus(facts.konamiIdStatus);
      if (facts.linkVerifiedNotLinked) {
        setLinkDataAutoVerified(true);
        filled.push("Link Data = Not Linked");
      }
    }
    if (facts.keyPlayers.length > 0) {
      const existing = keyPlayersInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const merged = Array.from(new Set([...existing, ...facts.keyPlayers]));
      if (merged.length > existing.length) {
        setKeyPlayersInput(merged.join(", "));
        filled.push(`${facts.keyPlayers.slice(0, 3).join(", ")}`);
      }
    }

    if (filled.length > 0) {
      setOcrAutoFilledFields((prev) => Array.from(new Set([...prev, ...filled])));
    }
  };

  const numericPrice = Number(price) || 0;
  const platformFee = numericPrice >= 100 ? calculateEscrowCommission(numericPrice, platformFeePercent) : 0;
  const sellerNet = Math.max(0, numericPrice - platformFee);

  const buildSuggestedHeadline = () => {
    const ovr = Number(overallStrength) || 3150;
    const epics = Number(epicCount) || 0;
    const coins = Number(coinBalance) || 0;
    const shortPlat = getShortPlatformLabel(platform);
    const styleLabel = getShortPlaystyleLabel(playstyle);
    const topPlayers = keyPlayersInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 2);

    const parts: string[] = [`${ovr} OVR`];
    if (epics > 0) {
      parts.push(`${epics}-Epic`);
    } else if (styleLabel) {
      parts.push(styleLabel);
    }

    if (topPlayers.length > 0) {
      parts.push(`(${topPlayers.join(" & ")})`);
    } else if (managerName.trim()) {
      parts.push(`· ${managerName.trim()}`);
    } else if (coins >= 1000) {
      parts.push(`+ ${coins.toLocaleString()} Coins`);
    }

    parts.push(`${shortPlat} Squad`);
    return parts.join(" ").replace(/\s+/g, " ").trim();
  };

  const isBareNumericTitle =
    title.trim().length > 0 &&
    (/^\d{3,4}(\s*\+?\s*(ovr|strength))?$/i.test(title.trim()) ||
      title.trim().length <= 5);

  const selectedPlayerList = keyPlayersInput
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const selectedPlayerSet = new Set(selectedPlayerList.map((p) => p.toLowerCase()));
  const playersTypoSuggestion = suggestCanonicalListingText(keyPlayersInput);
  const managerTypoSuggestion = suggestCanonicalListingText(managerName);

  const toggleQuickPlayer = (player: string) => {
    const lower = player.toLowerCase();
    if (selectedPlayerSet.has(lower)) {
      const next = selectedPlayerList.filter((p) => p.toLowerCase() !== lower);
      setKeyPlayersInput(next.join(", "));
    } else {
      const next = [...selectedPlayerList, player];
      setKeyPlayersInput(next.join(", "));
    }
  };

  const handleFilesUpload = async (fileList: FileList | File[]) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError("");

    const remainingSlots = 5 - images.length;
    if (remainingSlots <= 0) {
      setUploadError("Maximum 5 screenshots reached. Remove one first to replace it.");
      return;
    }

    const filesToUpload = Array.from(fileList).slice(0, remainingSlots);
    setUploadingImages(true);

    try {
      const validTypes = ["image/jpeg", "image/png", "image/webp", "image/jpg"];
      const newUploaded: UploadedImage[] = [];

      for (let i = 0; i < filesToUpload.length; i++) {
        const file = filesToUpload[i];
        if (!validTypes.includes(file.type.toLowerCase())) {
          throw new Error(`"${file.name}" is unsupported. Upload PNG, JPG, or WebP.`);
        }
        if (file.size > 10 * 1024 * 1024) {
          throw new Error(`"${file.name}" exceeds the 10MB limit.`);
        }

        // Compute pre-watermark perceptual dHash fingerprint before upload
        const fp = await computeCanvasImageFingerprint(file).catch(() => null);

        let processedFile = file;
        try {
          processedFile = await watermarkSquadImage(file, {
            sellerUsername: displayName || "Trader",
            websiteUrl: "efootballmarket.co.ke",
          });
        } catch {
          // proceed with original if canvas watermark unavailable
        }

        const formData = new FormData();
        formData.append("file", processedFile);
        if (fp?.dhashBits) formData.append("dhashBits", fp.dhashBits);
        if (fp?.width) formData.append("width", String(fp.width));
        if (fp?.height) formData.append("height", String(fp.height));

        const res = await fetch("/api/upload", {
          method: "POST",
          body: formData,
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || `Failed to upload ${file.name}`);
        }

        newUploaded.push({
          url: data.url,
          fileName: file.name,
          size: file.size,
        });
      }

      setImages((prev) => [...prev, ...newUploaded]);
    } catch (err: any) {
      setUploadError(err.message || "Failed to upload screenshots. Please try again.");
    } finally {
      setUploadingImages(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleRemoveImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
    setUploadError("");
  };

  const handleSetPrimaryCover = (index: number) => {
    if (index === 0) return;
    setImages((prev) => {
      const selected = prev[index];
      const rest = prev.filter((_, i) => i !== index);
      return [selected, ...rest];
    });
  };

  const submitListing = async (targetStatus: "pending_review" | "draft") => {
    setError("");

    const ovr = Number(overallStrength);
    if (!ovr || ovr < 2000) {
      setError("Enter your squad's Collective Strength (minimum 2000 OVR).");
      return;
    }

    let finalTitle = title.trim();
    if (
      !finalTitle ||
      /^\d{3,4}(\s*\+?\s*(ovr|strength))?$/i.test(finalTitle) ||
      finalTitle.length <= 5
    ) {
      finalTitle = buildSuggestedHeadline();
      setTitle(finalTitle);
    }

    if (numericPrice < 100) {
      setError("Ask price must be at least KES 100.");
      return;
    }

    if (targetStatus === "pending_review") {
      if (!cleanIdConfirmed) {
        setError(
          "Confirm that your squad uses a Clean Konami ID with Google Play / Apple Game Center unlinked."
        );
        return;
      }

      if (images.length < 3) {
        setError("Upload all 3 requested in-game screenshots so buyers can review the squad and account-link status, or save as a Draft first.");
        return;
      }
    }

    if (targetStatus === "draft") {
      setSavingDraft(true);
    } else {
      setLoading(true);
    }

    try {
      const keyPlayersArray = keyPlayersInput
        .split(",")
        .map((p) => p.trim())
        .filter((p) => p.length > 0);

      const listingSummary = `Seller-listed ${ovr} OVR eFootball squad on ${
        PLATFORMS.find((p) => p.id === platform)?.label || platform
      }${Number(epicCount) > 0 ? ` featuring ${epicCount} Epic/Booster cards` : ""}${
        Number(coinBalance) > 0 ? ` with ${Number(coinBalance).toLocaleString()} Coins` : ""
      }${keyPlayersArray.length > 0 ? ` (${keyPlayersArray.slice(0, 5).join(", ")})` : ""}.`;
      const listingDisclaimer =
        "Squad stats, card counts, and player names are seller-provided and not independently pre-audited by eFootballMarket. Confirm them in-game before releasing funds. Buyer protection applies only to eligible orders from this published listing paid through eFootballMarket checkout.";
      const autoDescription = [
        listingSummary,
        sellerNotes.trim() ? `Seller notes: ${sellerNotes.trim()}` : "",
        listingDisclaimer,
      ]
        .filter(Boolean)
        .join("\n\n");

      const res = await fetch("/api/listings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: finalTitle,
          description: autoDescription,
          price: numericPrice,
          currency: "KES",
          platform,
          overall_team_strength: ovr,
          coin_balance: Number(coinBalance) || 0,
          epic_players_count: Number(epicCount) || 0,
          primary_playstyle: playstyle,
          formation: formation.trim() || null,
          manager_name: managerName.trim() || null,
          key_players_list: keyPlayersArray,
          konami_id_status: konamiStatus,
          linked_email_status:
            konamiStatus === "unlinked"
              ? "buyer_email_bindable"
              : "transferable_full_access",
          allows_swap: false,
          swap_preferences: null,
          status: targetStatus,
          image_urls: images.map((img) => img.url),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save listing");
      }

      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
        } catch {
          // ignore
        }
      }

      if (data.listing?.id && (data.listing.status === "pending_review" || data.listing.status === "draft")) {
        setSubmissionResult({
          id: data.listing.id,
          status: data.listing.status,
          notificationCreated: data.reviewNotificationCreated === true,
        });
        router.refresh();
        return;
      }

      if (data.listing?.id) {
        router.push(`/listings/${data.listing.id}?created=1`);
      } else {
        router.push("/dashboard/seller");
      }
      router.refresh();
    } catch (err: any) {
      setError(err.message || "Something went wrong while publishing.");
    } finally {
      setLoading(false);
      setSavingDraft(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitListing("pending_review");
  };

  if (authLoading) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-20 flex items-center justify-center">
        <Loader2 className="w-6 h-6 text-sx-green-text animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="max-w-md mx-auto px-4 py-20 text-center space-y-5">
        <div className="w-12 h-12 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text flex items-center justify-center mx-auto">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <h1 className="text-2xl font-extrabold text-sx-ink font-display">
          Sign in to List Your Squad
        </h1>
        <p className="text-sm text-sx-muted leading-relaxed">
          Create a free account to draft your squad. For an eligible purchase, a verified buyer confirmation without an open dispute can credit 80% of net seller proceeds to the available balance; the remaining 20% stays held for recovery review. An inspection timer alone does not release funds. Seller M-Pesa withdrawals are reviewed and paid out manually in Manual Payout Mode. A balance credit is not an M-Pesa transfer; see Seller Earnings or contact the Escrow Desk.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
          <Link
            href="/login?redirect=/seller/create-listing"
            className="inline-flex items-center justify-center min-h-11 px-6 py-2.5 rounded-full bg-sx-green hover:bg-sx-green-hover text-white text-sm font-bold transition-colors"
          >
            Sign In
          </Link>
          <Link
            href="/register?redirect=/seller/create-listing"
            className="inline-flex items-center justify-center min-h-11 px-6 py-2.5 rounded-full border border-sx-border-strong bg-sx-canvas hover:bg-sx-stone text-sx-ink text-sm font-bold transition-colors"
          >
            Create Free Account
          </Link>
        </div>
      </div>
    );
  }

  if (submissionResult) {
    const isDraftSaved = submissionResult.status === "draft";
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 sm:py-14 w-full">
        <section className="rounded-3xl border border-sx-green-border bg-sx-subtle p-6 sm:p-8 space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-sx-green-border bg-sx-green-tint text-sx-green-text">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <div className="text-center space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-sx-green-text">
              {isDraftSaved ? "Draft saved" : "Submission received"}
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-sx-ink font-display">
              {isDraftSaved ? "Your squad draft is saved" : "Your squad is under review"}
            </h1>
            <p className="text-sm leading-relaxed text-sx-muted">
              {isDraftSaved
                ? "Your listing is saved privately as a draft in your Seller Hub. Upload all 3 screenshots and submit it for review whenever you are ready."
                : "Your listing is not visible in Browse yet. An admin will review it. We'll add a notification to your inbox when it is approved and published, or if changes are needed."}
            </p>
          </div>

          <div className="rounded-2xl border border-sx-border bg-sx-canvas p-4 text-sm leading-relaxed text-sx-ink-soft">
            {isDraftSaved ? (
              <p>Open Edit Listing anytime to attach screenshots and submit this squad to the moderation queue.</p>
            ) : submissionResult.notificationCreated ? (
              <p>Your review update will appear in the Notifications Center. Browser pop-ups also work if you enabled them and the site is open in your browser.</p>
            ) : (
              <p>Your listing is queued. We couldn&apos;t save the initial inbox notice this time, so check your Seller Hub for its review status.</p>
            )}
            <p className="mt-2 text-xs text-sx-muted">Listing reference: <span className="font-mono">{submissionResult.id}</span></p>
          </div>

          <div className="rounded-2xl border border-sx-green-border bg-sx-green-tint/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-sx-green-text uppercase tracking-wider">
                Stand out to M-Pesa buyers
              </p>
              <p className="text-xs text-sx-ink-soft">
                Verified sellers display the ID &amp; Phone Checked badge on every squad card. Takes ~2 minutes.
              </p>
            </div>
            <Link
              href="/seller/verification"
              className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl bg-sx-green px-4 text-xs font-bold text-white hover:bg-sx-green-hover"
            >
              Verify Seller ID &rarr;
            </Link>
          </div>

          <div className="flex flex-col sm:flex-row justify-center gap-3 flex-wrap">
            <ShareStatusCardButton
              listingId={submissionResult.id}
              squadLabel={buildSuggestedHeadline()}
              variant="primary"
            />
            <Link href="/notifications" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-sx-border-strong bg-sx-canvas px-5 text-sm font-bold text-sx-ink hover:bg-sx-stone">
              Open Notifications
            </Link>
            <Link href="/dashboard/seller" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-sx-border-strong bg-sx-canvas px-5 text-sm font-bold text-sx-ink hover:bg-sx-stone">
              Go to Seller Hub
            </Link>
            <Link href={`/seller/edit-listing/${submissionResult.id}`} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-sx-border bg-sx-canvas px-5 text-sm font-semibold text-sx-ink-soft hover:text-sx-ink">
              Edit Listing
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8 sm:py-10 w-full space-y-6">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <Link
            href="/dashboard/seller"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sx-muted hover:text-sx-ink transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Seller Hub</span>
          </Link>
          <DetailTabLink href="/seller/guidelines" variant="pill">
            Seller Rules &amp; Payouts
          </DetailTabLink>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-sx-ink font-display tracking-tight">
          Sell Your eFootball Squad
        </h1>
        <p className="text-sm text-sx-muted">
          Upload 3 clear squad screenshots, enter your OVR &amp; Epic count, and receive automated KES pricing guidance.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-sx-red-tint border border-sx-red-border flex items-start gap-2.5 text-xs sm:text-sm text-sx-red-text">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Step 1: Guided 3-Slot Screenshots */}
        <section className="rounded-xl bg-sx-subtle border border-sx-border p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-sx-ink font-display flex items-center gap-2">
                <Camera className="w-4 h-4 text-sx-green-text" />
                <span>1. Squad Detail Screenshots</span>
              </h2>
              <p className="text-xs text-sx-muted mt-0.5">
                Upload clear in-game screenshots for buyers to review. Screenshots are seller-provided and do not mean the account has been pre-audited. Images are auto-watermarked on upload.
              </p>
            </div>
            <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-full bg-sx-canvas border border-sx-border text-sx-ink shrink-0">
              {images.length}/5
            </span>
          </div>

          <div className="px-3.5 py-2.5 rounded-lg bg-sx-amber-tint border border-sx-amber-border text-[11px] text-sx-amber-text flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Privacy tip:</strong> Mask or crop out personal emails, phone numbers, and passwords before uploading.
            </span>
            <DetailTabLink href="/seller/guidelines" className="text-sx-ink">
              Screenshot Standards
            </DetailTabLink>
          </div>

          {/* 3-Slot Guided Proof Checklist */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {PHOTO_SLOT_LABELS.map((item, idx) => {
              const isUploaded = images.length > idx;
              return (
                <div
                  key={item.slot}
                  className={`p-3 rounded-lg border text-xs transition-colors ${
                    isUploaded
                      ? "bg-sx-green-tint border-sx-green-border"
                      : "bg-sx-canvas border-sx-border"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 mb-1">
                    <span
                      className={`text-[10px] font-mono font-bold uppercase tracking-wider ${
                        isUploaded ? "text-sx-green-text" : "text-sx-muted"
                      }`}
                    >
                      {item.slot}
                    </span>
                    {isUploaded && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-sx-green-text shrink-0" />
                    )}
                  </div>
                  <p className="font-bold text-sx-ink leading-snug">{item.title}</p>
                  <p className="text-[11px] text-sx-muted mt-0.5 leading-snug">
                    {item.hint}
                  </p>
                </div>
              );
            })}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/jpg"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) handleFilesUpload(e.target.files);
            }}
          />

          {images.length < 5 && (
            <div
              onClick={() => !uploadingImages && fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                if (!uploadingImages && e.dataTransfer.files?.length) {
                  handleFilesUpload(e.dataTransfer.files);
                }
              }}
              className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${
                isDragOver
                  ? "border-sx-green bg-sx-green-tint"
                  : "border-sx-border-strong hover:border-sx-green bg-sx-canvas"
              } ${uploadingImages ? "opacity-60 pointer-events-none" : ""}`}
            >
              {uploadingImages ? (
                <div className="flex flex-col items-center gap-2 py-2">
                  <Loader2 className="w-6 h-6 text-sx-green-text animate-spin" />
                  <p className="text-xs font-semibold text-sx-ink">
                    Uploading &amp; watermarking screenshots...
                  </p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-1.5">
                  <UploadCloud className="w-7 h-7 text-sx-green-text" />
                  <p className="text-sm font-bold text-sx-ink">
                    Tap to choose screenshots or drag &amp; drop
                  </p>
                  <p className="text-xs text-sx-muted">
                    PNG, JPG or WebP · Up to 10MB each
                  </p>
                </div>
              )}
            </div>
          )}

          {uploadError && (
            <p className="text-xs text-sx-red-text font-medium">{uploadError}</p>
          )}

          {(ocrAutoFilledFields.length > 0 || linkDataAutoVerified) && (
            <div className="rounded-lg bg-sx-green-tint border border-sx-green-border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sx-green-text font-semibold">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Auto-detected from caption:{" "}
                  <strong className="text-sx-ink">{ocrAutoFilledFields.join(" · ")}</strong>
                </span>
              </div>
              {linkDataAutoVerified && (
                <span className="px-2 py-0.5 rounded-full bg-sx-green text-white text-[10px] font-bold">
                  Link Data = Not Linked ✓
                </span>
              )}
            </div>
          )}

          <div className="rounded-lg bg-sx-canvas border border-sx-border p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-sx-ink flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-sx-green-text" />
                <span>Already wrote a WhatsApp or TikTok squad caption?</span>
              </span>
              <button
                type="button"
                onClick={() => setPastePanelOpen((prev) => !prev)}
                className="text-xs font-bold text-sx-green-text hover:underline cursor-pointer"
              >
                {pastePanelOpen ? "Hide" : "Smart-Paste Caption →"}
              </button>
            </div>
            {pastePanelOpen && (
              <div className="space-y-2 pt-1">
                <textarea
                  rows={2}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="e.g. 3225 OVR Quick Counter Android, 18 Epics (Gullit, Vieira, Maldini), 950 coins, Xabi Alonso, Not Linked, KES 3,500"
                  className="w-full rounded-md bg-sx-subtle border border-sx-border-strong p-2.5 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
                />
                <button
                  type="button"
                  onClick={() => {
                    const facts = parseEfootballSquadText(pasteText);
                    applyExtractedSquadFacts(facts, true);
                    setPastePanelOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sx-green hover:bg-sx-green-hover text-white text-xs font-bold cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Extract Specs &amp; Fill Form</span>
                </button>
              </div>
            )}
          </div>

          {images.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
              {images.map((img, idx) => (
                <div
                  key={img.url}
                  className={`relative group rounded-lg overflow-hidden border aspect-video bg-sx-stone ${
                    idx === 0
                      ? "border-sx-green ring-2 ring-sx-green/20"
                      : "border-sx-border"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.url}
                    alt={`Squad photo ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  {idx === 0 ? (
                    <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded bg-sx-green text-white text-[10px] font-bold flex items-center gap-1">
                      <Star className="w-2.5 h-2.5 fill-current" />
                      <span>Cover · XI</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSetPrimaryCover(idx)}
                      className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded bg-black/75 text-white text-[10px] font-semibold opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                    >
                      Set Cover
                    </button>
                  )}
                  <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-mono">
                    {idx === 0
                      ? "Slot 1 · XI"
                      : idx === 1
                      ? "Slot 2 · Reserves"
                      : idx === 2
                      ? "Slot 3 · Link Data"
                      : `Photo ${idx + 1}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(idx)}
                    className="absolute top-1.5 right-1.5 p-1.5 rounded bg-black/70 hover:bg-red-600 text-white transition-colors cursor-pointer"
                    aria-label="Remove screenshot"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Step 2: Squad Specs First (also builds the optional title suggestion) */}
        <section className="rounded-xl bg-sx-subtle border border-sx-border p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-sx-ink font-display">
              2. Squad Strength, Platform &amp; Headline
            </h2>
            <p className="text-xs text-sx-muted mt-0.5">
              Enter your stats first, then tap <strong>Auto-Generate Headline</strong> for a clean marketplace title.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-sx-ink mb-2">
              Platform
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {PLATFORMS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPlatform(p.id)}
                  className={`py-2 px-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    platform === p.id
                      ? "bg-sx-green text-white border-sx-green"
                      : "bg-sx-canvas border-sx-border text-sx-ink hover:border-sx-border-strong"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label="Collective Strength (OVR)"
              type="number"
              placeholder="e.g. 3210"
              value={overallStrength}
              onChange={(e) => setOverallStrength(e.target.value)}
              required
            />
            <Input
              label="Epic / Big Time Cards"
              type="number"
              placeholder="e.g. 12"
              value={epicCount}
              onChange={(e) => setEpicCount(e.target.value)}
            />
            <Input
              label="eFootball Coins"
              type="number"
              placeholder="e.g. 850"
              value={coinBalance}
              onChange={(e) => setCoinBalance(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-sx-ink mb-1.5">
                Primary Playstyle
              </label>
              <select
                value={playstyle}
                onChange={(e) => setPlaystyle(e.target.value)}
                className="w-full h-10 bg-sx-canvas border border-sx-border-strong rounded-md px-3 text-sm text-sx-ink focus:outline-none focus:border-sx-green"
              >
                {PLAYSTYLES.map((ps) => (
                  <option key={ps.id} value={ps.id}>
                    {ps.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-sx-ink mb-1.5">
                Squad Formation
              </label>
              <select
                value={formation}
                onChange={(e) => setFormation(e.target.value)}
                className="w-full h-10 bg-sx-canvas border border-sx-border-strong rounded-md px-3 text-sm text-sx-ink focus:outline-none focus:border-sx-green"
              >
                {["4-2-1-3", "4-1-2-3", "4-2-2-2", "4-3-3", "4-4-2", "3-2-4-1", "5-2-1-2", "Custom XI"].map(
                  (fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt}
                    </option>
                  )
                )}
              </select>
            </div>
            <div className="space-y-1.5">
              <Input
                label="Booster Manager (Optional)"
                placeholder="e.g. Xabi Alonso 88"
                value={managerName}
                onChange={(e) => setManagerName(e.target.value)}
              />
              <div className="flex flex-wrap gap-1">
                {POPULAR_META_MANAGERS.slice(0, 4).map((mgr) => (
                  <button
                    key={mgr}
                    type="button"
                    onClick={() => setManagerName(mgr)}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors cursor-pointer ${
                      managerName.trim().toLowerCase() === mgr.toLowerCase()
                        ? "bg-sx-green text-white border-sx-green"
                        : "bg-sx-canvas border-sx-border text-sx-ink-soft hover:border-sx-green-border"
                    }`}
                  >
                    {mgr}
                  </button>
                ))}
              </div>
              {managerTypoSuggestion && (
                <button
                  type="button"
                  onClick={() => setManagerName(managerTypoSuggestion)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sx-amber-tint border border-sx-amber-border text-[11px] font-semibold text-sx-amber-text cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Fix spelling to &ldquo;{managerTypoSuggestion}&rdquo;</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Input
              label="Notable Players (seller-reported; comma-separated)"
              placeholder="e.g. Double Booster Gullit, Vieira, Blitz Curler Salah, Maldini"
              value={keyPlayersInput}
              onChange={(e) => setKeyPlayersInput(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-sx-muted">
                Quick-add stars:
              </span>
              {POPULAR_META_PLAYERS.map((player) => {
                const active = selectedPlayerSet.has(player.toLowerCase());
                return (
                  <button
                    key={player}
                    type="button"
                    onClick={() => toggleQuickPlayer(player)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                      active
                        ? "bg-sx-green text-white border-sx-green"
                        : "bg-sx-canvas border-sx-border text-sx-ink-soft hover:border-sx-green-border hover:text-sx-ink"
                    }`}
                  >
                    {active ? "✓ " : "+ "}
                    {player}
                  </button>
                );
              })}
            </div>
            {playersTypoSuggestion && (
              <button
                type="button"
                onClick={() => setKeyPlayersInput(playersTypoSuggestion)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sx-amber-tint border border-sx-amber-border text-[11px] font-semibold text-sx-amber-text cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Typo check: apply &ldquo;{playersTypoSuggestion}&rdquo; so player search finds your squad
                </span>
              </button>
            )}
            <p className="text-[11px] leading-relaxed text-sx-muted">
              Check each spelling and card name against your in-game roster or screenshots before submitting. Adding your top players helps buyers find your squad in search filters.
            </p>
          </div>

          {/* Smart Headline with 1-Tap Generator */}
          <div className="pt-2 border-t border-sx-border space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-xs font-semibold text-sx-ink">
                Squad Headline
              </label>
              <button
                type="button"
                onClick={() => setTitle(buildSuggestedHeadline())}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sx-green-tint border border-sx-green-border text-sx-green-text text-[11px] font-bold hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>Auto-Generate Headline</span>
              </button>
            </div>
            <input
              type="text"
              placeholder={buildSuggestedHeadline()}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-10 bg-sx-canvas border border-sx-border-strong rounded-md px-3 text-sm text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
            />
            {isBareNumericTitle ? (
              <p className="text-[11px] text-sx-amber-text flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Tip: Bare OVR numbers get fewer clicks — we&apos;ll enrich{" "}
                  <strong>&ldquo;{title.trim()}&rdquo;</strong> into{" "}
                  <strong>&ldquo;{buildSuggestedHeadline()}&rdquo;</strong> automatically unless you write a custom title.
                </span>
              </p>
            ) : (
              <p className="text-[11px] text-sx-muted">
                Leave blank or tap <strong>Auto-Generate Headline</strong> and we&apos;ll craft a clean title from your OVR &amp; Epics.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-sx-ink mb-1.5">
              Extra Notes for Buyers (Optional)
            </label>
            <textarea
              rows={2}
              placeholder="Any extra boosters, division badges, or transfer availability notes..."
              value={sellerNotes}
              onChange={(e) => setSellerNotes(e.target.value)}
              className="w-full bg-sx-canvas border border-sx-border-strong rounded-md p-3 text-sm text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
            />
          </div>
        </section>

        {/* Step 3: Fair Value Meter, Ask Price & Swap Option */}
        <section className="rounded-xl bg-sx-subtle border border-sx-border p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-bold text-sx-ink font-display">
            3. Fair Value Meter, Ask Price &amp; M-Pesa Payout
          </h2>
          <p className="text-xs text-sx-muted leading-relaxed">
            Live Kenyan market comps update as you fill in OVR, Epics, Coins, and Konami Link status — pick a 1-tap Fast-Sale or Fair Market price below or set your own ask.
          </p>

          <FairValueMeter
            ovr={Number(overallStrength) || 3100}
            epics={Number(epicCount) || 0}
            coins={Number(coinBalance) || 0}
            platform={platform}
            konamiStatus={konamiStatus}
            askingPrice={numericPrice}
            onSelectPrice={(val) => setPrice(String(val))}
            mode="seller"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <Input
              label="Your Ask Price (KES)"
              type="number"
              placeholder="e.g. 3500"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              required
            />

            <div className="p-3.5 rounded-lg bg-sx-canvas border border-sx-border space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-sx-muted">
                <span>Buyer Pays to Till 1572931 (KES 0 buyer fee)</span>
                <span className="font-mono text-sx-ink">
                  {numericPrice >= 100 ? `KES ${numericPrice.toLocaleString()}` : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between text-sx-muted">
                <span>Seller Service Fee ({formatCommissionSchedule(platformFeePercent)})</span>
                <span className="font-mono">
                  {numericPrice >= 100 ? `- KES ${platformFee.toLocaleString()}` : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between font-bold text-sm text-sx-ink pt-1 border-t border-sx-border">
                <span>Estimated Net Seller Proceeds (not an M-Pesa payout)</span>
                <span className="font-mono text-sx-green-text">
                  {numericPrice >= 100 ? `KES ${sellerNet.toLocaleString()}` : "KES 0"}
                </span>
              </div>
            </div>
          </div>

          {/* Squad Swap + Cash Top-Up Toggle */}
          <div className="p-3.5 rounded-lg bg-sx-canvas border border-sx-border space-y-3">
            <label className="flex items-start gap-3 cursor-not-allowed">
              <input
                type="checkbox"
                checked={false}
                disabled
                className="mt-0.5 w-4 h-4 accent-emerald-500 cursor-not-allowed"
              />
              <span className="text-xs text-sx-ink leading-relaxed">
                <strong className="inline-flex items-center gap-1.5">
                  <Repeat2 className="w-3.5 h-3.5 text-sx-green-text" />
                  <span>Squad Swap + Cash Top-Up (Paused)</span>
                </strong>{" "}
                — New swap proposals are unavailable until two-listing settlement and delivery can be protected atomically. Publish as a purchase listing instead.
              </span>
            </label>

            {allowsSwap && (
              <div className="space-y-2">
                <Input
                  label="What kind of Swap + Top-Up do you prefer? (Optional)"
                  placeholder="e.g. 3150+ OVR Android squad + KES 1,500 cash top-up"
                  value={swapPreferences}
                  onChange={(e) => setSwapPreferences(e.target.value)}
                />
                <div className="flex flex-wrap gap-1.5">
                  {POPULAR_SWAP_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSwapPreferences(preset)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                        swapPreferences.trim() === preset
                          ? "bg-sx-green text-white border-sx-green"
                          : "bg-sx-subtle border-sx-border text-sx-ink-soft hover:border-sx-green-border"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Konami Link Status Selector */}
          <div className="p-3.5 rounded-lg bg-sx-canvas border border-sx-border space-y-2.5">
            <label className="text-xs font-semibold text-sx-ink flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-sx-green-text" />
              <span>Konami ID &amp; Platform Link Status</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setKonamiStatus("unlinked")}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  konamiStatus === "unlinked"
                    ? "bg-sx-green-tint border-sx-green-border text-sx-ink"
                    : "bg-sx-subtle border-sx-border text-sx-ink-soft hover:border-sx-border-strong"
                }`}
              >
                <span className="block text-xs font-bold text-sx-green-text">
                  Unlinked · Clean ID (Recommended)
                </span>
                <span className="block text-[11px] text-sx-muted mt-0.5">
                  Google Play / Apple Game Center = Not Linked. Buyer binds their own email.
                </span>
              </button>
              <button
                type="button"
                onClick={() => setKonamiStatus("linked_changeable")}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  konamiStatus === "linked_changeable"
                    ? "bg-sx-green-tint border-sx-green-border text-sx-ink"
                    : "bg-sx-subtle border-sx-border text-sx-ink-soft hover:border-sx-border-strong"
                }`}
              >
                <span className="block text-xs font-bold text-sx-ink">
                  Linked · Changeable Email
                </span>
                <span className="block text-[11px] text-sx-muted mt-0.5">
                  Konami ID email is changeable via OTP code during escrow handover.
                </span>
              </button>
            </div>
          </div>

          {/* Clean Konami ID Confirmation */}
          <label className="flex items-start gap-3 p-3.5 rounded-lg bg-sx-green-tint border border-sx-green-border cursor-pointer">
            <input
              type="checkbox"
              checked={cleanIdConfirmed}
              onChange={(e) => setCleanIdConfirmed(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-emerald-600 cursor-pointer"
            />
            <span className="text-xs text-sx-ink leading-relaxed">
              <strong>
                {konamiStatus === "unlinked"
                  ? "Clean Konami ID Confirmed:"
                  : "Changeable Email Handover Confirmed:"}
              </strong>{" "}
              {konamiStatus === "unlinked"
                ? "Google Play Games and Apple Game Center are Not Linked, and I can submit the login + email-change OTP within 12 hours once the buyer pays into Till 1572931."
                : "The registered Konami ID email can receive the OTP code so the buyer can rebind it to their own email within 12 hours after payment into Till 1572931."}{" "}
              <Link
                href="/news/how-to-verify-clean-konami-id-before-releasing-escrow"
                className="text-sx-green-text underline font-semibold"
              >
                How to check Link Data
              </Link>
            </span>
          </label>

          {/* Plain-Language Publisher Rules Notice */}
          <div className="p-3 rounded-lg bg-sx-canvas border border-sx-border text-[11px] text-sx-muted leading-relaxed">
            <strong className="text-sx-ink">Publisher rules notice:</strong> Konami&apos;s Terms of Use restrict account transfers, and Konami can modify game features or restrict accounts under its own rules. Do not attempt to reclaim a squad after payout — verified post-sale recovery attempts result in permanent ban and fraud reporting.
          </div>
        </section>

        {/* Submit */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
          <p className="text-xs text-sx-muted flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-sx-green-text shrink-0" />
            <span>Submitted for quick admin review · Protected by Till 1572931 Escrow</span>
          </p>
          <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full sm:w-auto">
            <Button
              type="button"
              variant="secondary"
              size="lg"
              isLoading={savingDraft}
              disabled={loading || uploadingImages}
              onClick={() => void submitListing("draft")}
              className="w-full sm:w-auto"
            >
              Save Draft
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              isLoading={loading}
              disabled={savingDraft || uploadingImages}
              className="w-full sm:w-auto min-w-[220px]"
            >
              Submit Squad for Review
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}

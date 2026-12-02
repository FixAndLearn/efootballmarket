"use client";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  ArrowLeft,
  CheckCircle2,
  Trash2,
  UploadCloud,
  Zap,
  AlertCircle,
  Loader2,
  Camera,
  Save,
  Eye,
  Star,
  Lock,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Listing } from "@/types/database";
import { watermarkSquadImage } from "@/lib/utils/watermark";
import { calculateEscrowCommission, formatCommissionSchedule, getCommissionCap } from "@/lib/utils/commission";
import {
  POPULAR_META_MANAGERS,
  POPULAR_META_PLAYERS,
  POPULAR_SWAP_PRESETS,
  suggestCanonicalListingText,
} from "@/lib/marketplace/listingFilters";
import { computeCanvasImageFingerprint } from "@/lib/marketplace/screenshotAnalyzer";
import { FairValueMeter } from "@/components/marketplace/FairValueMeter";
import { ShareStatusCardButton } from "@/components/marketplace/ShareStatusCardButton";
import { Repeat2, Sparkles } from "lucide-react";

interface UploadedImage {
  url: string;
  fileName: string;
  size: number;
}

export default function EditListingPage() {
  const router = useRouter();
  const params = useParams();
  const id = params?.id as string;
  const { user, loading: authLoading, displayName } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [initialLoading, setInitialLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [platformFeePercent, setPlatformFeePercent] = useState(5);
  const [escrowInspectionHours, setEscrowInspectionHours] = useState(24);

  // Streamlined Essential Listing Fields
  const [title, setTitle] = useState("");
  const [price, setPrice] = useState("");
  const [platform, setPlatform] = useState("android");
  const [overallStrength, setOverallStrength] = useState("");
  const [epicCount, setEpicCount] = useState("");
  const [coinBalance, setCoinBalance] = useState("");
  const [managerName, setManagerName] = useState("");
  const [formation, setFormation] = useState("4-2-1-3");
  const [keyPlayersInput, setKeyPlayersInput] = useState("");
  const [konamiStatus, setKonamiStatus] = useState<"unlinked" | "linked_changeable" | "linked_immutable">("unlinked");
  const [allowsSwap, setAllowsSwap] = useState(false);
  const [swapPreferences, setSwapPreferences] = useState("");
  const [status, setStatus] = useState("published");
  const [originalStatus, setOriginalStatus] = useState("published");
  const [originalPrice, setOriginalPrice] = useState(0);

  // Real Squad Images State (Up to 5 HD screenshots)
  const [images, setImages] = useState<UploadedImage[]>([]);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [isDragOver, setIsDragOver] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/settings/public")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && typeof data.platformFeePercent === "number") {
          setPlatformFeePercent(data.platformFeePercent);
        }
        if (active && data && typeof data.escrowInspectionHours === "number") {
          setEscrowInspectionHours(data.escrowInspectionHours);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Auth gate + load existing listing once session settles
  useEffect(() => {
    if (!id || authLoading) return;

    if (!user) {
      router.replace(`/login?redirect=/seller/edit-listing/${encodeURIComponent(id)}`);
      return;
    }

    async function loadListing() {
      try {
        setInitialLoading(true);
        setError("");
        const res = await fetch(`/api/listings/${id}`);
        const data = await res.json();

        if (!res.ok || !data.listing) {
          throw new Error(data.error || "Failed to load listing.");
        }

        const l: Listing = data.listing;

        if (user && l.seller_id !== user.id) {
          setError("You do not have permission to edit this listing.");
          setInitialLoading(false);
          return;
        }

        setTitle(l.title || "");
        setPrice(String(l.price || ""));
        setOriginalPrice(Number(l.price || 0));
        setPlatform(l.platform || "android");
        setOverallStrength(String(l.overall_team_strength || ""));
        setEpicCount(String(l.epic_players_count ?? 0));
        setCoinBalance(String(l.coin_balance ?? 0));
        setManagerName(l.manager_name || "");
        setFormation(l.formation || "4-2-1-3");
        setKeyPlayersInput(Array.isArray(l.key_players_list) ? l.key_players_list.join(", ") : "");
        setKonamiStatus((l.konami_id_status as any) || "unlinked");
        // Keep old swap preferences out of future edits while swaps are paused.
        setAllowsSwap(false);
        setSwapPreferences(l.swap_preferences || "");
        setStatus(l.status || "published");
        setOriginalStatus(l.status || "published");

        if (l.images && l.images.length > 0) {
          setImages(
            l.images.map((img) => ({
              url: img.image_url,
              fileName: "Squad Screenshot",
              size: 0,
            }))
          );
        }
      } catch (err: any) {
        setError(err.message || "Could not fetch listing details.");
      } finally {
        setInitialLoading(false);
      }
    }

    void loadListing();
  }, [id, user, authLoading, router]);

  // Upload handler for up to 5 HD screenshots
  const handleFilesUpload = async (fileList: FileList | File[]) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError("");

    const remainingSlots = 5 - images.length;
    if (remainingSlots <= 0) {
      setUploadError("Maximum 5 squad images allowed. Please remove an image first to upload another.");
      return;
    }

    const filesToUpload = Array.from(fileList).slice(0, remainingSlots);
    if (Array.from(fileList).length > remainingSlots) {
      setUploadError(`Only ${remainingSlots} more image(s) could be added (maximum 5 screenshots allowed).`);
    }

    setUploadingImages(true);

    try {
      const validTypes = ["image/jpeg", "image/png", "image/webp", "image/jpg"];
      const newUploaded: UploadedImage[] = [];

      for (const file of filesToUpload) {
        if (!validTypes.includes(file.type.toLowerCase())) {
          throw new Error(`"${file.name}" is not supported. Please upload a real PNG, JPG, or WebP screenshot.`);
        }

        if (file.size > 10 * 1024 * 1024) {
          throw new Error(`"${file.name}" exceeds 10MB limit.`);
        }

        let dhashBits: string | undefined;
        let imgWidth: number | undefined;
        let imgHeight: number | undefined;
        try {
          const fp = await computeCanvasImageFingerprint(file);
          if (fp) {
            dhashBits = fp.dhashBits;
            imgWidth = fp.width;
            imgHeight = fp.height;
          }
        } catch {
          // Canvas hashing fallback handled server-side
        }

        // Apply high-fidelity watermark to protect screenshots while preserving HD quality (quality 0.98)
        let processedFile = file;
        try {
          processedFile = await watermarkSquadImage(file, {
            sellerUsername: displayName || "Trader",
            websiteUrl: "efootballmarket.co.ke",
          });
        } catch (wmErr) {
          console.warn("Watermark note:", wmErr);
        }

        const formData = new FormData();
        formData.append("file", processedFile);
        if (dhashBits) formData.append("dhashBits", dhashBits);
        if (imgWidth) formData.append("width", String(imgWidth));
        if (imgHeight) formData.append("height", String(imgHeight));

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
      setUploadError(err.message || "Failed to upload image(s). Please try again.");
    } finally {
      setUploadingImages(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      handleFilesUpload(e.target.files);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files) {
      handleFilesUpload(e.dataTransfer.files);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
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

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setSuccessMessage("");

    try {
      if (originalStatus === "sold") {
        throw new Error("This account has already been sold and transferred. Sold accounts cannot be edited.");
      }

      if (originalStatus === "in_escrow") {
        throw new Error("This account is currently locked in active escrow and cannot be edited.");
      }

      if (!title.trim()) {
        throw new Error("Please enter a listing title for your eFootball squad.");
      }

      if (!price || Number(price) < 100) {
        throw new Error("Listing price must be at least 100 KES.");
      }

      if (!overallStrength || Number(overallStrength) < 2000) {
        throw new Error("Overall Team Strength (OVR) is required and must be at least 2000 (e.g. 3120).");
      }

      if (status !== "draft" && images.length === 0) {
        throw new Error("Please upload at least one squad screenshot before submitting for review or keeping live, or switch Status to Draft.");
      }

      const coins = coinBalance ? Number(coinBalance) : 0;
      const epics = epicCount ? Number(epicCount) : 0;
      const keyPlayersArray = keyPlayersInput
        .split(",")
        .map((p) => p.trim())
        .filter((p) => p.length > 0);
      const coach = managerName.trim();
      const finalDescription = `${title.trim()} - Verified ${platform.replace(/_/g, " ")} eFootball account with ${overallStrength} OVR collective strength${epics > 0 ? `, ${epics} Epic cards` : ""}, ${coins.toLocaleString()} eFootball coins${coach ? `, managed by ${coach}` : ""}. Buyer protection and the ${escrowInspectionHours}-hour inspection apply only to orders placed from a published listing and paid through eFootballMarket checkout.`;

      const payload = {
        title: title.trim(),
        description: finalDescription,
        price: Number(price),
        platform,
        overall_team_strength: Number(overallStrength),
        epic_players_count: epics,
        coin_balance: coins,
        manager_name: coach || null,
        formation: formation.trim() || null,
        key_players_list: keyPlayersArray,
        konami_id_status: konamiStatus,
        linked_email_status:
          konamiStatus === "unlinked"
            ? "buyer_email_bindable"
            : "transferable_full_access",
        allows_swap: false,
        swap_preferences: null,
        status,
        image_urls: images.map((img) => img.url),
      };

      const res = await fetch(`/api/listings/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to update listing. Please verify your details.");
      }

      setSuccessMessage("Listing updated successfully! Redirecting...");
      setTimeout(() => {
        router.push(status === "draft" ? "/dashboard/seller" : `/listings/${id}`);
      }, 900);
    } catch (err: any) {
      setError(err.message || "Failed to update listing.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (originalStatus === "sold") {
      setError("Cannot delete an account that has already been sold.");
      return;
    }

    if (originalStatus === "in_escrow") {
      setError("Cannot delete an account currently locked in an active escrow transaction.");
      return;
    }

    setDeleting(true);
    setError("");

    try {
      const res = await fetch(`/api/listings/${id}`, {
        method: "DELETE",
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to delete listing.");
      }

      router.push("/dashboard/seller");
    } catch (err: any) {
      setError(err.message || "Failed to delete listing.");
      setDeleting(false);
      setConfirmingDelete(false);
    }
  };

  if (initialLoading || authLoading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center space-y-4">
        <Loader2 className="w-8 h-8 text-sx-green-text animate-spin" />
        <p className="text-sm text-sx-muted">Loading listing details...</p>
      </div>
    );
  }

  // Guard: If account was sold or is currently locked in escrow, disallow editing
  if (originalStatus === "sold" || originalStatus === "in_escrow") {
    const isSold = originalStatus === "sold";
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-12 w-full space-y-6">
        <Link
          href="/dashboard/seller"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-sx-muted hover:text-sx-green-text transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Seller Dashboard</span>
        </Link>

        <div className="rounded-3xl bg-sx-canvas border border-sx-border p-6 sm:p-8 shadow-2xl text-center space-y-5">
          <div className="w-16 h-16 rounded-3xl bg-sx-stone border border-sx-border-strong flex items-center justify-center mx-auto text-sx-green-text shadow-inner">
            <Lock className="w-8 h-8 text-sx-green-text" />
          </div>

          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border bg-sx-green-tint text-sx-green-text border-sx-green-border mb-2">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isSold ? "ACCOUNT SOLD & DELIVERED" : "LOCKED UNDER ACTIVE ESCROW"}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-sx-ink font-display">
              {isSold ? "This Account Has Been Sold" : "Active Escrow Transaction in Progress"}
            </h1>
            <p className="text-xs sm:text-sm text-sx-ink-soft max-w-lg mx-auto leading-relaxed">
              {isSold
                ? "This eFootball squad has been sold and ownership has transferred to the buyer. Sold listings are permanently locked to preserve escrow audit history and protect buyer security."
                : "This eFootball squad is currently locked under an active escrow order. Listing details, pricing, and squad attributes cannot be modified during trade inspection."}
            </p>
          </div>

          {/* Account Mini-Card */}
          <div className="p-4 rounded-2xl bg-pitch-card border border-pitch-border text-left space-y-2">
            <span className="text-[10px] text-sx-muted uppercase font-bold tracking-wider block">Target Account</span>
            <h3 className="text-base font-bold text-sx-ink font-display">{title}</h3>
            <div className="flex flex-wrap items-center gap-3 text-xs text-sx-ink-soft">
              <span className="text-sx-green-text font-mono font-bold">KES {Number(price || 0).toLocaleString()}</span>
              <span className="text-sx-muted">|</span>
              <span>{platform.toUpperCase()}</span>
              {overallStrength && (
                <>
                  <span className="text-sx-muted">|</span>
                  <span className="text-sx-amber-text font-mono font-bold">{overallStrength} OVR</span>
                </>
              )}
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link href="/dashboard/seller">
              <Button variant="gold" size="md" className="w-full sm:w-auto font-bold cursor-pointer">
                Return to Seller Dashboard
              </Button>
            </Link>
            <Link href={`/listings/${id}`}>
              <Button variant="secondary" size="md" className="w-full sm:w-auto cursor-pointer">
                <Eye className="w-4 h-4 mr-1.5" />
                View Listing Archive
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
      {/* Navigation & Action Bar */}
      <div className="mb-6 flex items-center justify-between">
        <Link
          href={`/listings/${id}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-sx-muted hover:text-sx-ink transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Listing</span>
        </Link>
        <div className="flex items-center gap-2 flex-wrap">
          {originalStatus === "published" && (
            <ShareStatusCardButton listingId={id} squadLabel={title} variant="compact" />
          )}
          <Link href={`/listings/${id}`}>
            <Button variant="secondary" size="sm">
              <Eye className="w-3.5 h-3.5 mr-1" />
              Preview
            </Button>
          </Link>
          {confirmingDelete ? (
            <div className="flex items-center gap-1.5 rounded-full border border-sx-red-border bg-sx-red-tint px-2 py-1">
              <Button
                variant="danger"
                size="sm"
                onClick={handleDelete}
                disabled={deleting}
              >
                {deleting ? "Deleting..." : "Confirm Delete"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmingDelete(false)}
                disabled={deleting}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="text-sx-red-text hover:text-sx-red-text hover:bg-sx-red-tint"
              onClick={() => setConfirmingDelete(true)}
              disabled={deleting}
            >
              <Trash2 className="w-3.5 h-3.5 mr-1" />
              Delete
            </Button>
          )}
        </div>
      </div>

      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold text-sx-ink font-display">
          Edit eFootball Account Listing
        </h1>
        <p className="text-xs sm:text-sm text-sx-muted mt-1">
          Update squad attributes, pricing, head coach, and HD squad screenshots (up to 5 photos).
        </p>
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-xl bg-sx-red-tint border border-sx-red-border text-sx-red-text text-sm flex items-center gap-2">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div className="mb-6 p-4 rounded-xl bg-sx-green-tint border border-sx-green-border text-sx-green-text text-sm flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      <form onSubmit={handleUpdate} className="space-y-6">
        {/* Streamlined Card: Squad Details */}
        <div className="bg-sx-subtle border border-sx-border rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sx-border pb-3">
            <h2 className="text-base font-bold text-sx-ink font-display flex items-center gap-2">
              <Zap className="w-4 h-4 text-sx-green-text" />
              <span>Squad Information</span>
            </h2>
            <div className="flex items-center gap-2">
              <label className="text-[11px] font-semibold text-sx-muted">Status:</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="bg-sx-canvas border border-sx-border-strong rounded-lg px-2.5 py-1 text-xs text-sx-ink focus:outline-none focus:border-sx-green"
              >
                {originalStatus === "published" && (
                  <option value="published">Published (Live)</option>
                )}
                <option value="pending_review">Submit for admin review</option>
                <option value="draft">Draft (Hidden)</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          {/* 1. Listing Title */}
          <div className="space-y-1.5">
            <Input
              label="Listing Title"
              placeholder="e.g. 3200 OVR Squad | 105 Messi + Booster Vieira | 850 Coins"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>

          {/* 2. Grid of Core Attributes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Price (KES) */}
            <div className="space-y-1.5">
              <Input
                label="Listing Price (KES)"
                type="number"
                placeholder="e.g. 4500"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                required
              />
              <p className="text-[11px] text-sx-muted">
                Set your own asking price; these details do not determine a platform valuation.
              </p>

              {originalPrice > 0 &&
                Number(price) > 0 &&
                Number(price) <= Math.round(originalPrice * 0.9) && (
                  <div className="p-2.5 rounded-lg bg-sx-amber-tint border border-sx-amber-border text-[11px] text-sx-amber-text font-semibold">
                    -{Math.round(((originalPrice - Number(price)) / originalPrice) * 100)}% Price Drop Alert! Saving triggers instant email &amp; notification alerts to watchers + a red Price Drop badge on the market floor.
                  </div>
                )}

              <FairValueMeter
                askingPrice={Number(price) || 0}
                ovr={Number(overallStrength) || 0}
                epics={Number(epicCount) || 0}
                coins={Number(coinBalance) || 0}
                platform={platform}
                konamiStatus={konamiStatus}
                previousPrice={originalPrice || null}
                onSelectPrice={(suggested: number) => setPrice(String(suggested))}
              />

              {Number(price) > 0 && (
                <div className="mt-2 p-2.5 rounded-xl bg-sx-green-tint border border-sx-green-border text-[11px] space-y-1">
                  <div className="flex justify-between text-sx-ink-soft">
                    <span>Escrow Commission ({formatCommissionSchedule(platformFeePercent)}):</span>
                    <span className="font-semibold text-sx-amber-text">
                      KES {calculateEscrowCommission(Number(price), platformFeePercent).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-sx-ink border-t border-sx-green-border pt-1">
                    <span>Estimated Net Seller Proceeds (withdrawals paused):</span>
                    <span className="text-sx-green-text font-mono">
                      KES {(Number(price) - calculateEscrowCommission(Number(price), platformFeePercent)).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-[10px] text-sx-muted mt-0.5">
                    {platformFeePercent > 0
                      ? `Tiered fee: KES 50 (min) to KES ${getCommissionCap(platformFeePercent).toLocaleString()} (max) platform custody & inspection protection.`
                      : "Promotional 0% commission active — you keep 100% of the sale price."}
                  </p>
                </div>
              )}
            </div>

            {/* Gaming Platform */}
            <div>
              <label className="block text-xs font-medium text-sx-ink-soft mb-1.5">Gaming Platform</label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                className="w-full bg-pitch-card border border-pitch-border rounded-lg px-3 py-2 text-xs text-sx-ink-soft focus:outline-none focus:border-brand-500"
              >
                <option value="android">Android Mobile</option>
                <option value="ios">iOS Mobile</option>
                <option value="pc_steam">PC / Steam</option>
                <option value="playstation_4">PlayStation 4</option>
                <option value="playstation_5">PlayStation 5</option>
                <option value="xbox_one">Xbox One</option>
                <option value="xbox_series_x">Xbox Series X/S</option>
              </select>
              <p className="text-[11px] text-sx-muted mt-1">Select the device OS this squad is played on.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
            {/* Overall Team Strength (OVR) */}
            <div className="space-y-1">
              <Input
                label="Overall Team Strength (OVR)"
                type="number"
                placeholder="e.g. 3120"
                value={overallStrength}
                onChange={(e) => setOverallStrength(e.target.value)}
                required
              />
              <div className="flex items-center gap-1 text-[10px] text-sx-muted pt-0.5">
                <span>Quick:</span>
                <button
                  type="button"
                  onClick={() => setOverallStrength("3120")}
                  className="px-1.5 py-0.5 rounded bg-pitch-card border border-pitch-border text-sx-ink-soft hover:text-sx-amber-text"
                >
                  3120
                </button>
                <button
                  type="button"
                  onClick={() => setOverallStrength("3150")}
                  className="px-1.5 py-0.5 rounded bg-pitch-card border border-pitch-border text-sx-ink-soft hover:text-sx-amber-text"
                >
                  3150
                </button>
                <button
                  type="button"
                  onClick={() => setOverallStrength("3200")}
                  className="px-1.5 py-0.5 rounded bg-pitch-card border border-pitch-border text-sx-ink-soft hover:text-sx-amber-text"
                >
                  3200
                </button>
              </div>
            </div>

            {/* Number of eFootball Coins */}
            <div className="space-y-1">
              <Input
                label="Number of eFootball Coins"
                type="number"
                placeholder="e.g. 850"
                value={coinBalance}
                onChange={(e) => setCoinBalance(e.target.value)}
              />
              <div className="flex items-center gap-1 text-[10px] text-sx-muted pt-0.5">
                <span>Quick:</span>
                <button
                  type="button"
                  onClick={() => setCoinBalance("0")}
                  className="px-1.5 py-0.5 rounded bg-pitch-card border border-pitch-border text-sx-ink-soft hover:text-sx-amber-text"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => setCoinBalance("500")}
                  className="px-1.5 py-0.5 rounded bg-pitch-card border border-pitch-border text-sx-ink-soft hover:text-sx-amber-text"
                >
                  500
                </button>
                <button
                  type="button"
                  onClick={() => setCoinBalance("1500")}
                  className="px-1.5 py-0.5 rounded bg-pitch-card border border-pitch-border text-sx-ink-soft hover:text-sx-amber-text"
                >
                  1500
                </button>
              </div>
            </div>

            {/* Head Coach / Manager */}
            <div className="space-y-1">
              <Input
                label="Head Coach / Manager"
                placeholder="e.g. Xabi Alonso 88 or Beckenbauer"
                value={managerName}
                onChange={(e) => setManagerName(e.target.value)}
              />
              <div className="flex flex-wrap items-center gap-1 text-[10px] text-sx-muted pt-0.5">
                <span>Quick:</span>
                {POPULAR_META_MANAGERS.slice(0, 4).map((mgr) => (
                  <button
                    key={mgr}
                    type="button"
                    onClick={() => setManagerName(mgr)}
                    className="px-1.5 py-0.5 rounded bg-pitch-card border border-pitch-border text-sx-ink-soft hover:text-sx-amber-text cursor-pointer"
                  >
                    {mgr}
                  </button>
                ))}
              </div>
              {suggestCanonicalListingText(managerName) && (
                <button
                  type="button"
                  onClick={() => setManagerName(suggestCanonicalListingText(managerName)!)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sx-amber-tint border border-sx-amber-border text-[10px] font-semibold text-sx-amber-text cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Fix: {suggestCanonicalListingText(managerName)}</span>
                </button>
              )}
            </div>
          </div>

          {/* Epics, Formation, Key Players, Konami Link Status & Swap Preferences */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
            <Input
              label="Epic / Big Time Cards"
              type="number"
              placeholder="e.g. 12"
              value={epicCount}
              onChange={(e) => setEpicCount(e.target.value)}
            />
            <div>
              <label className="block text-xs font-medium text-sx-ink-soft mb-1.5">
                Squad Formation
              </label>
              <select
                value={formation}
                onChange={(e) => setFormation(e.target.value)}
                className="w-full bg-sx-canvas border border-sx-border-strong rounded-lg px-3 py-2 text-xs text-sx-ink focus:outline-none focus:border-sx-green"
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
            <div>
              <label className="block text-xs font-medium text-sx-ink-soft mb-1.5">
                Konami ID Link Status
              </label>
              <select
                value={konamiStatus}
                onChange={(e) => setKonamiStatus(e.target.value as any)}
                className="w-full bg-sx-canvas border border-sx-border-strong rounded-lg px-3 py-2 text-xs text-sx-ink focus:outline-none focus:border-sx-green"
              >
                <option value="unlinked">Unlinked · Clean Konami ID (Recommended)</option>
                <option value="linked_changeable">Linked · Changeable Email</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <Input
              label="Notable Players (comma-separated)"
              placeholder="e.g. Gullit, Vieira, Messi, Maldini"
              value={keyPlayersInput}
              onChange={(e) => setKeyPlayersInput(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-sx-muted">Quick-add:</span>
              {POPULAR_META_PLAYERS.slice(0, 12).map((player) => {
                const list = keyPlayersInput.split(",").map((p) => p.trim()).filter(Boolean);
                const active = list.some((p) => p.toLowerCase() === player.toLowerCase());
                return (
                  <button
                    key={player}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? list.filter((p) => p.toLowerCase() !== player.toLowerCase())
                        : [...list, player];
                      setKeyPlayersInput(next.join(", "));
                    }}
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                      active
                        ? "bg-sx-green text-white border-sx-green"
                        : "bg-pitch-card border-pitch-border text-sx-ink-soft hover:border-sx-green-border"
                    }`}
                  >
                    {active ? "✓ " : "+ "}
                    {player}
                  </button>
                );
              })}
            </div>
            {suggestCanonicalListingText(keyPlayersInput) && (
              <button
                type="button"
                onClick={() => setKeyPlayersInput(suggestCanonicalListingText(keyPlayersInput)!)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sx-amber-tint border border-sx-amber-border text-[11px] font-semibold text-sx-amber-text cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>Fix spelling: {suggestCanonicalListingText(keyPlayersInput)}</span>
              </button>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-sx-canvas border border-sx-border space-y-2.5">
            <label className="flex items-start gap-2.5 cursor-not-allowed text-xs text-sx-ink">
              <input
                type="checkbox"
                checked={false}
                disabled
                className="mt-0.5 w-4 h-4 accent-emerald-500 cursor-not-allowed"
              />
              <span className="font-semibold inline-flex items-center gap-1.5">
                <Repeat2 className="w-3.5 h-3.5 text-sx-green-text" />
                <span>Squad Swap + Cash Top-Up (Paused)</span>
              </span>
            </label>
            <p className="text-[11px] text-sx-amber-text">Saving this listing keeps purchase checkout available, but will remove any old swap invitation. Existing swap orders need Escrow Desk review.</p>
            {allowsSwap && (
              <div className="space-y-2">
                <Input
                  label="Swap Preferences"
                  placeholder="e.g. Similar OVR + Cash Top-Up"
                  value={swapPreferences}
                  onChange={(e) => setSwapPreferences(e.target.value)}
                />
                <div className="flex flex-wrap gap-1.5">
                  {POPULAR_SWAP_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSwapPreferences(preset)}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border cursor-pointer ${
                        swapPreferences.trim() === preset
                          ? "bg-sx-green text-white border-sx-green"
                          : "bg-sx-canvas border-sx-border text-sx-ink-soft"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Section 2: Real Squad Screenshots (HD Quality, Up to 5 Images) */}
        <div className="bg-sx-subtle border border-sx-border rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-sx-border pb-3">
            <div>
              <h2 className="text-base font-bold text-sx-ink font-display flex items-center gap-2">
                <Camera className="w-4 h-4 text-sx-green-text" />
                <span>Squad Screenshots (HD Quality)</span>
              </h2>
              <p className="text-xs text-sx-muted mt-0.5">
                Upload up to 5 real in-game screenshots (Starting XI, Substitutes, Reserves &amp; Trainer). Full HD resolution is maintained.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-sx-subtle border border-sx-border text-[11px] font-mono font-bold text-sx-green-text shrink-0">
              {images.length}/5 Uploaded
            </span>
          </div>

          {/* Hidden File Input */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png, image/jpeg, image/webp"
            multiple
            className="hidden"
            onChange={handleFileChange}
          />

          {/* Drag & Drop Upload Zone */}
          {images.length < 5 && (
            <div
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onClick={() => fileInputRef.current?.click()}
              className={`p-6 sm:p-8 rounded-2xl border-2 border-dashed text-center cursor-pointer transition duration-200 flex flex-col items-center justify-center gap-2 ${
                isDragOver
                  ? "border-emerald-500 bg-sx-green-tint"
                  : "border-sx-border-strong hover:border-emerald-500/60 bg-sx-subtle hover:bg-sx-subtle"
              }`}
            >
              {uploadingImages ? (
                <div className="flex flex-col items-center gap-2 py-4">
                  <Loader2 className="w-8 h-8 text-sx-green-text animate-spin" />
                  <p className="text-xs text-sx-ink-soft font-medium">Processing &amp; uploading screenshots in HD...</p>
                </div>
              ) : (
                <>
                  <div className="w-12 h-12 rounded-2xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text mb-1">
                    <UploadCloud className="w-6 h-6" />
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-sx-ink">
                    Click to browse or drag &amp; drop squad screenshots here
                  </p>
                  <p className="text-[11px] text-sx-muted">
                    PNG, JPG, or WebP up to 10MB each | Full HD quality preserved
                  </p>
                </>
              )}
            </div>
          )}

          {uploadError && (
            <div className="p-3 rounded-xl bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}

          {/* Image Thumbnails Grid */}
          {images.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2">
              {images.map((img, idx) => (
                <div
                  key={img.url}
                  className={`group relative rounded-xl overflow-hidden aspect-[16/10] bg-sx-subtle border ${
                    idx === 0 ? "border-emerald-500 ring-2 ring-emerald-500/20" : "border-sx-border"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.url}
                    alt={`Squad screenshot ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />

                  {/* Primary Cover Badge */}
                  {idx === 0 ? (
                    <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-sx-green text-white font-black text-[9px] flex items-center gap-1 shadow-md">
                      <Star className="w-2.5 h-2.5 fill-current" />
                      <span>Cover</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSetPrimaryCover(idx)}
                      className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-black/80 hover:bg-sx-green text-white font-bold text-[9px] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                    >
                      Set Cover
                    </button>
                  )}

                  {/* Delete Button */}
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(idx)}
                    className="absolute top-1.5 right-1.5 p-1 rounded-md bg-rose-600/90 text-white hover:bg-rose-500 transition-colors shadow-md"
                    title="Remove screenshot"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-end gap-3 pt-4">
          <Link href={`/listings/${id}`}>
            <Button type="button" variant="secondary">
              Cancel
            </Button>
          </Link>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={saving || uploadingImages}
            isLoading={saving}
            className="bg-sx-green hover:bg-sx-green-hover text-white font-extrabold text-sm px-6 py-3 rounded-xl shadow-lg shadow-emerald-950/40"
          >
            <Save className="w-4 h-4 mr-2" />
            {saving ? "Saving Changes..." : "Save Changes"}
          </Button>
        </div>
      </form>
    </div>
  );
}

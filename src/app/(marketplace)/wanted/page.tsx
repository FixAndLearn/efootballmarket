"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { AdBanner } from "@/components/common/AdBanner";
import { QuietAlertOptIn } from "@/components/common/QuietAlertOptIn";
import { useAuth } from "@/hooks/useAuth";
import { formatCurrency, getPlatformLabel, getPlaystyleLabel } from "@/lib/utils";
import { normalizePhoneNumber } from "@/lib/utils/phone";
import { Platform, Playstyle, WantedRequest } from "@/types/database";
import {
  Target,
  PlusCircle,
  ShieldCheck,
  Zap,
  Filter,
  CheckCircle2,
  X,
  Smartphone,
  Sparkles,
  Search,
  Users,
  Clock,
  ArrowRight,
  AlertCircle,
  RefreshCw,
  Star,
} from "lucide-react";
import Link from "next/link";

export default function WantedBoardPage() {
  const { displayName, profile } = useAuth();
  const [requests, setRequests] = useState<WantedRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const [platformFilter, setPlatformFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);

  // New Request Form State
  const [buyerName, setBuyerName] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [reqTitle, setReqTitle] = useState("");
  const [reqDescription, setReqDescription] = useState("");
  const [reqMinOvr, setReqMinOvr] = useState("");
  const [reqPlatform, setReqPlatform] = useState<Platform>("android");
  const [reqPlaystyle, setReqPlaystyle] = useState<Playstyle>("quick_counter");
  const [reqBudget, setReqBudget] = useState("");
  const [reqKeyPlayers, setReqKeyPlayers] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (displayName) setBuyerName((prev) => prev || displayName);
    if (profile?.phone_number) setBuyerPhone((prev) => prev || profile.phone_number || "");
  }, [displayName, profile?.phone_number]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const plat = params.get("platform") as Platform | null;
    const style = params.get("playstyle") as Playstyle | null;
    const minStr = params.get("minStrength");
    const maxBudget = params.get("maxPrice");
    const search = params.get("search");
    const shouldOpen = params.get("post") === "1";

    const validPlatforms = new Set<Platform>([
      "android",
      "ios",
      "pc_steam",
      "playstation_4",
      "playstation_5",
      "xbox_one",
      "xbox_series_x",
    ]);
    const validPlaystyles = new Set<Playstyle>([
      "possession",
      "quick_counter",
      "long_ball_counter",
      "out_wide",
      "long_ball",
    ]);

    if (plat && validPlatforms.has(plat)) {
      setReqPlatform(plat);
    }
    if (style && validPlaystyles.has(style)) {
      setReqPlaystyle(style);
    }
    if (minStr && /^\d+$/.test(minStr)) {
      setReqMinOvr(minStr);
    }
    if (maxBudget && /^\d+$/.test(maxBudget)) {
      setReqBudget(maxBudget);
    }
    if (search) {
      setReqKeyPlayers(search);
      setSearchQuery(search);
    }

    if (plat || minStr || search || maxBudget) {
      const parts: string[] = ["Looking for"];
      if (plat && validPlatforms.has(plat)) {
        parts.push(getPlatformLabel(plat).replace(" Mobile", ""));
      }
      if (minStr && /^\d+$/.test(minStr)) {
        parts.push(`${minStr}+ OVR`);
      }
      if (search) {
        parts.push(`with ${search}`);
      } else {
        parts.push("eFootball Squad");
      }
      if (maxBudget && /^\d+$/.test(maxBudget)) {
        parts.push(`around KES ${Number(maxBudget).toLocaleString("en-KE")}`);
      }
      setReqTitle((prev) => prev || parts.join(" "));
    }

    if (shouldOpen) {
      setIsModalOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!isModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isModalOpen]);

  const fetchRequests = useCallback(async () => {
    try {
      setLoading(true);
      setFetchError("");
      const url =
        platformFilter !== "all"
          ? `/api/wanted?platform=${encodeURIComponent(platformFilter)}`
          : "/api/wanted";
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not load buyer requests.");
      }
      setRequests(Array.isArray(data.requests) ? data.requests : []);
    } catch (err: any) {
      setFetchError(err?.message || "Unable to load buyer requests right now.");
    } finally {
      setLoading(false);
    }
  }, [platformFilter]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    if (!reqTitle.trim() || !reqBudget) {
      setFormError("Request title and KES budget are required.");
      return;
    }

    const budgetNum = parseInt(reqBudget, 10);
    if (!budgetNum || budgetNum < 200) {
      setFormError("Please enter a valid budget of at least KES 200.");
      return;
    }

    const normPhone = normalizePhoneNumber(buyerPhone);
    if (!normPhone.isValid) {
      setFormError("Enter a valid Kenyan mobile / WhatsApp number (e.g. 0712 345 678) so sellers can pitch matching squads.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/wanted", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          buyer_name: buyerName.trim() || "Verified Buyer",
          buyer_phone: normPhone.international,
          title: reqTitle.trim(),
          description: reqDescription.trim(),
          min_overall_rating: parseInt(reqMinOvr, 10) || 3000,
          preferred_platform: reqPlatform,
          target_playstyle: reqPlaystyle,
          budget_kes: budgetNum,
          key_players_wanted: reqKeyPlayers
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to post request");
      }

      setSubmitSuccess(true);
      setTimeout(() => {
        setIsModalOpen(false);
        setSubmitSuccess(false);
        setReqTitle("");
        setReqDescription("");
        setReqBudget("");
        setReqKeyPlayers("");
        fetchRequests();
      }, 1500);
    } catch (err: any) {
      setFormError(err.message || "Failed to submit request.");
    } finally {
      setSubmitting(false);
    }
  };

  const filteredRequests = requests.filter((r) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      r.title.toLowerCase().includes(q) ||
      r.description.toLowerCase().includes(q) ||
      r.key_players_wanted?.some((p) => p.toLowerCase().includes(q))
    );
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 pb-24 md:pb-12 w-full">
      {/* Hero Header */}
      <div className="relative rounded-2xl store-panel p-6 sm:p-9 mb-8 overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center opacity-20 pointer-events-none"
          style={{ backgroundImage: "url('/images/sx-cat-budget.jpg')" }}
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              "linear-gradient(to right, var(--sx-canvas) 0%, color-mix(in srgb, var(--sx-canvas) 92%, transparent) 60%, color-mix(in srgb, var(--sx-canvas) 65%, transparent) 100%)",
          }}
        />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="max-w-2xl space-y-2.5">
            <span className="inline-block px-2.5 py-0.5 rounded bg-sx-amber-tint border border-amber-500/35 text-[11px] font-mono font-bold text-sx-amber-text uppercase">
              Buyer Wanted Board
            </span>
            <h1 className="text-2xl sm:text-4xl font-bold text-sx-ink font-display tracking-tight">
              Buyers Looking for Specific Squads
            </h1>
            <p className="text-xs sm:text-sm text-sx-ink-soft leading-relaxed">
              Post the exact Collective Strength, Epic cards, and KES budget you want—or pitch your matching squad to verified Kenyan buyers via Till <strong className="text-sx-green-text">1572931</strong>.
            </p>
          </div>

          <div className="shrink-0 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <Button
              variant="gold"
              size="md"
              onClick={() => setIsModalOpen(true)}
            >
              <PlusCircle className="w-4 h-4" />
              <span>Post Squad Request</span>
            </Button>
            <Link href="/seller/create-listing">
              <Button variant="secondary" size="md" className="w-full">
                List a Squad
              </Button>
            </Link>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 mb-8">
        {/* Platform Tabs - Clean wrapped layout without horizontal sliding scrollbar */}
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: "all", label: "All Platforms" },
            { id: "android", label: "Android" },
            { id: "ios", label: "iOS (Apple)" },
            { id: "pc_steam", label: "Steam / PC" },
            { id: "playstation_5", label: "PlayStation" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPlatformFilter(tab.id)}
              className={`inline-flex items-center justify-center h-9 px-3.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                platformFilter === tab.id
                  ? "bg-sx-green hover:bg-sx-green-hover text-white font-bold shadow-sm"
                  : "bg-pitch-surface border border-pitch-border text-sx-ink-soft hover:text-sx-ink hover:border-sx-border-strong"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative w-full sm:w-64 shrink-0">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-sx-muted pointer-events-none" />
          <input
            type="text"
            placeholder="Search wanted players or OVR..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-9 pl-9 pr-3.5 rounded-full bg-pitch-surface border border-pitch-border text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
          />
        </div>
      </div>

      {/* Requests Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-64 rounded-2xl bg-pitch-surface border border-pitch-border animate-pulse" />
          ))}
        </div>
      ) : fetchError ? (
        <div className="rounded-2xl bg-sx-red-tint border border-sx-red-border p-6 text-center space-y-3">
          <AlertCircle className="w-7 h-7 text-sx-red-text mx-auto" />
          <p className="text-sm font-bold text-sx-ink">{fetchError}</p>
          <Button variant="secondary" size="sm" onClick={() => fetchRequests()}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </Button>
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="rounded-2xl bg-sx-subtle border border-sx-border p-6 sm:p-7 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          <div className="md:col-span-7 space-y-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sx-amber-text">
              <Target className="w-4 h-4" />
              <span>No open requests right now</span>
            </span>
            <h3 className="text-base sm:text-lg font-bold text-sx-ink font-display">
              Post the squad you want — or get alerted when sellers receive new requests
            </h3>
            <p className="text-xs text-sx-muted max-w-lg leading-relaxed">
              Buyers can post their target OVR, players, and KES budget for free. Sellers can also leave their number below to get alerted when new buyer requests arrive.
            </p>
            <div className="pt-1 max-w-md">
              <QuietAlertOptIn topic="buyer_requests" />
            </div>
          </div>
          <div className="md:col-span-5 md:border-l md:border-sx-border md:pl-6 flex flex-col gap-2.5">
            <Button variant="primary" size="md" onClick={() => setIsModalOpen(true)}>
              <PlusCircle className="w-4 h-4" />
              <span>Post Your Squad Request</span>
            </Button>
            <Link href="/browse">
              <Button variant="outline" size="md" className="w-full">
                <span>Browse Available Squads</span>
              </Button>
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredRequests.map((req) => (
            <div
              key={req.id}
              className="bg-pitch-surface border border-pitch-border hover:border-sx-amber-border rounded-2xl p-6 flex flex-col justify-between shadow-xl transition duration-300 group hover:-translate-y-1"
            >
              <div className="space-y-4">
                {/* Header Pills */}
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="brand" size="sm">
                    {getPlatformLabel(req.preferred_platform)}
                  </Badge>
                  <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sx-amber-tint border border-sx-amber-border text-[11px] font-bold text-sx-amber-text">
                    <Zap className="w-3 h-3 text-sx-amber-text fill-amber-400" />
                    <span>Min OVR {req.min_overall_rating}+</span>
                  </div>
                </div>

                {/* Title & Description */}
                <div>
                  <h3 className="text-base font-bold text-sx-ink line-clamp-2 group-hover:text-sx-amber-text transition-colors">
                    {req.title}
                  </h3>
                  <p className="text-xs text-sx-ink-soft mt-1.5 line-clamp-2 leading-relaxed">
                    {req.description}
                  </p>
                </div>

                {/* Target Playstyle & Key Players */}
                <div className="space-y-2">
                  <div className="text-[11px] text-sx-muted flex items-center gap-1.5">
                    <span className="font-semibold text-sx-ink-soft">Playstyle:</span>
                    <span className="text-sx-ink-soft">{getPlaystyleLabel(req.target_playstyle)}</span>
                  </div>

                  {req.key_players_wanted && req.key_players_wanted.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {req.key_players_wanted.map((player, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-pitch-card border border-pitch-border text-[10px] font-semibold text-sx-amber-text"
                        >
                          <Star className="w-2.5 h-2.5 fill-current shrink-0" />
                          <span>{player}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Footer with Budget & Contact CTA */}
              <div className="mt-6 pt-4 border-t border-pitch-border/60 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[10px] text-sx-muted uppercase font-semibold block">Buyer Budget</span>
                    <span className="text-lg font-extrabold text-sx-green-text font-display">
                      {formatCurrency(req.budget_kes, "KES")}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-sx-muted block">Requested by</span>
                    <span className="text-xs font-bold text-sx-ink-soft">{req.buyer_name}</span>
                  </div>
                </div>

                <Link
                  href="/seller/create-listing"
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sx-green hover:bg-sx-green-hover text-white font-bold text-xs transition-colors"
                >
                  <span>List a Matching Squad</span>
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Escrow Guarantee Safety Banner */}
      <div className="mt-12 bg-sx-stone border border-sx-green-border rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-sx-ink">Safe Trading Protocol for Wanted Deals</h4>
            <p className="text-xs text-sx-ink-soft">
              Never send credentials or money directly on WhatsApp. Buyer protection applies only when a buyer places and pays for an order through checkout on a published listing.
            </p>
          </div>
        </div>
        <Link href="/seller/create-listing" className="shrink-0">
          <Button variant="gold" size="sm" className="w-full text-xs font-bold">
            Create Protected Listing
          </Button>
        </Link>
      </div>

      {/* Buyer request board utility screen — ads disabled */}
      <AdBanner
        slot="wanted_bottom"
        format="horizontal"
        hasContent={false}
      />

      {/* Post Wanted Request Modal */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Post Desired Account Request"
          onClick={() => setIsModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-sx-canvas border border-sx-border rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="p-6 border-b border-pitch-border bg-pitch-card flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sx-amber-tint text-sx-amber-text flex items-center justify-center">
                  <Target className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-sx-ink">Post Desired Account Request</h3>
                  <p className="text-xs text-sx-muted">Kenyan sellers will pitch matching squads to you.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-sx-muted hover:text-sx-ink hover:bg-sx-stone"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRequest} className="p-6 overflow-y-auto space-y-4">
              {submitSuccess ? (
                <div className="p-4 rounded-2xl bg-sx-green-tint border border-emerald-500 text-sx-green-text text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 mx-auto text-sx-green-text" />
                  <h4 className="text-sm font-bold">Request Posted Live!</h4>
                  <p className="text-xs">Sellers can now reach out with matching eFootball accounts.</p>
                </div>
              ) : (
                <>
                  {formError && (
                    <div className="p-3 rounded-xl bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs">
                      {formError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label="Your Name / Nickname"
                      placeholder="e.g. Brian O."
                      value={buyerName}
                      onChange={(e) => setBuyerName(e.target.value)}
                      required
                    />
                    <Input
                      label="Your Phone / WhatsApp"
                      placeholder="e.g. +254 712 345 678"
                      value={buyerPhone}
                      onChange={(e) => setBuyerPhone(e.target.value)}
                      required
                    />
                  </div>

                  <Input
                    label="Request Title"
                    placeholder="e.g. Looking for 3200+ OVR with Blitz Curler Son + Vieira"
                    value={reqTitle}
                    onChange={(e) => setReqTitle(e.target.value)}
                    required
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-sx-ink-soft mb-1">Platform</label>
                      <select
                        value={reqPlatform}
                        onChange={(e) => setReqPlatform(e.target.value as Platform)}
                        className="w-full bg-pitch-card border border-pitch-border rounded-lg px-3 py-2 text-xs text-sx-ink-soft focus:outline-none focus:border-sx-green"
                      >
                        <option value="android">Android</option>
                        <option value="ios">iOS (Apple)</option>
                        <option value="pc_steam">Steam / PC</option>
                        <option value="playstation_5">PlayStation</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-sx-ink-soft mb-1">Playstyle</label>
                      <select
                        value={reqPlaystyle}
                        onChange={(e) => setReqPlaystyle(e.target.value as Playstyle)}
                        className="w-full bg-pitch-card border border-pitch-border rounded-lg px-3 py-2 text-xs text-sx-ink-soft focus:outline-none focus:border-sx-green"
                      >
                        <option value="quick_counter">Quick Counter</option>
                        <option value="possession">Possession</option>
                        <option value="long_ball_counter">Long Ball Counter</option>
                        <option value="out_wide">Out Wide</option>
                      </select>
                    </div>

                    <Input
                      label="Min OVR Rating"
                      type="number"
                      placeholder="e.g. 3150"
                      value={reqMinOvr}
                      onChange={(e) => setReqMinOvr(e.target.value)}
                    />
                  </div>

                  <Input
                    label="Maximum Cash Budget (KES)"
                    type="number"
                    placeholder="e.g. 3500"
                    value={reqBudget}
                    onChange={(e) => setReqBudget(e.target.value)}
                    required
                  />

                  <Input
                    label="Key Epics / Players Wanted (Comma separated)"
                    placeholder="e.g. Blitz Curler Son, 105 Messi, Vieira, Gullit"
                    value={reqKeyPlayers}
                    onChange={(e) => setReqKeyPlayers(e.target.value)}
                  />

                  <div>
                    <label className="block text-xs font-medium text-sx-ink-soft mb-1">Specific Requirements</label>
                    <textarea
                      rows={2}
                      placeholder="e.g. Prefer clean email link with at least 500 spare coins. Ready to buy today."
                      value={reqDescription}
                      onChange={(e) => setReqDescription(e.target.value)}
                      className="w-full bg-pitch-card border border-pitch-border rounded-lg p-3 text-xs text-sx-ink-soft focus:outline-none focus:border-sx-green"
                    />
                  </div>

                  <div className="pt-2">
                    <Button
                      type="submit"
                      variant="gold"
                      size="lg"
                      className="w-full font-bold"
                      isLoading={submitting}
                    >
                      Publish Wanted Request
                    </Button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

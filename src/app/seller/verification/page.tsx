"use client";

import { Button } from "@/components/ui/Button";
import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  CircleHelp,
  Gamepad2,
  LockKeyhole,
  MessageCircle,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { isKenyanMobileNumber } from "@/lib/utils/phone";
import { useRouter } from "next/navigation";

type VerificationRequest = {
  id: string;
  game_display_name: string;
  game_platform: string;
  seller_note: string | null;
  status: string;
  admin_note: string | null;
  created_at: string;
};

type VerificationData = {
  profile: { username: string; phone_number: string; is_efm_trust_verified: boolean } | null;
  requests: VerificationRequest[];
};

const statusLabels: Record<string, string> = {
  pending: "In the queue",
  under_review: "Being reviewed",
  needs_info: "One more detail needed",
  approved: "EFM Trust-Checked",
  rejected: "Not approved yet",
  revoked: "Badge removed",
};

function SellerVerificationContent() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const accountId = user?.id;
  const requestEpoch = useRef(0);
  const [data, setData] = useState<VerificationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [gameDisplayName, setGameDisplayName] = useState("");
  const [platform, setPlatform] = useState("android");
  const [sellerNote, setSellerNote] = useState("");
  const [agreesToLiveCheck, setAgreesToLiveCheck] = useState(false);

  const loadStatus = useCallback(async () => {
    const epoch = ++requestEpoch.current;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/seller-verification", { cache: "no-store" });
      if (epoch !== requestEpoch.current) return;
      if (response.status === 401) {
        router.push("/login?redirect=/seller/verification");
        return;
      }
      const result = await response.json().catch(() => ({}));
      if (epoch !== requestEpoch.current) return;
      if (!response.ok) throw new Error(result.error || "Could not load your verification status.");
      if (!result.profile || !Array.isArray(result.requests)) throw new Error("Incomplete verification status. Please retry.");
      setData(result);
      if (result.requests[0]?.status === "needs_info") {
        setGameDisplayName(result.requests[0].game_display_name);
        setPlatform(result.requests[0].game_platform);
        setSellerNote(result.requests[0].seller_note || "");
      }
    } catch (err) {
      if (epoch === requestEpoch.current) setError(err instanceof Error ? err.message : "Could not load your verification status.");
    } finally {
      if (epoch === requestEpoch.current) setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const epochRef = requestEpoch;
    epochRef.current++;
    setData(null);
    setLoading(true);
    setSuccess("");
    setError("");
    setGameDisplayName("");
    setSellerNote("");
    setSubmitting(false);
    if (!authLoading && !accountId) {
      router.push("/login?redirect=/seller/verification");
      return;
    }
    if (!authLoading && accountId) void loadStatus();
    return () => { epochRef.current++; };
  }, [authLoading, accountId, loadStatus, router]);

  const latestRequest = data?.requests?.[0] || null;
  const phone = data?.profile?.phone_number || "";
  const hasPhone = Boolean(phone && phone !== "+254700000000" && isKenyanMobileNumber(phone));
  const activeRequest = latestRequest && ["pending", "under_review"].includes(latestRequest.status);
  const isVerified = Boolean(data?.profile?.is_efm_trust_verified);

  const submitRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    const epoch = requestEpoch.current;
    setSubmitting(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/seller-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameDisplayName, platform, sellerNote, agreesToLiveCheck }),
      });
      const result = await response.json().catch(() => ({}));
      if (epoch !== requestEpoch.current) return;
      if (!response.ok) throw new Error(result.error || "Could not submit your request.");
      setSuccess(result.resubmitted
        ? "Your existing request was updated and returned to the review queue."
        : "Request received. We’ll contact you using the number saved in your profile.");
      setGameDisplayName("");
      setSellerNote("");
      setAgreesToLiveCheck(false);
      setSubmitting(false);
      await loadStatus();
    } catch (err) {
      if (epoch === requestEpoch.current) setError(err instanceof Error ? err.message : "Could not submit your request.");
    } finally {
      if (epoch === requestEpoch.current) setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="py-24 text-center text-sm text-sx-muted">Loading your trust-check portal…</div>;
  }
  if (!data) {
    return <main className="mx-auto max-w-4xl px-4 py-16" role="alert"><h1 className="text-xl font-bold text-sx-ink">Trust-check status unavailable</h1><p className="mt-2 text-sm text-sx-red-text">{error || "Could not verify this account’s status."}</p><Button type="button" variant="outline" size="sm" className="mt-4" onClick={() => void loadStatus()}>Retry</Button></main>;
  }

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 pb-28 sm:px-6 sm:py-10 sm:pb-12 lg:px-8">
      <Link href="/dashboard/seller" className="inline-flex items-center gap-2 text-xs font-semibold text-sx-muted hover:text-sx-ink">
        <ArrowLeft className="h-4 w-4" /> Seller dashboard
      </Link>

      <section className="relative overflow-hidden rounded-3xl border border-sx-green-border bg-gradient-to-br from-sx-green-tint via-pitch-surface to-pitch-card p-5 shadow-xl sm:p-8">
        <div className="pointer-events-none absolute -right-10 -top-10 h-56 w-56 rounded-full bg-sx-green-tint blur-3xl" />
        <div className="relative flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-sx-green-border bg-sx-green-tint text-sx-green-text">
            <BadgeCheck className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-sx-green-text"><Sparkles className="h-3 w-3" /> eFootballMarket trust check</span>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-sx-ink sm:text-3xl">Earn the EFM Checked mark</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-sx-muted">A lightweight seller review—no national ID upload, no passwords, and no OTPs. We verify your seller contact and arrange a quick live in-game ownership check.</p>
          </div>
        </div>

        <div className="relative mt-6 grid gap-3 sm:grid-cols-3">
          {[
            { title: "Your contact", text: "We use the M-Pesa/WhatsApp number already saved to your profile.", icon: MessageCircle },
            { title: "Your game profile", text: "Tell us your in-game display name and platform—never your login details.", icon: Gamepad2 },
            { title: "Quick live check", text: "Our team arranges a short WhatsApp or screen-share check. You stay in control.", icon: ShieldCheck },
          ].map((item) => {
            const Icon = item.icon;
            return <div key={item.title} className="rounded-2xl border border-pitch-border bg-sx-canvas/90 p-4">
              <Icon className="h-4 w-4 text-sx-green-text" />
              <p className="mt-2 text-xs font-bold text-sx-ink">{item.title}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-sx-muted">{item.text}</p>
            </div>;
          })}
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-5 rounded-3xl border border-pitch-border bg-pitch-surface p-5 sm:p-7">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-sx-green-text">Your request</p>
            <h2 className="mt-1 text-lg font-bold text-sx-ink">Verification status</h2>
          </div>

          {error && <div role="alert" className="rounded-xl border border-sx-red-border bg-sx-red-tint p-3 text-xs text-sx-red-text">{error} {!data && <button type="button" onClick={() => void loadStatus()} className="ml-2 font-bold underline">Retry</button>}</div>}
          {success && <div role="status" className="rounded-xl border border-sx-green-border bg-sx-green-tint p-3 text-xs text-sx-green-text">{success}</div>}

          {isVerified && (
            <div className="flex items-start gap-3 rounded-2xl border border-sx-green-border bg-sx-green-tint p-4">
              <BadgeCheck className="mt-0.5 h-5 w-5 shrink-0 text-sx-green-text" />
              <div><p className="text-sm font-bold text-sx-green-text">You’re EFM Trust-Checked</p><p className="mt-1 text-xs leading-relaxed text-sx-ink-soft">The mark appears beside your seller badge on public listings and your storefront. It confirms a contact and live ownership review—not a guarantee of every listing.</p></div>
            </div>
          )}

          {!isVerified && activeRequest && (
            <div className="rounded-2xl border border-sx-amber-border bg-sx-amber-tint p-4">
              <p className="text-sm font-bold text-sx-amber-text">{statusLabels[latestRequest.status]}</p>
              <p className="mt-1 text-xs text-sx-ink-soft">Request for <strong className="text-sx-ink">{latestRequest.game_display_name}</strong> · {latestRequest.game_platform}</p>
              <p className="mt-1 text-[11px] text-sx-muted">Submitted {new Date(latestRequest.created_at).toLocaleDateString()}</p>
            </div>
          )}

          {!isVerified && latestRequest?.status === "needs_info" && (
            <div className="rounded-2xl border border-sx-amber-border bg-sx-amber-tint p-4">
              <p className="text-sm font-bold text-sx-amber-text">One more detail needed</p>
              <p className="mt-1 text-xs text-sx-ink-soft">{latestRequest.admin_note || "Please update this request with the requested detail below."}</p>
            </div>
          )}

          {!isVerified && latestRequest?.status === "rejected" && (
            <div className="rounded-2xl border border-sx-red-border bg-sx-red-tint p-4">
              <p className="text-sm font-bold text-sx-red-text">We couldn’t approve this request yet</p>
              <p className="mt-1 text-xs text-sx-ink-soft">{latestRequest.admin_note || "You can review your details and apply again."}</p>
            </div>
          )}

          {isVerified || activeRequest ? null : !hasPhone ? (
            <div className="rounded-2xl border border-sx-amber-border bg-sx-amber-tint p-4">
              <p className="text-sm font-bold text-sx-amber-text">Add your M-Pesa/WhatsApp number first</p>
              <p className="mt-1 text-xs text-sx-ink-soft">We’ll use the number already in your profile to arrange the check; you don’t need to type it again here.</p>
              <Link href="/profile" className="mt-3 inline-flex min-h-10 items-center rounded-xl bg-sx-contrast px-4 text-xs font-bold text-sx-contrast-fg">Update Profile</Link>
            </div>
          ) : (
            <form onSubmit={submitRequest} className="space-y-4">
              {data?.profile?.username && <p className="rounded-xl bg-pitch-card px-3 py-2 text-xs text-sx-muted">Applying as <strong className="text-sx-ink">@{data.profile.username}</strong> · contact number on file <strong className="text-sx-ink">{phone}</strong></p>}
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-sx-ink">In-game display name</span>
                <input value={gameDisplayName} onChange={(event) => setGameDisplayName(event.target.value)} required minLength={2} maxLength={60} placeholder="The name shown on your eFootball profile" className="min-h-11 w-full rounded-xl border border-pitch-border bg-pitch-card px-3 text-sm text-sx-ink outline-none focus:border-sx-green" />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-sx-ink">Main platform</span>
                <select value={platform} onChange={(event) => setPlatform(event.target.value)} className="min-h-11 w-full rounded-xl border border-pitch-border bg-pitch-card px-3 text-sm text-sx-ink outline-none focus:border-sx-green">
                  <option value="android">Android</option><option value="ios">iPhone / iPad</option><option value="playstation">PlayStation</option><option value="steam">PC / Steam</option><option value="xbox">Xbox</option>
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-sx-ink">Anything helpful for the reviewer? <span className="font-normal text-sx-muted">Optional</span></span>
                <textarea value={sellerNote} onChange={(event) => setSellerNote(event.target.value)} maxLength={600} rows={3} placeholder="For example, a good time to reach you or a note about your listings." className="w-full rounded-xl border border-pitch-border bg-pitch-card px-3 py-2.5 text-sm text-sx-ink outline-none focus:border-sx-green" />
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-pitch-border bg-pitch-card p-3">
                <input type="checkbox" checked={agreesToLiveCheck} onChange={(event) => setAgreesToLiveCheck(event.target.checked)} required className="mt-0.5 h-4 w-4 accent-emerald-600" />
                <span className="text-[11px] leading-relaxed text-sx-muted">I agree to a short live check of my in-game profile and understand EFM will <strong className="text-sx-ink">never ask for my password, OTP, recovery code, or remote access</strong>.</span>
              </label>
              <Button type="submit" variant="primary" size="md" isLoading={submitting} className="w-full font-bold sm:w-auto"><ShieldCheck className="h-4 w-4" /> {latestRequest?.status === "needs_info" ? "Update existing request" : "Submit Trust Check request"}</Button>
            </form>
          )}

          {latestRequest?.status === "under_review" && <p className="text-[11px] text-sx-muted">We’ll notify you when the review moves forward. You don’t need to submit another request.</p>}
        </div>

        <aside className="h-fit space-y-4 rounded-3xl border border-pitch-border bg-pitch-card p-5">
          <div className="flex items-center gap-2 text-sx-ink"><LockKeyhole className="h-4 w-4 text-sx-green-text" /><h3 className="text-sm font-bold">Your privacy, first</h3></div>
          <ul className="space-y-3 text-xs leading-relaxed text-sx-muted">
            <li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-sx-green-text" />No national ID or selfie upload.</li>
            <li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-sx-green-text" />No eFootball/Konami credentials or OTPs.</li>
            <li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-sx-green-text" />The badge means EFM checked contact and arranged a live ownership demonstration—not that every squad listing is guaranteed.</li>
          </ul>
          <div className="border-t border-pitch-border pt-3 text-[11px] text-sx-muted">Need help? <Link href="/contact" className="font-semibold text-sx-green-text hover:underline">Talk to EFM support</Link>.</div>
          {latestRequest && <p className="inline-flex items-center gap-1 text-[10px] text-sx-muted"><CircleHelp className="h-3 w-3" /> Latest status: {statusLabels[latestRequest.status] || latestRequest.status}</p>}
        </aside>
      </section>
    </main>
  );
}

export default function SellerVerificationPage() {
  return <Suspense fallback={<div className="py-24 text-center text-xs text-sx-muted">Loading verification portal…</div>}><SellerVerificationContent /></Suspense>;
}

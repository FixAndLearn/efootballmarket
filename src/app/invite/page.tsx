"use client";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/hooks/useAuth";
import {
  Users,
  Copy,
  Check,
  Share2,
  Mail,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  MessageCircle,
  Clock,
  BadgeCheck,
  Send,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

function InviteContent() {
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const accountId = user?.id;
  const accountRef = useRef(accountId);
  accountRef.current = accountId;
  const sendController = useRef<AbortController | null>(null);
  const searchParams = useSearchParams();
  const refCode = searchParams.get("ref") || "";
  const [validatedRef, setValidatedRef] = useState<{ code: string; inviterName?: string; error?: string } | null>(null);
  const activeRef = validatedRef?.code === refCode ? validatedRef : null;
  const validatedInviter = activeRef?.inviterName || "";
  const refError = activeRef?.error || "";
  const [inviteStats, setInviteStats] = useState<{ accountId: string; username: string; sent: number; joined: number } | null>(null);
  const [statsError, setStatsError] = useState<{ accountId: string; text: string } | null>(null);

  // Bind every account-specific field to its owner. Clearing state in an
  // effect alone is too late: an account switch can render one frame of the
  // previous member's recipient, draft, progress, or delivery response.
  const [copiedOwner, setCopiedOwner] = useState<string | null>(null);
  const [inviteDraft, setInviteDraft] = useState<{ accountId: string; email: string; note: string } | null>(null);
  const inviteEmail = inviteDraft && inviteDraft.accountId === accountId ? inviteDraft.email : "";
  const personalMessage = inviteDraft && inviteDraft.accountId === accountId ? inviteDraft.note : "";
  const [sendingOwner, setSendingOwner] = useState<string | null>(null);
  const [inspectionHours, setInspectionHours] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ accountId: string; type: "success" | "error"; text: string } | null>(null);
  const ownedStats = inviteStats?.accountId === accountId ? inviteStats : null;
  const ownedStatsError = statsError && statsError.accountId === accountId ? statsError.text : "";
  const ownedStatus = statusMessage?.accountId === accountId ? statusMessage : null;
  const copied = Boolean(accountId && copiedOwner === accountId);
  const sending = Boolean(accountId && sendingOwner === accountId);
  const [origin, setOrigin] = useState(
    process.env.NEXT_PUBLIC_APP_URL || "https://www.efootballmarket.co.ke"
  );

  useEffect(() => {
    // Never show a previous member's recipient, draft note, delivery result or
    // pending send response after an in-place sign-out/account switch.
    sendController.current?.abort();
    setSendingOwner(null);
    setInviteDraft(null);
    setStatusMessage(null);
    setStatsError(null);
    setCopiedOwner(null);
    return () => { sendController.current?.abort(); };
  }, [accountId]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setOrigin(window.location.origin);
    }
    fetch("/api/settings/public")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Number.isFinite(Number(data.escrowInspectionHours)) &&
            Number(data.escrowInspectionHours) > 0 && Number(data.escrowInspectionHours) <= 168) {
          setInspectionHours(Number(data.escrowInspectionHours));
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (authLoading || isAuthenticated || !refCode) return;
    const controller = new AbortController();
    setValidatedRef(null);
    fetch("/api/invite/capture", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: refCode }), signal: controller.signal,
    }).then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not verify this invitation.");
      if (!data.valid || !data.inviterName) throw new Error("Invalid invitation response.");
      if (!controller.signal.aborted) setValidatedRef({ code: refCode, inviterName: data.inviterName });
    }).catch((error) => {
      if (!controller.signal.aborted) setValidatedRef({ code: refCode, error: error instanceof Error ? error.message : "Could not verify this invitation." });
    });
    return () => controller.abort();
  }, [authLoading, isAuthenticated, refCode]);

  useEffect(() => {
    setInviteStats(null);
    if (authLoading || !isAuthenticated || !accountId) return;
    const ownerId = accountId;
    const controller = new AbortController();
    setStatsError(null);
    // A temporary callback failure can be retried on the invite hub. Only
    // first-time, verified accounts can be credited by the database.
    fetch("/api/invite/claim", { method: "POST", signal: controller.signal })
      .then(async (response) => {
        const result = await response.json().catch(() => ({}));
        if (!response.ok && !controller.signal.aborted && accountRef.current === ownerId) setStatsError({ accountId: ownerId, text: result.error || "Invitation credit could not be checked. Retry later." });
      }).catch(() => { if (!controller.signal.aborted && accountRef.current === ownerId) setStatsError({ accountId: ownerId, text: "Invitation credit could not be checked. Retry later." }); })
      .then(() => fetch("/api/invite", { cache: "no-store", signal: controller.signal }))
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !/^[a-z0-9_-]{3,24}$/i.test(data.username || "") ||
            !Number.isSafeInteger(data.sent) || data.sent < 0 ||
            !Number.isSafeInteger(data.joined) || data.joined < 0) {
          throw new Error(data.error || "Could not load your invitation progress.");
        }
        if (!controller.signal.aborted && accountRef.current === ownerId) setInviteStats({ ...data, accountId: ownerId });
      }).catch((error) => {
        if (!controller.signal.aborted && accountRef.current === ownerId) setStatsError({ accountId: ownerId, text: error instanceof Error ? error.message : "Could not load invitation progress." });
      });
    return () => controller.abort();
  }, [authLoading, isAuthenticated, accountId]);

  const userCode = ownedStats?.username || "";
  const shareLink = userCode ? `${origin}/invite?ref=${encodeURIComponent(userCode)}` : "";

  const handleCopy = async () => {
    const ownerId = accountId;
    if (!shareLink || !ownerId) return;
    try {
      await navigator.clipboard.writeText(shareLink);
      if (ownerId === accountRef.current) {
        setCopiedOwner(ownerId);
        setTimeout(() => setCopiedOwner((current) => current === ownerId ? null : current), 2000);
      }
    } catch {
      if (ownerId === accountRef.current) setStatusMessage({ accountId: ownerId, type: "error", text: "Could not copy the link. Select it and copy manually." });
    }
  };

  const handleWhatsAppShare = () => {
    if (!shareLink) return;
    const text = `Join me on eFootballMarket.co.ke to browse seller-listed eFootball squads. Game-account contents are not pre-audited; buyer protection applies only to eligible orders placed from a published listing and paid through marketplace checkout. Sign up here: ${shareLink}`;
    const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank");
  };

  const handleSendEmailInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const senderId = accountRef.current;
    if (!senderId || !userCode) return;
    if (!inviteEmail.trim() || !inviteEmail.includes("@")) {
      setStatusMessage({ accountId: senderId, type: "error", text: "Please enter a valid recipient email address." });
      return;
    }

    sendController.current?.abort();
    const controller = new AbortController();
    sendController.current = controller;
    setSendingOwner(senderId);
    setStatusMessage(null);

    try {
      const res = await fetch("/api/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          toEmail: inviteEmail.trim(),
          personalMessage: personalMessage.trim(),
        }),
        signal: controller.signal,
      });

      const data = await res.json();
      if (controller.signal.aborted || senderId !== accountRef.current) return;

      // Provider outage or unconfirmed database receipt: show a share link,
      // never increment sent counts or suggest a blind second email dispatch.
      if (!res.ok && ["unavailable", "unconfirmed"].includes(data?.delivery) && data?.inviteUrl) {
        setStatusMessage({
          accountId: senderId, type: "error",
          text: `${data.message} Link: ${data.inviteUrl}`,
        });
        return;
      }

      if (!res.ok || data?.success !== true || data?.delivery !== "email") {
        throw new Error(data.error || "Email dispatch could not be confirmed. Check before retrying.");
      }
      setStatusMessage({ accountId: senderId, type: "success", text: data.message || "Invitation dispatched. A join counts after a new account is verified." });
      setInviteStats((current) => current?.accountId === senderId ? { ...current, sent: current.sent + 1 } : current);
      setInviteDraft((current) => current?.accountId === senderId ? null : current);
    } catch (err: any) {
      if (!controller.signal.aborted && senderId === accountRef.current) {
        setStatusMessage({ accountId: senderId, type: "error", text: err.message || "Could not send invitation." });
      }
    } finally {
      if (sendController.current === controller) sendController.current = null;
      if (senderId === accountRef.current && !controller.signal.aborted) setSendingOwner(null);
    }
  };

  if (authLoading) return <div role="status" className="py-16 text-sm text-sx-muted">Checking invitation…</div>;

  if (!isAuthenticated && !refCode) {
    return <div className="w-full max-w-lg space-y-4 rounded-2xl border border-pitch-border bg-pitch-surface p-8 text-center"><h1 className="text-xl font-bold text-sx-ink">Invite fellow traders</h1><p className="text-sm text-sx-muted">Sign in to get a personal link and see verified joins. New here? Create an account first.</p><div className="flex justify-center gap-3"><Link href="/login?redirect=/invite" className="font-bold text-sx-green-text underline">Sign in</Link><Link href="/register" className="font-bold text-sx-green-text underline">Register</Link></div></div>;
  }

  // View A: Guest who arrived with an invite link
  if (!isAuthenticated && refCode) {
    return (
      <div className="w-full max-w-lg bg-pitch-surface border border-pitch-border rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6 animate-in fade-in">
        <div className="text-center">
          <div className="w-14 h-14 rounded-2xl bg-sx-amber-tint border border-sx-amber-border flex items-center justify-center text-sx-amber-text mx-auto mb-3 shadow-inner">
            <Sparkles className="w-7 h-7" />
          </div>
          <span className="px-3 py-1 rounded-full bg-sx-amber-tint border border-sx-amber-border text-[11px] font-bold text-sx-amber-text uppercase tracking-wider">
            VIP Invitation
          </span>
          <h1 className="text-2xl font-bold text-sx-ink font-display mt-2">
            You&apos;re Invited to eFootballMarket
          </h1>
          <p role={refError ? "alert" : "status"} className="text-xs text-sx-ink-soft mt-1">
            {!activeRef ? "Verifying your invitation…" : refError ? refError : <>Invited by <strong className="text-sx-amber-text font-mono">@{validatedInviter}</strong></>}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-sx-subtle border border-pitch-border/80 space-y-3">
          <p className="text-xs font-semibold text-sx-ink-soft">
            Why join eFootballMarket?
          </p>
          <div className="space-y-2 text-xs text-sx-ink-soft">
            <div className="flex items-start gap-2">
              <BadgeCheck className="w-4 h-4 text-sx-green-text shrink-0 mt-0.5" />
              <span>
                <strong>Checkout-only payment hold:</strong> For an order from a published listing paid through marketplace checkout, funds are held while you verify the Konami ID credentials.
              </span>
            </div>
            <div className="flex items-start gap-2">
              <Clock className="w-4 h-4 text-sx-amber-text shrink-0 mt-0.5" />
              <span>
                <strong>{inspectionHours ? `${inspectionHours}-hour` : "Policy-defined"} inspection:</strong> Eligible marketplace checkout orders include an inspection window; refund eligibility follows the published dispute policy.
              </span>
            </div>
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-sx-info-text shrink-0 mt-0.5" />
              <span>
                <strong>Account-risk guidance:</strong> Check Konami’s account rules, recovery links and the seller’s listed details before considering an order.
              </span>
            </div>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-sx-amber-text">Konami’s <a className="underline" href="https://legal.konami.com/games/efootball/terms/tou/202607/en-us.html" target="_blank" rel="noopener noreferrer">terms restrict account transfers</a>. EFM checks cannot override them or guarantee continued game access.</p>

        <div className="space-y-3">
          {validatedInviter && !refError ? <Link
            href={`/register?ref=${encodeURIComponent(refCode)}`}
            className="w-full inline-flex items-center justify-center gap-1.5 min-h-11 px-6 py-2.5 rounded-full bg-sx-green hover:bg-sx-green-hover text-white text-sm font-bold transition-colors"
          >
            <span>Accept Invitation &amp; Register</span>
            <ArrowRight className="w-4 h-4" />
          </Link> : <Link href="/register" className="block rounded-full bg-sx-green px-6 py-3 text-center text-sm font-bold text-white">Register without an invitation</Link>}

          <Link
            href="/login?redirect=/browse"
            className="w-full inline-flex items-center justify-center min-h-11 px-6 py-2.5 rounded-full bg-sx-subtle border border-sx-border text-sx-ink-soft hover:text-sx-ink text-sm font-semibold transition-colors"
          >
            Already have an account? Sign In
          </Link>
        </div>
      </div>
    );
  }

  // View B: Member inviting others OR general invite hub
  return (
    <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-start animate-in fade-in">
      <div className="lg:col-span-7 bg-pitch-surface border border-pitch-border rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="text-center sm:text-left flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text mx-auto sm:mx-0 shrink-0 shadow-inner">
            <Users className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-sx-ink font-display">Invite Friends &amp; Traders</h1>
            <p className="text-xs text-sx-muted mt-1 leading-relaxed">
              Invite friends to browse published listings and complete purchases through marketplace checkout; eligible orders receive buyer protection.
            </p>
          </div>
        </div>

      {ownedStatsError && <p role="alert" className="rounded-xl border border-sx-red-border bg-sx-red-tint p-3 text-xs text-sx-red-text">{ownedStatsError} Email and join counts are not confirmed.</p>}
      {ownedStats && <p role="status" className="rounded-xl border border-sx-green-border bg-sx-green-tint p-3 text-xs text-sx-green-text">{ownedStats.sent} email invitations sent · {ownedStats.joined} verified joins. Shared-link visits alone are not counted.</p>}
      {ownedStatus && (
        <div
          role={ownedStatus.type === "error" ? "alert" : "status"}
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 ${
            ownedStatus.type === "success"
              ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
              : "bg-sx-red-tint border-sx-red-border text-sx-red-text"
          }`}
        >
          {ownedStatus.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{ownedStatus.text}</span>
        </div>
      )}

      {/* Shareable Link Box */}
      <div className="p-4 rounded-xl bg-sx-subtle border border-pitch-border/80 space-y-3">
        <label className="text-xs font-semibold text-sx-ink-soft block">
          Your Personal Invitation Link
        </label>
        <div className="flex items-center gap-2">
          <input
            type="text"
            readOnly
            value={shareLink}
            className="flex-1 bg-pitch-card border border-pitch-border rounded-xl px-3 py-2 text-xs text-sx-ink-soft font-mono select-all focus:outline-none"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleCopy}
            disabled={!shareLink}
            className="bg-sx-stone border-pitch-border text-sx-ink-soft hover:text-sx-ink px-3 py-2 text-xs shrink-0 flex items-center gap-1.5"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-sx-green-text" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? "Copied!" : "Copy"}</span>
          </Button>
        </div>

        <div className="pt-2">
          <Button
            type="button"
            onClick={handleWhatsAppShare}
            disabled={!shareLink}
            variant="primary"
            size="md"
            className="w-full bg-[#25D366] hover:bg-[#20bd5a] text-slate-950 font-bold flex items-center justify-center gap-2 text-xs py-2.5 shadow-md"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Share directly on WhatsApp</span>
          </Button>
        </div>
      </div>

      {/* Send Email Invitation Form */}
      <form onSubmit={handleSendEmailInvite} className="p-4 rounded-xl bg-pitch-card border border-pitch-border/80 space-y-4">
        <div>
          <h2 className="text-xs font-bold text-sx-ink uppercase tracking-wider flex items-center gap-1.5">
            <Mail className="w-3.5 h-3.5 text-sx-green-text" />
            <span>Send Branded Email Invitation</span>
          </h2>
          <p className="text-[11px] text-sx-muted mt-0.5">
            We will dispatch an official eFootballMarket invitation with your username and details about buyer protection for eligible checkout orders.
          </p>
        </div>

        <Input
          label="Friend's Email Address"
          type="email"
          placeholder="friend@domain.com"
          value={inviteEmail}
          onChange={(e) => setInviteDraft((current) => ({
            accountId: accountId || "", email: e.target.value,
            note: current && current.accountId === accountId ? current.note : "",
          }))}
          leftIcon={<Mail className="w-4 h-4" />}
          required
        />

        <div>
          <label className="text-xs font-semibold text-sx-ink-soft block mb-1">
            Personal Note (Optional)
          </label>
          <textarea
            rows={2}
            placeholder="Hey bro, check out these seller-listed eFootball squads..."
            value={personalMessage}
            onChange={(e) => setInviteDraft((current) => ({
              accountId: accountId || "", note: e.target.value,
              email: current && current.accountId === accountId ? current.email : "",
            }))}
            className="w-full bg-sx-subtle border border-pitch-border rounded-xl px-3 py-2 text-xs text-sx-ink-soft placeholder:text-sx-muted focus:outline-none focus:border-brand-500"
          />
        </div>

        <Button
          type="submit"
          variant="primary"
          size="md"
          className="w-full font-bold text-xs"
          isLoading={sending}
          disabled={!userCode}
        >
          <Send className="w-3.5 h-3.5 mr-1.5" />
          Dispatch Invitation Email
        </Button>
      </form>
      </div>

      {/* Right Column: How Invites Work & Quick Destinations */}
      <aside className="lg:col-span-5 space-y-4">
        <div className="p-5 sm:p-6 rounded-2xl bg-sx-subtle border border-sx-border space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sx-green-text">
            <Share2 className="w-4 h-4" />
            <span>How Community Invites Work</span>
          </div>
          <ol className="space-y-3 text-xs text-sx-ink-soft leading-relaxed">
            <li className="flex gap-2.5">
              <span className="w-5 h-5 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text font-mono font-bold text-[10px] flex items-center justify-center shrink-0">1</span>
              <span>Share your personal link or send a branded email invite to fellow eFootball players in your WhatsApp groups or clan.</span>
            </li>
            <li className="flex gap-2.5">
              <span className="w-5 h-5 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text font-mono font-bold text-[10px] flex items-center justify-center shrink-0">2</span>
              <span>Encourage friends to check phone numbers on Scammer Check and pay strictly through Till 1572931 marketplace checkout.</span>
            </li>
            <li className="flex gap-2.5">
              <span className="w-5 h-5 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text font-mono font-bold text-[10px] flex items-center justify-center shrink-0">3</span>
              <span>Eligible checkout orders have a policy-defined inspection window{inspectionHours ? ` (currently ${inspectionHours} hours)` : ""} and may include a recovery hold. Check the latest terms for amounts, deadlines and refund rules.</span>
            </li>
          </ol>
        </div>

        <div className="p-5 rounded-2xl bg-sx-canvas border border-sx-border space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-sx-muted">
            Quick Marketplace Links
          </h3>
          <div className="grid grid-cols-1 gap-2 text-xs">
            <Link href="/browse" className="p-3 rounded-xl bg-sx-subtle hover:bg-sx-stone border border-sx-border flex items-center justify-between font-semibold text-sx-ink transition-colors">
              <span>Browse Live Squads</span>
              <ArrowRight className="w-3.5 h-3.5 text-sx-green-text" />
            </Link>
            <Link href="/tournaments" className="p-3 rounded-xl bg-sx-subtle hover:bg-sx-stone border border-sx-border flex items-center justify-between font-semibold text-sx-ink transition-colors">
              <span>Explore Tournaments &amp; 1v1s</span>
              <ArrowRight className="w-3.5 h-3.5 text-sx-green-text" />
            </Link>
            <Link href="/scammer-check" className="p-3 rounded-xl bg-sx-subtle hover:bg-sx-stone border border-sx-border flex items-center justify-between font-semibold text-sx-ink transition-colors">
              <span>Free Scammer Phone Check</span>
              <ArrowRight className="w-3.5 h-3.5 text-sx-green-text" />
            </Link>
          </div>
        </div>
      </aside>
    </div>
  );
}

export default function InvitePage() {
  return (
    <div className="flex-1 w-full flex items-center justify-center px-4 py-8 sm:py-12">
      <Suspense fallback={<div className="text-sx-muted text-sm">Loading invitation...</div>}>
        <InviteContent />
      </Suspense>
    </div>
  );
}

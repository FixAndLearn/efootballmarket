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
import { Suspense, useEffect, useState } from "react";

function InviteContent() {
  const { user, profile, isAuthenticated } = useAuth();
  const searchParams = useSearchParams();
  const refCode = searchParams.get("ref") || "";

  // Share state
  const [copied, setCopied] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [personalMessage, setPersonalMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [inspectionHours, setInspectionHours] = useState(24);
  const [statusMessage, setStatusMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [origin, setOrigin] = useState(
    process.env.NEXT_PUBLIC_APP_URL || "https://www.efootballmarket.co.ke"
  );

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setOrigin(window.location.origin);
    }
    fetch("/api/settings/public")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Number.isFinite(Number(data.escrowInspectionHours))) {
          setInspectionHours(Number(data.escrowInspectionHours));
        }
      })
      .catch(() => {});
  }, []);

  const userCode = profile?.username || user?.id?.slice(0, 8) || "EFOOTBALL2026";
  const shareLink = `${origin}/register?ref=${encodeURIComponent(userCode)}`;

  const handleCopy = () => {
    navigator.clipboard.writeText(shareLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleWhatsAppShare = () => {
    const text = `Join me on eFootballMarket.co.ke to browse seller-listed eFootball squads. Game-account contents are not pre-audited; buyer protection applies only to eligible orders placed from a published listing and paid through marketplace checkout. Sign up here: ${shareLink}`;
    const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank");
  };

  const handleSendEmailInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || !inviteEmail.includes("@")) {
      setStatusMessage({ type: "error", text: "Please enter a valid recipient email address." });
      return;
    }

    setSending(true);
    setStatusMessage(null);

    try {
      const res = await fetch("/api/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          toEmail: inviteEmail.trim(),
          personalMessage: personalMessage.trim(),
          inviteCode: userCode,
        }),
      });

      const data = await res.json();

      // Provider outage: surface the link so the invite still happens.
      if (!res.ok && data?.delivery === "unavailable" && data?.inviteUrl) {
        setStatusMessage({
          type: "error",
          text: `${data.message} Link: ${data.inviteUrl}`,
        });
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || "Failed to dispatch email invite.");
      }

      setStatusMessage({
        type: "success",
        text: `Invitation successfully sent to ${inviteEmail}! They will receive an email shortly.`,
      });
      setInviteEmail("");
      setPersonalMessage("");
    } catch (err: any) {
      setStatusMessage({ type: "error", text: err.message || "Could not send invitation." });
    } finally {
      setSending(false);
    }
  };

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
          <p className="text-xs text-sx-ink-soft mt-1">
            Invited by <strong className="text-sx-amber-text font-mono">@{refCode}</strong>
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
                <strong>{inspectionHours}-hour inspection:</strong> Eligible marketplace checkout orders include an inspection window; refund eligibility follows the published dispute policy.
              </span>
            </div>
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-sx-info-text shrink-0 mt-0.5" />
              <span>
                <strong>Account checks:</strong> Use the Konami ID transfer checklist to verify account links and the listed squad.
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <Link
            href={`/register?ref=${encodeURIComponent(refCode)}`}
            className="w-full inline-flex items-center justify-center gap-1.5 min-h-11 px-6 py-2.5 rounded-full bg-sx-green hover:bg-sx-green-hover text-white text-sm font-bold transition-colors"
          >
            <span>Accept Invitation &amp; Register</span>
            <ArrowRight className="w-4 h-4" />
          </Link>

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

      {statusMessage && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 ${
            statusMessage.type === "success"
              ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
              : "bg-sx-red-tint border-sx-red-border text-sx-red-text"
          }`}
        >
          {statusMessage.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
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
          onChange={(e) => setInviteEmail(e.target.value)}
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
            onChange={(e) => setPersonalMessage(e.target.value)}
            className="w-full bg-sx-subtle border border-pitch-border rounded-xl px-3 py-2 text-xs text-sx-ink-soft placeholder:text-sx-muted focus:outline-none focus:border-brand-500"
          />
        </div>

        <Button
          type="submit"
          variant="primary"
          size="md"
          className="w-full font-bold text-xs"
          isLoading={sending}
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
              <span>Every eligible checkout order includes a {inspectionHours}-hour Clean Konami ID login verification and 7-day 80/20 recovery hold.</span>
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

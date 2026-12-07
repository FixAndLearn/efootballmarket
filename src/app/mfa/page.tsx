"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, KeyRound, Loader2, ShieldCheck, AlertCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Stage = "loading" | "enrolled" | "enroll" | "verify" | "done" | "error";

/**
 * Admin TOTP security enrollment. Intentionally calls Supabase directly in the
 * browser (no admin API) so it stays reachable before the AAL2 gate lets the
 * rest of the console through. The gate itself lives in `requireAdminContext`.
 */
export default function AdminSecurityPage() {
  // Created lazily in effects/handlers — never during prerender, where the
  // browser-only client would throw without NEXT_PUBLIC_* env vars.
  const supabaseRef = React.useRef<ReturnType<typeof createClient> | null>(null);
  const getClient = () => {
    if (!supabaseRef.current) supabaseRef.current = createClient();
    return supabaseRef.current;
  };
  const [stage, setStage] = useState<Stage>("loading");
  const [message, setMessage] = useState("");
  const [factorId, setFactorId] = useState<string>("");
  const [qrSvg, setQrSvg] = useState<string>("");
  const [secret, setSecret] = useState<string>("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setStage("loading");
    setMessage("");
    try {
      const supabase = getClient();
      const { data: assurance, error: assuranceError } =
        await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError) throw assuranceError;

      if (assurance?.currentLevel === "aal2") {
        setStage("enrolled");
        return;
      }

      const { data: factors, error: factorError } = await supabase.auth.mfa.listFactors();
      if (factorError) throw factorError;
      const verified = factors?.totp?.find((f) => f.status === "verified");
      if (verified) {
        setFactorId(verified.id);
        setStage("verify");
        return;
      }

      const { data: enrollment, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "eFootballMarket Admin",
      });
      if (enrollError) throw enrollError;

      setFactorId(enrollment.id);
      setQrSvg(enrollment.totp?.qr_code ?? "");
      setSecret(enrollment.totp?.secret ?? "");
      setStage("enroll");
    } catch (err: any) {
      setMessage(err?.message || "Could not load MFA status. Reload and try again.");
      setStage("error");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) {
      setMessage("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const supabase = getClient();
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: code.trim(),
      });
      if (error) throw error;
      setCode("");
      setQrSvg("");
      setSecret("");
      setStage("done");
    } catch (err: any) {
      setMessage(err?.message || "Code not accepted. Check your authenticator and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-sx-border bg-sx-canvas shadow-panel p-6 sm:p-7 space-y-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-sx-green-text shrink-0" aria-hidden="true" />
          <h1 className="text-xl font-bold text-sx-ink font-display">Admin Multi-Factor Authentication</h1>
        </div>
        <p className="text-xs text-sx-muted leading-relaxed">
          Admin actions move money and sensitive user data. A verified TOTP factor is required for
          every admin API call. This page stays open so enrollment is possible; everything else in
          the console stays locked until it is done.
        </p>

        {stage === "loading" && (
          <div className="flex items-center gap-2 text-xs text-sx-muted">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Checking your MFA status…
          </div>
        )}

        {stage === "error" && (
          <div className="rounded-lg border border-sx-red-border bg-sx-red-tint p-3 text-xs text-sx-red-text flex items-start gap-2">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span className="leading-relaxed">{message}</span>
          </div>
        )}

        {stage === "enrolled" && (
          <div className="rounded-lg border border-sx-green-border bg-sx-green-tint p-4 text-xs text-sx-green-text space-y-1">
            <p className="font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> MFA active — admin APIs unlocked.
            </p>
            <p className="text-sx-ink-soft">
              Your session is at AAL2. If you lose your authenticator, contact support immediately;
              recovery requires proof of identity and will not happen over chat alone.
            </p>
          </div>
        )}

        {stage === "enroll" && (
          <div className="space-y-4">
            <div className="text-xs text-sx-ink-soft space-y-1.5">
              <p className="font-semibold text-sx-ink">1. Scan this code with your authenticator app</p>
              <p>(Google Authenticator, Authy, 1Password, Bitwarden, …)</p>
            </div>
            {qrSvg && (
              <div
                className="mx-auto w-44 h-44 rounded-xl border border-sx-border bg-white p-2 [&>svg]:w-full [&>svg]:h-full"
                // Supabase returns the QR as an inline SVG we generated just now.
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
            )}
            {secret && (
              <p className="text-center text-[11px] text-sx-muted">
                Or enter this key manually:{" "}
                <code className="font-mono text-sx-ink break-all">{secret}</code>
              </p>
            )}
            <form onSubmit={confirm} className="space-y-3">
              <label className="block text-xs font-semibold text-sx-ink" htmlFor="mfa-code">
                2. Enter the 6-digit code to verify
              </label>
              <input
                id="mfa-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="w-full rounded-xl border border-sx-border bg-sx-canvas px-4 py-2.5 text-center text-lg font-mono tracking-[0.35em] text-sx-ink focus:outline-none focus:border-sx-green-border"
                placeholder="000000"
              />
              {message && <p className="text-[11px] text-sx-red-text">{message}</p>}
              <button
                type="submit"
                disabled={busy || code.length !== 6}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sx-green px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <KeyRound className="w-4 h-4" aria-hidden="true" />}
                Verify &amp; enable MFA
              </button>
            </form>
          </div>
        )}

        {stage === "verify" && (
          <div className="space-y-4">
            <p className="text-xs text-sx-ink-soft leading-relaxed">
              You have a verified authenticator enrolled, but this session is not yet at AAL2.
              Enter the current 6-digit code to unlock the admin console.
            </p>
            <form onSubmit={confirm} className="space-y-3">
              <label className="block text-xs font-semibold text-sx-ink" htmlFor="mfa-code">
                6-digit code
              </label>
              <input
                id="mfa-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="w-full rounded-xl border border-sx-border bg-sx-canvas px-4 py-2.5 text-center text-lg font-mono tracking-[0.35em] text-sx-ink focus:outline-none focus:border-sx-green-border"
                placeholder="000000"
              />
              {message && <p className="text-[11px] text-sx-red-text">{message}</p>}
              <button
                type="submit"
                disabled={busy || code.length !== 6}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sx-green px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <KeyRound className="w-4 h-4" aria-hidden="true" />}
                Challenge &amp; unlock
              </button>
            </form>
          </div>
        )}

        {stage === "done" && (
          <div className="rounded-lg border border-sx-green-border bg-sx-green-tint p-4 text-xs text-sx-green-text space-y-2">
            <p className="font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> MFA verified — admin session is AAL2.
            </p>
            <Link href="/admin" className="inline-block font-semibold underline underline-offset-2">
              ← Back to Admin Console
            </Link>
          </div>
        )}

        <Link href="/admin" className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sx-muted hover:text-sx-ink transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Back to console
        </Link>
      </div>
    </div>
  );
}

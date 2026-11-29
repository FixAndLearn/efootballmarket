"use client";

import { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

function getSafeRedirectPath(raw: string | null): string {
  const cleaned = (raw || "").trim();
  if (
    cleaned &&
    cleaned.startsWith("/") &&
    !cleaned.startsWith("//") &&
    !cleaned.includes("\\")
  ) {
    return cleaned;
  }
  return "/dashboard/buyer";
}

function AuthConfirmContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = getSafeRedirectPath(searchParams.get("redirect"));
  const [status, setStatus] = useState<"verifying" | "success" | "error">("verifying");

  useEffect(() => {
    let active = true;
    let redirectTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const supabase = createClient();

    const finishSuccess = () => {
      if (!active) return;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      setStatus("success");
      redirectTimer = setTimeout(() => {
        if (!active) return;
        router.push(redirect);
        router.refresh();
      }, 1000);
    };

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        finishSuccess();
      }
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      if (session) {
        finishSuccess();
      } else {
        fallbackTimer = setTimeout(() => {
          if (active) setStatus("error");
        }, 3500);
      }
    });

    return () => {
      active = false;
      if (redirectTimer) clearTimeout(redirectTimer);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      authListener.subscription.unsubscribe();
    };
  }, [redirect, router]);

  return (
    <div className="w-full max-w-md bg-pitch-surface border border-pitch-border rounded-2xl p-8 shadow-floating text-center space-y-4">
      {status === "verifying" ? (
        <>
          <div className="w-12 h-12 rounded-2xl bg-sx-amber-tint border border-sx-amber-border flex items-center justify-center text-sx-amber-text mx-auto animate-pulse">
            <Loader2 className="w-6 h-6 animate-spin text-sx-amber-text" />
          </div>
          <h1 className="text-xl font-bold text-sx-ink font-display">Verifying Your Email</h1>
          <p className="text-xs text-sx-muted leading-relaxed">
            Confirming your registration credentials. You will be redirected automatically in a moment...
          </p>
        </>
      ) : status === "success" ? (
        <>
          <div className="w-12 h-12 rounded-2xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-sx-ink font-display">Email Verified!</h1>
          <p className="text-xs text-sx-muted">
            Welcome to eFootballMarket! Redirecting you now...
          </p>
        </>
      ) : (
        <>
          <div className="w-12 h-12 rounded-2xl bg-sx-amber-tint border border-sx-amber-border flex items-center justify-center text-sx-amber-text mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-sx-ink font-display">Verification Link Expired or Open Elsewhere</h1>
          <p className="text-xs text-sx-muted leading-relaxed">
            If you confirmed in another browser tab, you can sign in immediately using your email, 8-digit code, or password.
          </p>
          <Link
            href={`/login?redirect=${encodeURIComponent(redirect)}&verified=1`}
            className="w-full inline-flex items-center justify-center min-h-11 px-6 py-2.5 rounded-full bg-sx-green hover:bg-sx-green-hover text-white text-sm font-bold transition-colors"
          >
            Continue to Sign In
          </Link>
        </>
      )}
    </div>
  );
}

export default function AuthConfirmPage() {
  return (
    <div className="flex-1 w-full flex items-center justify-center px-4 py-8 sm:py-12">
      <Suspense fallback={<div className="text-sx-muted text-sm">Verifying confirmation...</div>}>
        <AuthConfirmContent />
      </Suspense>
    </div>
  );
}

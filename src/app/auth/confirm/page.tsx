"use client";

import { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getSafeRedirectPath } from "@/lib/auth/flow";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

function AuthConfirmContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = getSafeRedirectPath(searchParams.get("redirect"));
  const [status, setStatus] = useState<"verifying" | "success" | "error">("verifying");

  useEffect(() => {
    let active = true;
    let redirectTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let finished = false;
    const supabase = createClient();

    const finishSuccess = () => {
      if (!active || finished) return;
      finished = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      setStatus("success");
      redirectTimer = setTimeout(() => {
        if (!active) return;
        router.push(redirect);
        router.refresh();
      }, 1000);
    };

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === "SIGNED_IN" || event === "PASSWORD_RECOVERY") && session) {
        finishSuccess();
      }
    });

    supabase.auth.getUser().then(({ data: { user }, error }) => {
      if (!active || finished) return;
      if (!error && user) {
        finishSuccess();
      } else {
        fallbackTimer = setTimeout(() => {
          if (active && !finished) setStatus("error");
        }, 3500);
      }
    }).catch(() => {
      if (active && !finished) setStatus("error");
    });

    return () => {
      active = false;
      if (redirectTimer) clearTimeout(redirectTimer);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      authListener.subscription.unsubscribe();
    };
  }, [redirect, router]);

  return (
    <div className="w-full max-w-md bg-sx-canvas border border-sx-border rounded-2xl p-8 shadow-floating text-center space-y-4">
      {status === "verifying" ? (
        <>
          <div className="w-12 h-12 rounded-2xl bg-sx-amber-tint border border-sx-amber-border flex items-center justify-center text-sx-amber-text mx-auto animate-pulse">
            <Loader2 className="w-6 h-6 animate-spin text-sx-amber-text" />
          </div>
          <h1 className="text-xl font-bold text-sx-ink font-display">Confirming Sign-In</h1>
          <p className="text-xs text-sx-muted leading-relaxed">
            Checking for an active session. You will be redirected automatically in a moment...
          </p>
        </>
      ) : status === "success" ? (
        <>
          <div className="w-12 h-12 rounded-2xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-sx-ink font-display">Session Confirmed</h1>
          <p className="text-xs text-sx-muted">
            You are signed in to eFootballMarket. Redirecting you now...
          </p>
        </>
      ) : (
        <>
          <div className="w-12 h-12 rounded-2xl bg-sx-amber-tint border border-sx-amber-border flex items-center justify-center text-sx-amber-text mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-sx-ink font-display">Sign-In Not Confirmed</h1>
          <p className="text-xs text-sx-muted leading-relaxed">
            If you confirmed in another browser tab, you can sign in immediately using your email, 8-digit code, or password.
          </p>
          <Link
            href={`/login?redirect=${encodeURIComponent(redirect)}`}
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

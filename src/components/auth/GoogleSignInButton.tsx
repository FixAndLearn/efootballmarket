"use client";

import { createClient, setRememberDevicePreference } from "@/lib/supabase/client";
import { useState } from "react";
import { Loader2 } from "lucide-react";

interface GoogleSignInButtonProps {
  redirect?: string;
  label?: string;
  disabled?: boolean;
  intent?: "signin" | "signup";
  rememberMe?: boolean;
  consentConfirmed?: boolean;
}

export function GoogleSignInButton({
  redirect = "/dashboard/buyer",
  label = "Continue with Google",
  disabled = false,
  intent = "signin",
  rememberMe = false,
  consentConfirmed = false,
}: GoogleSignInButtonProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError("");

    try {
      if (typeof navigator !== "undefined") {
        const ua = navigator.userAgent || "";
        if (/FBAN|FBAV|Instagram|BytedanceWebview|musical_ly|TikTok/i.test(ua)) {
          setError(
            "Google blocks sign-in inside social app browsers. Tap ⋮ → Open in Chrome/Safari, or sign in with Email below."
          );
          setLoading(false);
          return;
        }
      }

      if (intent === "signup") {
        if (!consentConfirmed) {
          throw new Error("Confirm the Terms and that you are at least 18 before signing up.");
        }
        const consentResponse = await fetch("/api/auth/google-consent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ termsAccepted: true, ageConfirmed: true }),
        });
        if (!consentResponse.ok) {
          throw new Error("Could not confirm your registration choices. Please try again.");
        }
      }

      setRememberDevicePreference(rememberMe);
      const supabase = createClient({ rememberDevice: rememberMe });
      const origin =
        typeof window !== "undefined"
          ? window.location.origin
          : process.env.NEXT_PUBLIC_APP_URL || "https://www.efootballmarket.co.ke";

      const redirectTo = `${origin}/auth/callback?redirect=${encodeURIComponent(redirect)}&auth_intent=${intent}`;

      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
          queryParams: {
            prompt: "select_account",
          },
        },
      });

      if (oauthError) {
        throw new Error(oauthError.message);
      }
    } catch (err: any) {
      setError(err.message || "Failed to initialize Google Sign-In");
      setLoading(false);
    }
  };

  return (
    <div className="w-full space-y-2">
      {error && (
        <div className="p-2.5 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs text-center">
          {error}
        </div>
      )}

      <button
        type="button"
        onClick={handleGoogleSignIn}
        disabled={loading || disabled}
        className="w-full min-h-[44px] flex items-center justify-center gap-3 py-2.5 px-4 rounded-xl bg-white hover:bg-neutral-100 text-neutral-900 border border-sx-border-strong font-bold text-sm shadow-sm transition active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin text-slate-700" />
        ) : (
          <svg className="w-4 h-4" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.65v3.03h3.88c2.27-2.09 3.665-5.17 3.665-9.12z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.03c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.13C3.26 21.36 7.33 24 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V6.57H1.25C.45 8.15 0 9.99 0 12s.45 3.85 1.25 5.43l4.03-3.14z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.57l4.03 3.14c.95-2.83 3.6-4.96 6.72-4.96z"
            />
          </svg>
        )}
        <span>{loading ? "Connecting to Google..." : label}</span>
      </button>
    </div>
  );
}

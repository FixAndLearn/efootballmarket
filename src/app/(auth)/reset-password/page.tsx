"use client";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { createClient } from "@/lib/supabase/client";
import { evaluatePasswordPolicy } from "@/lib/security/passwordPolicy";
import { endLocalSessionFallback } from "@/lib/auth/endLocalSession";
import { Lock, ShieldCheck, CheckCircle2, AlertCircle, ArrowRight, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";

function ResetPasswordForm() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [hasAuthenticatedSession, setHasAuthenticatedSession] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);

  useEffect(() => {
    let mounted = true;
    const supabase = createClient();
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (mounted && (event === "SIGNED_OUT" || session)) {
        setHasAuthenticatedSession(Boolean(session));
      }
    });
    supabase.auth.getUser().then(({ data, error: userError }) => {
      if (mounted) setHasAuthenticatedSession(!userError && Boolean(data.user));
    }).catch(() => {
      if (mounted) setHasAuthenticatedSession(false);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const policy = evaluatePasswordPolicy(password);
  const passwordsMatch = password.length > 0 && password === confirmPassword;

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policy.isValid) {
      setError(policy.firstError || "Password does not meet complexity requirements.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (!hasAuthenticatedSession) {
      setError("Open a fresh recovery link or verify your emailed code before changing your password.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const supabase = createClient();
      const { data, error: updateErr } = await supabase.auth.updateUser({ password });
      if (updateErr || !data.user) {
        throw new Error(updateErr?.message || "The password update was not confirmed. Request a fresh recovery link.");
      }

      // The page invites the user to sign in again; do not leave their recovery
      // session active on a shared device after saying the reset is complete.
      try {
        await supabase.auth.signOut();
      } catch {
        // Cookie expiry below still ends this device's recovery session.
      }
      // A successful browser sign-out can leave a parent-domain SSR cookie.
      // Only claim this device is signed out after both scopes are expired.
      const signedOut = await endLocalSessionFallback();
      setSignOutFailed(!signedOut);
      setSuccess(true);
      if (signedOut) {
        setTimeout(() => window.location.assign("/login?message=password-updated"), 2500);
      }
    } catch (err: any) {
      setError(err.message || "Failed to update password. Please request a fresh reset link.");
    } finally {
      setLoading(false);
    }
  };

  const retrySignOut = async () => {
    setLoading(true);
    setError("");
    if (await endLocalSessionFallback()) {
      window.location.assign("/login?message=password-updated");
      return;
    }
    setError("Still unable to sign out. Keep this device with you and retry when your connection returns.");
    setLoading(false);
  };

  if (success) {
    return (
      <div className="w-full max-w-md bg-sx-canvas border border-sx-green-border rounded-2xl p-6 sm:p-8 shadow-floating space-y-5 text-center">
        <div className="w-14 h-14 rounded-full bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text mx-auto">
          <CheckCircle2 className="w-7 h-7" />
        </div>
        <div>
          <h2 className="text-2xl font-extrabold text-sx-ink font-display">Password Updated!</h2>
          <p className="text-xs text-sx-muted mt-1.5 leading-relaxed">
            {signOutFailed
              ? "Your password was updated, but this device could not be signed out automatically. Please sign out from your account before using a shared device."
              : "Your password was updated and this device was signed out. Redirecting you to sign in..."}
          </p>
        </div>
        {error && signOutFailed && (
          <p role="alert" className="text-xs text-sx-red-text">{error}</p>
        )}
        {signOutFailed ? (
          <>
            <Button type="button" variant="primary" size="lg" className="w-full font-bold" isLoading={loading} onClick={() => void retrySignOut()}>
              Retry Sign Out
            </Button>
            <Link href="/profile" className="text-xs font-semibold text-sx-muted underline">
              Go to Account Settings
            </Link>
          </>
        ) : (
          <a
            href="/login?message=password-updated"
            className="w-full inline-flex items-center justify-center gap-1.5 min-h-11 px-6 py-2.5 rounded-full bg-sx-green hover:bg-sx-green-hover text-white text-sm font-bold transition-colors"
          >
            <span>Sign In Now</span>
            <ArrowRight className="w-4 h-4" />
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="w-full max-w-md bg-sx-canvas border border-sx-border rounded-2xl p-6 sm:p-8 shadow-floating space-y-5">
      <div className="text-center">
        <div className="w-12 h-12 rounded-2xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text mx-auto mb-3">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <h1 className="text-2xl font-extrabold text-sx-ink font-display">Set New Password</h1>
        <p className="text-xs text-sx-muted mt-1">
          Choose a strong password to protect your eFootballMarket account.
        </p>
      </div>

      {hasAuthenticatedSession === false && (
        <div className="p-3.5 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text text-xs space-y-1.5">
          <p className="font-bold">No active session to update</p>
          <p className="leading-relaxed">
            Open the password reset link from your email or verify a fresh 8-digit code on{" "}
            <Link href="/forgot-password" className="underline font-bold">
              Forgot Password
            </Link>
            .
          </p>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleUpdatePassword} className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="reset-new-password" className="text-xs font-semibold text-sx-ink">
              New Password
            </label>
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-sx-muted hover:text-sx-ink"
            >
              {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPassword ? "Hide" : "Show"}</span>
            </button>
          </div>
          <Input
            id="reset-new-password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            placeholder="At least 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            leftIcon={<Lock className="w-4 h-4" />}
            required
          />
        </div>

        <Input
          label="Confirm New Password"
          type={showPassword ? "text" : "password"}
          autoComplete="new-password"
          placeholder="Re-enter your password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          leftIcon={<Lock className="w-4 h-4" />}
          required
        />

        <div className="p-3.5 rounded-xl bg-sx-stone border border-sx-border text-xs space-y-1.5">
          <p className="font-bold text-sx-ink">Password Requirements:</p>
          <div className={`flex items-center gap-2 ${policy.hasMinLength ? "text-sx-green-text" : "text-sx-muted"}`}>
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>At least 8 characters</span>
          </div>
          <div className={`flex items-center gap-2 ${policy.hasUppercase && policy.hasLowercase ? "text-sx-green-text" : "text-sx-muted"}`}>
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Uppercase &amp; lowercase letters</span>
          </div>
          <div className={`flex items-center gap-2 ${policy.hasNumber ? "text-sx-green-text" : "text-sx-muted"}`}>
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Contains at least one number</span>
          </div>
          <div className={`flex items-center gap-2 ${policy.hasSymbol ? "text-sx-green-text" : "text-sx-muted"}`}>
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Contains a special symbol (e.g. !@#$)</span>
          </div>
          <div className={`flex items-center gap-2 ${passwordsMatch ? "text-sx-green-text" : "text-sx-muted"}`}>
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Passwords match</span>
          </div>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full font-bold"
          isLoading={loading}
          disabled={hasAuthenticatedSession !== true || !policy.isValid || !passwordsMatch || loading}
        >
          Save New Password
        </Button>

        <div className="text-center pt-1">
          <Link href="/login" className="text-xs font-semibold text-sx-muted hover:text-sx-ink transition-colors">
            Cancel &amp; Return to Sign In
          </Link>
        </div>
      </form>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="flex-1 w-full flex items-center justify-center px-4 py-8 sm:py-12">
      <Suspense fallback={<div className="text-sx-muted text-sm">Loading security...</div>}>
        <ResetPasswordForm />
      </Suspense>
    </div>
  );
}

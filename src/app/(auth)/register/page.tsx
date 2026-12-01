"use client";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { createClient } from "@/lib/supabase/client";
import {
  Lock,
  Mail,
  Phone,
  User,
  AlertCircle,
  KeyRound,
  CheckCircle2,
  Eye,
  EyeOff,
} from "lucide-react";
import { OtpCodeInput } from "@/components/auth/OtpCodeInput";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { AuthBenefitsPanel } from "@/components/auth/AuthBenefitsPanel";
import { isKenyanMobileNumber, normalizePhoneNumber } from "@/lib/utils/phone";
import { evaluatePasswordPolicy } from "@/lib/security/passwordPolicy";
import { getPostAuthPath, getSafeRedirectPath, isCompleteEmailCode, isSessionForEmail } from "@/lib/auth/flow";
import { isEmailDerivedUsername, isReservedUsername } from "@/lib/profile/username";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, useEffect } from "react";

function getCurrentAppOrigin(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return process.env.NEXT_PUBLIC_APP_URL || "https://www.efootballmarket.co.ke";
}

function RegisterForm() {
  const searchParams = useSearchParams();
  const redirect = getSafeRedirectPath(searchParams.get("redirect"));
  const rawRef = searchParams.get("ref") || "";
  const refParam = /^[a-z0-9_-]{3,50}$/i.test(rawRef) ? rawRef : "";
  const messageParam = searchParams.get("message");
  const [referral, setReferral] = useState<{ code: string; state: "checking" | "verified" | "error"; name: string; message: string } | null>(null);
  // A client-side query-param change must not reuse a verified result (or a
  // signed cookie promise) from a different inviter while its fetch is pending.
  const activeReferral = rawRef && refParam && referral?.code === refParam ? referral : null;
  const referralState = !rawRef ? null : !refParam ? "error" : activeReferral?.state || "checking";

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(
    messageParam === "auth-callback-failed"
      ? "Google sign-up could not complete. Please try again, or register with email."
      : messageParam === "google-consent-required"
      ? "Please confirm the Terms and that you are 18 or older before finishing Google sign-up."
      : messageParam === "google-account-not-found"
      ? "No eFootballMarket profile is set up for that Google account yet. Please use Sign up with Google to finish creating your account."
      : messageParam === "google-profile-check-failed"
      ? "We couldn’t verify your eFootballMarket profile. Please try signing up with Google again in a moment."
      : messageParam === "google-profile-setup-failed"
      ? "Google verified your account, but profile setup did not finish. Please try Sign up with Google again to complete registration."
      : ""
  );
  const [emailConfirmationSent, setEmailConfirmationSent] = useState(false);

  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(45);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState("");

  // Resolve the inviter and set a signed, HttpOnly first-signup cookie BEFORE
  // email signup or the offsite Google redirect. An arbitrary ?ref= is never
  // presented as a confirmed inviter.
  useEffect(() => {
    if (!rawRef) return;
    if (!refParam) { setReferral({ code: rawRef, state: "error", name: "", message: "This invitation code is invalid." }); return; }
    const controller = new AbortController();
    setReferral({ code: refParam, state: "checking", name: "", message: "" });
    fetch("/api/invite/capture", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: refParam }), signal: controller.signal,
    }).then(async (response) => {
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not verify this invitation.");
      if (!result.valid || !result.inviterName) throw new Error("Invalid invitation response.");
      if (!controller.signal.aborted) setReferral({ code: refParam, state: "verified", name: result.inviterName, message: "" });
    }).catch((error) => {
      if (!controller.signal.aborted) setReferral({ code: refParam, state: "error", name: "", message: error instanceof Error ? error.message : "Invite verification failed." });
    });
    return () => controller.abort();
  }, [rawRef, refParam]);

  // Restore pending OTP state if mobile browser reloaded the tab while user checked Gmail
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("efm_pending_signup");
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved?.email && Date.now() - Number(saved.ts || 0) < 20 * 60 * 1000) {
          setEmail(saved.email);
          if (saved.username) setUsername(saved.username);
          if (saved.fullName) setFullName(saved.fullName);
          if (saved.phoneNumber) setPhoneNumber(saved.phoneNumber);
          setEmailConfirmationSent(true);
        } else {
          sessionStorage.removeItem("efm_pending_signup");
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  useEffect(() => {
    if (!emailConfirmationSent || resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [emailConfirmationSent, resendCooldown]);

  const syncProfileAndNavigate = async (payload?: {
    username?: string;
    firstName?: string;
    lastName?: string;
    phoneNumber?: string;
  }) => {
    try {
      sessionStorage.removeItem("efm_pending_signup");
    } catch {
      // Storage is optional; keep profile sync going.
    }

    let needsProfileCompletion: boolean | null = null;
    try {
      const response = await fetch("/api/auth/sync-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload || {}),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.success === true && typeof result.needsProfileCompletion === "boolean") {
        needsProfileCompletion = result.needsProfileCompletion;
      }
    } catch {
      // The signed-in user can retry setup from Profile rather than bypassing it.
    }

    window.location.assign(getPostAuthPath(redirect, needsProfileCompletion));
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rawRef && referralState !== "verified") {
      setError("Verify this invitation first, or register without a referral link.");
      return;
    }
    setLoading(true);
    setError("");

    const normalizedEmail = email.trim().toLowerCase();

    const passwordCheck = evaluatePasswordPolicy(password);
    if (!passwordCheck.isValid) {
      setError(passwordCheck.firstError || "Please choose a stronger password.");
      setLoading(false);
      return;
    }

    if (!termsAccepted) {
      setError("Please accept the Terms of Service and Escrow Rules.");
      setLoading(false);
      return;
    }

    if (!ageConfirmed) {
      setError("You must confirm that you are 18 or older to create an account.");
      setLoading(false);
      return;
    }

    const normalized = normalizePhoneNumber(phoneNumber);
    if (!isKenyanMobileNumber(phoneNumber)) {
      setError("Please enter a valid Kenyan number (e.g. 0712345678 or +254712345678).");
      setLoading(false);
      return;
    }

    const nameParts = fullName.trim().split(/\s+/);
    const firstName = nameParts[0] || "";
    const lastName = nameParts.slice(1).join(" ");
    if (!firstName || firstName.length > 60 || lastName.length > 60) {
      setError("Please enter your name (up to 60 characters for each part).");
      setLoading(false);
      return;
    }
    const cleanUsername = username.toLowerCase().trim();
    if (!/^[a-z0-9_-]{3,24}$/.test(cleanUsername)) {
      setError("Username must be 3–24 characters using letters, numbers, underscores or hyphens.");
      setLoading(false);
      return;
    }
    if (isReservedUsername(cleanUsername) || isEmailDerivedUsername(cleanUsername, normalizedEmail)) {
      setError("Choose a different public username; staff names and your email address are not allowed.");
      setLoading(false);
      return;
    }

    const internationalPhone = normalized.international;

    try {
      const appOrigin = getCurrentAppOrigin();
      const emailRedirectTo = `${appOrigin}/auth/callback?redirect=${encodeURIComponent(redirect)}`;

      const supabase = createClient();
      const { data: authData, error: authError } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          emailRedirectTo,
          data: {
            first_name: firstName,
            last_name: lastName,
            username: cleanUsername,
            phone_number: internationalPhone,
            terms_accepted_at: new Date().toISOString(),
            age_confirmed_at: new Date().toISOString(),
          },
        },
      });

      if (authError) {
        if (authError.message.toLowerCase().includes("already registered")) {
          throw new Error(
            "An account with this email already exists. Tap 'Sign In' at the bottom of the form."
          );
        }
        throw new Error(authError.message);
      }

      // Detect Supabase existing-email response (identities === []) where no new code is emailed
      if (
        authData.user &&
        Array.isArray(authData.user.identities) &&
        authData.user.identities.length === 0
      ) {
        setError(
          "This email is already registered on eFootballMarket. Please tap 'Sign In' below to access your account."
        );
        setLoading(false);
        return;
      }

      // Case A: Supabase returned an active session immediately (email auto-confirm enabled)
      if (authData.session) {
        if (!isSessionForEmail(authData.session, normalizedEmail)) {
          throw new Error("Registration returned a session for a different email. Please sign in again.");
        }
        await syncProfileAndNavigate({
          username: cleanUsername,
          firstName,
          lastName,
          phoneNumber: internationalPhone,
        });
        return;
      }

      // Case B: Email verification code required — persist pending state across mobile app-switches
      try {
        sessionStorage.setItem(
          "efm_pending_signup",
          JSON.stringify({
            email: normalizedEmail,
            username: cleanUsername,
            fullName: fullName.trim(),
            phoneNumber: internationalPhone,
            ts: Date.now(),
          })
        );
      } catch {}

      setEmailConfirmationSent(true);
      setResendCooldown(45);
      setLoading(false);
    } catch (err: any) {
      setError(err.message || "Registration failed. Please try again.");
      setLoading(false);
    }
  };

  const handleVerifyCode = async (codeToVerify?: string) => {
    const token = (codeToVerify || code).trim();
    if (!isCompleteEmailCode(token)) {
      setError("Please enter the complete 8-digit code from your email.");
      return;
    }

    setVerifying(true);
    setError("");

    try {
      const normalizedEmail = email.trim().toLowerCase();
      const supabase = createClient();
      let { data, error: verifyErr } = await supabase.auth.verifyOtp({
        email: normalizedEmail,
        token,
        type: "signup",
      });

      if (verifyErr) {
        const fallback = await supabase.auth.verifyOtp({
          email: normalizedEmail,
          token,
          type: "email",
        });
        data = fallback.data;
        verifyErr = fallback.error;
      }

      if (verifyErr) {
        throw new Error(verifyErr.message || "Invalid or expired verification code.");
      }
      if (data?.session && !isSessionForEmail(data.session, normalizedEmail)) {
        throw new Error("The verification session does not match this email. Please sign in again.");
      }

      if (!data?.session && password) {
        const { data: signInData, error: passwordSignInError } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (passwordSignInError || !isSessionForEmail(signInData.session, normalizedEmail)) {
          throw new Error(
            "Your email was verified, but automatic sign-in failed. Please return to Sign In and use your password."
          );
        }
      }

      const { data: verifiedUser, error: userError } = await supabase.auth.getUser();
      if (userError || verifiedUser.user?.email?.trim().toLowerCase() !== normalizedEmail) {
        throw new Error(
          "Your email was verified, but no matching sign-in session was created. Please use Sign In to continue."
        );
      }

      const nameParts = fullName.trim().split(/\s+/);
      const cleanUsername = username.toLowerCase().trim().replace(/[^a-z0-9_-]/g, "");
      const normPhone = phoneNumber ? normalizePhoneNumber(phoneNumber) : null;

      await syncProfileAndNavigate({
        username: cleanUsername.length >= 3 ? cleanUsername : undefined,
        firstName: nameParts[0] || undefined,
        lastName: nameParts.slice(1).join(" ") || undefined,
        phoneNumber: normPhone?.isValid ? normPhone.international : phoneNumber || undefined,
      });
    } catch (err: any) {
      setError(err.message || "Code verification failed. Please check the code and try again.");
      setVerifying(false);
    }
  };

  const handleResendCode = async () => {
    if (resendCooldown > 0 || resending) return;
    setResending(true);
    setError("");
    setResendMessage("");

    try {
      const appOrigin = getCurrentAppOrigin();
      const supabase = createClient();
      const { error: resendErr } = await supabase.auth.resend({
        type: "signup",
        email: email.trim().toLowerCase(),
        options: {
          emailRedirectTo: `${appOrigin}/auth/callback?redirect=${encodeURIComponent(redirect)}`,
        },
      });

      if (resendErr) {
        throw new Error(resendErr.message);
      }

      setResendMessage("A fresh verification code has been sent to your email!");
      setResendCooldown(45);
    } catch (err: any) {
      setError(err.message || "Failed to resend code.");
    } finally {
      setResending(false);
    }
  };

  const handleOpenEmailApp = () => {
    if (typeof window === "undefined") return;
    window.open("https://mail.google.com", "_blank", "noopener,noreferrer");
  };

  if (emailConfirmationSent) {
    return (
      <div className="w-full max-w-md bg-sx-canvas border border-sx-border rounded-2xl p-5 sm:p-8 shadow-panel space-y-5 text-center">
        <div className="w-12 h-12 rounded-2xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text mx-auto">
          <KeyRound className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="text-2xl font-extrabold text-sx-ink font-display">Verify Your Email</h2>
          <p className="text-xs text-sx-muted leading-relaxed break-all">
            Enter the verification code or tap the link sent to{" "}
            <strong className="text-sx-ink font-mono">{email}</strong>
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs flex items-start gap-2 text-left">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{error}</span>
          </div>
        )}

        {resendMessage && (
          <div className="p-3 rounded-lg bg-sx-green-tint border border-sx-green-border text-sx-green-text text-xs flex items-start gap-2 text-left">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{resendMessage}</span>
          </div>
        )}

        <div className="py-1">
          <OtpCodeInput
            value={code}
            length={8}
            onChange={(val) => {
              setCode(val);
              setError("");
            }}
            onComplete={handleVerifyCode}
            disabled={verifying}
            autoFocus={true}
          />
        </div>

        <Button
          type="button"
          variant="primary"
          size="lg"
          onClick={() => handleVerifyCode()}
          isLoading={verifying}
          disabled={!isCompleteEmailCode(code) || verifying}
          className="w-full font-bold"
        >
          Verify &amp; Start Trading
        </Button>

        <div className="flex flex-col gap-2.5 pt-2 text-xs border-t border-sx-border">
          <div className="flex items-center justify-between text-sx-muted">
            <span>Didn&apos;t get the code?</span>
            <button
              type="button"
              onClick={handleResendCode}
              disabled={resendCooldown > 0 || resending}
              className="text-sx-green-text hover:underline font-bold py-1 disabled:text-sx-muted disabled:cursor-not-allowed"
            >
              {resending
                ? "Sending..."
                : resendCooldown > 0
                ? `Resend in ${resendCooldown}s`
                : "Resend Code"}
            </button>
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={handleOpenEmailApp}
              className="text-sx-muted hover:text-sx-ink flex items-center gap-1.5 py-1 transition-colors"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Open Gmail in New Tab</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEmailConfirmationSent(false);
                setCode("");
                setError("");
                try {
                  sessionStorage.removeItem("efm_pending_signup");
                } catch {}
              }}
              className="text-sx-muted hover:text-sx-ink py-1 transition-colors"
            >
              Edit Details
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md bg-sx-canvas border border-sx-border rounded-2xl p-5 sm:p-8 shadow-panel space-y-5">
      <div className="space-y-1">
        <span className="text-[11px] font-mono uppercase tracking-wider text-sx-green-text font-bold">
          New Trader Account
        </span>
        <h1 className="text-2xl font-extrabold text-sx-ink font-display tracking-tight">
          Create Your Account
        </h1>
        <p className="text-xs text-sx-muted">
          Browse and list seller-provided Konami eFootball squads. Account contents are not pre-audited; buyer protection applies only to eligible published-listing orders paid through marketplace checkout.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{error}</span>
        </div>
      )}

      {rawRef && (
        <div role={referralState === "error" ? "alert" : "status"} className={`rounded-xl border p-3 text-xs ${referralState === "error" ? "border-sx-red-border bg-sx-red-tint text-sx-red-text" : "border-sx-green-border bg-sx-green-tint text-sx-green-text"}`}>
          {referralState === "checking" ? "Verifying invitation…" : referralState === "verified" ? <>Invited by <strong>@{activeReferral?.name}</strong>. Credit is recorded only after a new account verifies its email.</> : <>{activeReferral?.message || "This invitation code is invalid."} <button type="button" className="font-bold underline" onClick={() => window.location.reload()}>Retry</button> or <Link href="/register" className="font-bold underline">register without using this link</Link>.</>}
        </div>
      )}

      {/* 1-Tap Google Registration */}
      <GoogleSignInButton
        redirect={redirect}
        label="Sign up with Google"
        intent="signup"
        consentConfirmed={termsAccepted && ageConfirmed}
        disabled={!termsAccepted || !ageConfirmed || Boolean(rawRef && referralState !== "verified")}
      />
      {(!termsAccepted || !ageConfirmed) && (
        <p className="text-center text-[11px] text-sx-muted">
          Accept the Terms and confirm you are 18 or older below to continue with Google.
        </p>
      )}

      <div className="relative flex items-center justify-center">
        <div className="border-t border-sx-border w-full" />
        <span className="bg-sx-canvas px-3 text-[11px] font-semibold text-sx-muted uppercase tracking-wider shrink-0">
          Or register with email
        </span>
        <div className="border-t border-sx-border w-full" />
      </div>

      <form onSubmit={handleRegister} className="space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Full Name"
            autoComplete="name"
            placeholder="e.g. Brian Otieno"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          <Input
            label="Username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="e.g. pesmaster254"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            leftIcon={<User className="w-4 h-4" />}
            required
          />
        </div>

        <Input
          label="Email Address"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="you@domain.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          leftIcon={<Mail className="w-4 h-4" />}
          required
        />

        <Input
          label="M-Pesa / WhatsApp Phone Number"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="0712345678"
          value={phoneNumber}
          onChange={(e) => setPhoneNumber(e.target.value)}
          leftIcon={<Phone className="w-4 h-4 text-sx-green-text" />}
          required
        />

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="register-password" className="text-xs font-semibold text-sx-ink">
              Password (8+ characters)
            </label>
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-sx-muted hover:text-sx-ink py-0.5"
            >
              {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPassword ? "Hide" : "Show"}</span>
            </button>
          </div>
          <Input
            id="register-password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            placeholder="8+ chars, A-Z, a-z, 0-9, symbol"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            leftIcon={<Lock className="w-4 h-4" />}
            required
          />
          <p className="text-[11px] text-sx-muted mt-1">
            Must be 8+ characters with uppercase, lowercase, a number, and a symbol (e.g. @, !, #).
          </p>
        </div>

        <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
          <input
            type="checkbox"
            checked={termsAccepted}
            onChange={(e) => setTermsAccepted(e.target.checked)}
            className="mt-0.5 w-4 h-4 shrink-0 rounded bg-sx-canvas border-sx-border-strong text-sx-green focus:ring-sx-green"
          />
          <span className="text-xs text-sx-muted leading-relaxed">
            I agree to the{" "}
            <Link
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sx-green-text font-semibold hover:underline"
            >
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link
              href="/escrow-guarantee"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sx-green-text font-semibold hover:underline"
            >
              Escrow Rules
            </Link>
            .
          </span>
        </label>

        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={ageConfirmed}
            onChange={(e) => setAgeConfirmed(e.target.checked)}
            className="mt-0.5 w-4 h-4 shrink-0 rounded bg-sx-canvas border-sx-border-strong text-sx-green focus:ring-sx-green"
          />
          <span className="text-xs text-sx-muted leading-relaxed">
            I confirm that I am 18 years of age or older.
          </span>
        </label>

        <Button type="submit" variant="primary" size="lg" className="w-full font-bold" isLoading={loading} disabled={Boolean(rawRef && referralState !== "verified")}>
          Create Account
        </Button>
      </form>

      <div className="text-center text-xs text-sx-muted border-t border-sx-border pt-4">
        Already have an account?{" "}
        <Link
          href={`/login?redirect=${encodeURIComponent(redirect)}${
            email ? `&email=${encodeURIComponent(email.trim())}` : ""
          }`}
          className="inline-block py-1 text-sx-green-text hover:underline font-bold"
        >
          Sign In
        </Link>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <div className="flex-1 w-full flex items-center justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-6 flex justify-center">
          <Suspense fallback={<div className="text-sx-muted text-sm py-12">Loading registration...</div>}>
            <RegisterForm />
          </Suspense>
        </div>
        <div className="lg:col-span-6">
          <AuthBenefitsPanel mode="register" />
        </div>
      </div>
    </div>
  );
}

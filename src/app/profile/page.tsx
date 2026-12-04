"use client";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { createClient } from "@/lib/supabase/client";
import { evaluatePasswordPolicy } from "@/lib/security/passwordPolicy";
import { isKenyanMobileNumber, normalizePhoneNumber } from "@/lib/utils/phone";
import { getSafeRedirectPath } from "@/lib/auth/flow";
import { getPublicStorefrontPath } from "@/lib/security/publicSanitizer";
import { getMissingProfileDetails } from "@/lib/profile/completion";
import { isEmailDerivedUsername } from "@/lib/profile/username";
import {
  User,
  Mail,
  Lock,
  Phone,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Save,
  ArrowRight,
  Users,
  Copy,
  Check,
  MessageCircle,
  ExternalLink,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

function ProfileContent() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"details" | "email" | "security" | "invites">("details");
  const [copiedLink, setCopiedLink] = useState(false);
  const [appOrigin, setAppOrigin] = useState("https://www.efootballmarket.co.ke");
  const [loadingUser, setLoadingUser] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [updatingEmail, setUpdatingEmail] = useState(false);
  const [updatingPassword, setUpdatingPassword] = useState(false);

  const [userId, setUserId] = useState("");
  const [currentEmail, setCurrentEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [username, setUsername] = useState("");
  const [savedInviteUsername, setSavedInviteUsername] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [isVerifiedSeller, setIsVerifiedSeller] = useState(false);
  const [createdAt, setCreatedAt] = useState("");

  const [newEmail, setNewEmail] = useState("");
  const [emailSuccess, setEmailSuccess] = useState("");
  const [emailError, setEmailError] = useState("");

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSuccess, setPasswordSuccess] = useState("");
  const [passwordError, setPasswordError] = useState("");

  const [profileSuccess, setProfileSuccess] = useState("");
  const [profileError, setProfileError] = useState("");
  const [profileSetupReminder, setProfileSetupReminder] = useState(false);
  const [profileSetupMode, setProfileSetupMode] = useState<"required" | "retry" | null>(null);
  const [continuePath, setContinuePath] = useState("/dashboard/buyer");
  const [retryingSetup, setRetryingSetup] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setAppOrigin(window.location.origin);
    }
    const currentUrl = new URL(window.location.href);
    const profileSetupState = currentUrl.searchParams.get("profile_setup");
    const setupWasRequested = profileSetupState === "required" || profileSetupState === "retry";
    if (setupWasRequested) {
      setProfileSetupMode(profileSetupState === "required" ? "required" : "retry");
      const destination = getSafeRedirectPath(currentUrl.searchParams.get("continue"));
      setContinuePath(destination.startsWith("/profile") ? "/dashboard/buyer" : destination);
    }
    if (profileSetupState) {
      currentUrl.searchParams.delete("profile_setup");
      window.history.replaceState(window.history.state, "", `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
    }

    async function loadUserData() {
      try {
        const supabase = createClient();
        const {
          data: { user },
          error: userErr,
        } = await supabase.auth.getUser();

        if (userErr || !user) {
          router.push("/login?redirect=/profile");
          return;
        }

        setUserId(user.id);
        setCurrentEmail(user.email || "");
        setCreatedAt(user.created_at || "");

        // Own row via SECURITY DEFINER RPC; public.profiles no longer exposes
        // email/phone/balances to an ordinary authenticated session.
        const { data: rpcRow } = await supabase.rpc("get_my_profile");
        const profile = Array.isArray(rpcRow) ? rpcRow[0] : rpcRow;

        if (profile) {
          setFirstName(profile.first_name || "");
          setLastName(profile.last_name || "");
          setUsername(profile.username || "");
          setSavedInviteUsername(profile.is_suspended ? "" : (profile.username || ""));
          setPhoneNumber(
            profile.phone_number && profile.phone_number !== "+254700000000"
              ? profile.phone_number
              : ""
          );
          setIsVerifiedSeller(profile.is_verified_seller || false);
          setProfileSetupReminder(setupWasRequested && getMissingProfileDetails(profile, user.email).length > 0);
        } else {
          setSavedInviteUsername("");
          const meta = user.user_metadata || {};
          setFirstName(meta.first_name || "");
          setLastName(meta.last_name || "");
          setUsername(
            meta.username || `trader_${user.id.replace(/-/g, "").slice(0, 12)}`
          );
          setPhoneNumber(meta.phone_number || "");
          setProfileSetupReminder(
            setupWasRequested &&
              getMissingProfileDetails({
                first_name: meta.first_name || "",
                username: meta.username || `trader_${user.id.replace(/-/g, "").slice(0, 12)}`,
                phone_number: meta.phone_number || "",
              }, user.email).length > 0
          );
        }
      } catch (err) {
        console.error("Failed to load user profile:", err);
      } finally {
        setLoadingUser(false);
      }
    }

    loadUserData();
  }, [router]);

  const finishProfileSetup = async () => {
    const response = await fetch("/api/auth/sync-profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success !== true) {
      setProfileSetupMode("retry");
      throw new Error(result.error || "Account setup could not be confirmed. Retry or contact support.");
    }
    if (result.needsProfileCompletion !== false) {
      setProfileSetupMode("required");
      setProfileSetupReminder(true);
      throw new Error("Add your name, public username and Kenyan M-Pesa number to finish setup.");
    }
    setProfileSetupMode(null);
    setProfileSetupReminder(false);
    window.location.assign(continuePath);
  };

  const handleRetrySetup = async () => {
    setRetryingSetup(true);
    setProfileError("");
    try {
      await finishProfileSetup();
    } catch (err: any) {
      setProfileError(err.message || "Account setup could not be confirmed. Please contact support.");
    } finally {
      setRetryingSetup(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileSuccess("");
    setProfileError("");

    const normPhone = normalizePhoneNumber(phoneNumber);
    if (profileSetupMode && !phoneNumber.trim()) {
      setProfileError("Add a Safaricom M-Pesa number to finish setting up your account.");
      setSavingProfile(false);
      return;
    }
    if (phoneNumber && !isKenyanMobileNumber(phoneNumber)) {
      setProfileError("Please enter a Kenyan mobile number (e.g. 0712345678 or +254712345678).");
      setSavingProfile(false);
      return;
    }

    const cleanUsername = username.toLowerCase().trim();

    // Never silently strip characters from a public username. A malformed
    // input must be corrected explicitly before a storefront link is created.
    if (!/^[a-z0-9_-]{3,24}$/.test(cleanUsername)) {
      setProfileError(
        "Username must be 3 to 24 characters, using letters, numbers, underscores or hyphens."
      );
      setSavingProfile(false);
      return;
    }

    if (isEmailDerivedUsername(cleanUsername, currentEmail)) {
      setProfileError("Choose a public username other than your email address.");
      setSavingProfile(false);
      return;
    }

    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          username: cleanUsername,
          phoneNumber: normPhone.isValid ? normPhone.international : phoneNumber.trim(),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true) {
        throw new Error(result.error || "Failed to save profile changes.");
      }

      setUsername(cleanUsername);
      setSavedInviteUsername(cleanUsername);
      if (profileSetupMode) {
        await finishProfileSetup();
      } else {
        setProfileSuccess("Profile settings saved.");
      }
    } catch (err: any) {
      setProfileError(err.message || "Failed to save profile changes.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUpdateEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim() || newEmail.trim() === currentEmail) {
      setEmailError("Please enter a different email address.");
      return;
    }

    setUpdatingEmail(true);
    setEmailSuccess("");
    setEmailError("");

    try {
      const supabase = createClient();
      const appOrigin =
        typeof window !== "undefined" && window.location?.origin
          ? window.location.origin
          : process.env.NEXT_PUBLIC_APP_URL || "https://www.efootballmarket.co.ke";
      const { error: emailErr } = await supabase.auth.updateUser(
        { email: newEmail.trim() },
        { emailRedirectTo: `${appOrigin}/auth/callback?redirect=/profile` }
      );

      if (emailErr) {
        throw new Error(emailErr.message);
      }

      setEmailSuccess(
        `Confirmation link sent to ${newEmail.trim()}. Approve it in your new inbox to complete the switch.`
      );
      setNewEmail("");
    } catch (err: any) {
      setEmailError(err.message || "Could not update email address.");
    } finally {
      setUpdatingEmail(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const policy = evaluatePasswordPolicy(newPassword);
    if (!policy.isValid) {
      setPasswordError(policy.firstError || "Password does not meet complexity requirements.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError("Passwords do not match.");
      return;
    }

    setUpdatingPassword(true);
    setPasswordSuccess("");
    setPasswordError("");

    try {
      const supabase = createClient();
      const { error: passErr } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (passErr) {
        throw new Error(passErr.message);
      }

      setPasswordSuccess("Password updated successfully.");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: any) {
      setPasswordError(err.message || "Failed to update password.");
    } finally {
      setUpdatingPassword(false);
    }
  };

  if (loadingUser) {
    return (
      <div className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-16 text-center text-sx-muted">
        <div className="w-8 h-8 border-2 border-sx-green border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <p className="text-xs">Loading account settings...</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sx-border pb-5">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-sx-green-text">
            Account Center
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-sx-ink font-display tracking-tight mt-0.5">
            Profile &amp; Security Settings
          </h1>
          <p className="text-xs sm:text-sm text-sx-muted mt-1">
            Manage your storefront username, Safaricom M-Pesa number, email, and password.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {username && (
            <Link href={getPublicStorefrontPath(userId, username)}>
              <Button variant="secondary" size="sm" className="text-xs">
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Storefront</span>
              </Button>
            </Link>
          )}
          <Link href="/dashboard/buyer">
            <Button variant="secondary" size="sm" className="text-xs">
              Buyer Hub
            </Button>
          </Link>
          <Link href="/dashboard/seller">
            <Button variant="secondary" size="sm" className="text-xs">
              Seller Hub
            </Button>
          </Link>
        </div>
      </div>

      {/* Trust & Account Status Card */}
      <div className="p-5 rounded-2xl bg-sx-stone border border-sx-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold text-sx-ink">
                {username ? `@${username}` : "Trader Account"}
              </span>
              {isVerifiedSeller ? (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sx-green-tint text-sx-green-text border border-sx-green-border">
                  Seller ID &amp; M-Pesa Checked
                </span>
              ) : (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sx-canvas text-sx-ink border border-sx-border">
                  Escrow Trader
                </span>
              )}
            </div>
            <p className="text-xs text-sx-muted mt-0.5">
              Protected under Kenyan Data Protection Act (2019) &amp; Till 1572931 Escrow Rules
            </p>
          </div>
        </div>

        <div className="text-xs text-sx-muted sm:text-right shrink-0">
          <p>
            Joined:{" "}
            <strong className="text-sx-ink">
              {createdAt ? new Date(createdAt).toLocaleDateString("en-KE") : "Active"}
            </strong>
          </p>
          <p className="font-mono text-[11px] text-sx-muted mt-0.5">UID: {userId.slice(0, 12)}...</p>
        </div>
      </div>

      {/* Interactive Profile Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar p-1 rounded-xl bg-sx-stone border border-sx-border w-fit max-w-full">
        <button
          type="button"
          onClick={() => setActiveTab("details")}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 ${
            activeTab === "details"
              ? "bg-sx-canvas text-sx-ink border border-sx-border shadow-card"
              : "text-sx-muted hover:text-sx-ink"
          }`}
        >
          <User className="w-3.5 h-3.5" />
          <span>Details &amp; M-Pesa</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("email")}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 ${
            activeTab === "email"
              ? "bg-sx-canvas text-sx-ink border border-sx-border shadow-card"
              : "text-sx-muted hover:text-sx-ink"
          }`}
        >
          <Mail className="w-3.5 h-3.5" />
          <span>Email</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("security")}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 ${
            activeTab === "security"
              ? "bg-sx-canvas text-sx-ink border border-sx-border shadow-card"
              : "text-sx-muted hover:text-sx-ink"
          }`}
        >
          <Lock className="w-3.5 h-3.5" />
          <span>Password</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("invites")}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 ${
            activeTab === "invites"
              ? "bg-sx-canvas text-sx-ink border border-sx-border shadow-card"
              : "text-sx-muted hover:text-sx-ink"
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Referrals</span>
        </button>
      </div>

      {/* Tab 1: Personal Details */}
      {activeTab === "details" && (
        <div className="p-6 rounded-2xl bg-sx-canvas border border-sx-border space-y-5">
          <div className="border-b border-sx-border pb-3">
            <h2 className="text-base font-bold text-sx-ink font-display">Personal &amp; Payout Details</h2>
            <p className="text-xs text-sx-muted mt-0.5">
              Your username helps identify your public catalog. Email-like usernames use an email-free storefront link; this phone is used for M-Pesa checkout and seller payouts. Withdrawals are reviewed and arranged manually.
            </p>
          </div>

          {profileSetupMode === "retry" && (
            <div role="alert" className="p-3 rounded-lg border border-sx-amber-border bg-sx-amber-tint text-sx-amber-text text-xs space-y-2">
              <p>We could not confirm your account setup yet. Review your details or retry before continuing to checkout or listings.</p>
              <div className="flex flex-wrap gap-3 font-semibold">
                <button type="button" onClick={handleRetrySetup} disabled={retryingSetup} className="underline disabled:opacity-60">
                  {retryingSetup ? "Checking setup..." : "Retry account setup"}
                </button>
                <Link href="/contact" className="underline">Contact support</Link>
              </div>
            </div>
          )}
          {profileSetupReminder && (
            <div role="alert" className="p-3 rounded-lg border border-sx-amber-border bg-sx-amber-tint text-sx-amber-text text-xs">
              A few profile details are missing. Add your name, public username, and Kenyan M-Pesa number, then save to finish setting up your account.
            </div>
          )}

          {profileError && (
            <div className="p-3 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{profileError}</span>
            </div>
          )}

          {profileSuccess && (
            <div className="p-3 rounded-lg bg-sx-green-tint border border-sx-green-border text-sx-green-text text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{profileSuccess}</span>
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="space-y-4 max-w-xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="First Name"
                placeholder="Brian"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                required
              />
              <Input
                label="Last Name"
                placeholder="Otieno"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
              />
            </div>

            <Input
              label="Storefront Username"
              placeholder="e.g. pesmaster254"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              helperText="Lowercase letters, numbers, and underscores only"
              required
            />

            <Input
              label="Safaricom M-Pesa & WhatsApp Number"
              type="tel"
              placeholder="0712345678 or +254712345678"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              leftIcon={<Phone className="w-4 h-4 text-sx-green-text" />}
              helperText={profileSetupMode ? "Required to finish account setup; used for checkout and seller payouts (reviewed manual withdrawals)" : "Used for STK Push prompts and reviewed manual seller withdrawals"}
              required={Boolean(profileSetupMode)}
            />

            <Button type="submit" variant="primary" size="md" className="font-bold" isLoading={savingProfile}>
              <Save className="w-4 h-4" />
              <span>Save Changes</span>
            </Button>
          </form>
        </div>
      )}

      {/* Tab 2: Email Management */}
      {activeTab === "email" && (
        <div className="p-6 rounded-2xl bg-sx-canvas border border-sx-border space-y-5">
          <div className="border-b border-sx-border pb-3">
            <h2 className="text-base font-bold text-sx-ink font-display">Email Address</h2>
            <p className="text-xs text-sx-muted mt-0.5">
              Used for sign-in OTPs, magic links, and escrow handover alerts.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-sx-stone border border-sx-border max-w-xl">
            <span className="text-[11px] text-sx-muted block font-semibold uppercase tracking-wider">Current Email</span>
            <div className="flex items-center gap-2 mt-1">
              <strong className="text-sx-ink text-sm font-mono truncate">{currentEmail}</strong>
              <span className="text-[10px] bg-sx-green-tint text-sx-green-text border border-sx-green-border px-2 py-0.5 rounded-full font-bold shrink-0">
                Verified
              </span>
            </div>
          </div>

          {emailError && (
            <div className="p-3 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs flex items-center gap-2 max-w-xl">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{emailError}</span>
            </div>
          )}

          {emailSuccess && (
            <div className="p-3 rounded-lg bg-sx-green-tint border border-sx-green-border text-sx-green-text text-xs flex items-center gap-2 max-w-xl">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{emailSuccess}</span>
            </div>
          )}

          <form onSubmit={handleUpdateEmail} className="space-y-4 max-w-xl">
            <Input
              label="New Email Address"
              type="email"
              inputMode="email"
              placeholder="newaddress@domain.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              required
            />

            <Button type="submit" variant="secondary" size="md" className="font-bold" isLoading={updatingEmail}>
              <Mail className="w-4 h-4" />
              <span>Update Email</span>
            </Button>
          </form>
        </div>
      )}

      {/* Tab 3: Password & Security */}
      {activeTab === "security" && (
        <div className="p-6 rounded-2xl bg-sx-canvas border border-sx-border space-y-5">
          <div className="border-b border-sx-border pb-3">
            <h2 className="text-base font-bold text-sx-ink font-display">Change Password</h2>
            <p className="text-xs text-sx-muted mt-0.5">
              Choose a unique password of at least 8 characters.
            </p>
          </div>

          {passwordError && (
            <div className="p-3 rounded-lg bg-sx-red-tint border border-sx-red-border text-sx-red-text text-xs flex items-center gap-2 max-w-xl">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{passwordError}</span>
            </div>
          )}

          {passwordSuccess && (
            <div className="p-3 rounded-lg bg-sx-green-tint border border-sx-green-border text-sx-green-text text-xs flex items-center gap-2 max-w-xl">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{passwordSuccess}</span>
            </div>
          )}

          <form onSubmit={handleUpdatePassword} className="space-y-4 max-w-xl">
            <div>
              <Input
                label="New Password"
                type="password"
                autoComplete="new-password"
                placeholder="8+ chars, A-Z, a-z, 0-9, symbol"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                leftIcon={<Lock className="w-4 h-4" />}
                required
              />
              <p className="text-[11px] text-sx-muted mt-1">
                Requires 8+ characters with uppercase, lowercase, a number, and a symbol (e.g. @, !, #).
              </p>
            </div>

            <Input
              label="Confirm New Password"
              type="password"
              autoComplete="new-password"
              placeholder="Repeat new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              leftIcon={<Lock className="w-4 h-4" />}
              required
            />

            <Button type="submit" variant="primary" size="md" className="font-bold" isLoading={updatingPassword}>
              <KeyRound className="w-4 h-4" />
              <span>Update Password</span>
            </Button>
          </form>
        </div>
      )}

      {/* Tab 4: Referrals & Invites */}
      {activeTab === "invites" && (
        <div className="p-6 rounded-2xl bg-sx-canvas border border-sx-border space-y-5">
          <div className="border-b border-sx-border pb-3">
            <h2 className="text-base font-bold text-sx-ink font-display">Invite Traders</h2>
            <p className="text-xs text-sx-muted mt-0.5">
              Share your personal invite link with fellow Kenyan eFootball players.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-sx-stone border border-sx-border space-y-3 max-w-xl">
            <label className="text-xs font-semibold text-sx-ink block">
              Your Personal Referral Link
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={savedInviteUsername ? `${appOrigin}/invite?ref=${encodeURIComponent(savedInviteUsername)}` : "Complete your profile to enable invites"}
                className="flex-1 bg-sx-canvas border border-sx-border rounded-lg px-3 py-2 text-xs text-sx-ink font-mono select-all focus:outline-none"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={async () => {
                  if (!savedInviteUsername) return;
                  const link = `${appOrigin}/invite?ref=${encodeURIComponent(savedInviteUsername)}`;
                  try {
                    await navigator.clipboard.writeText(link);
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2000);
                  } catch {
                    // Clipboard permission denied
                  }
                }}
                className="shrink-0"
                disabled={!savedInviteUsername}
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-sx-green-text" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? "Copied" : "Copy"}</span>
              </Button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (!savedInviteUsername) return;
                const text = `Join me on eFootballMarket.co.ke to browse seller-listed Konami eFootball squads. Account contents are not pre-audited; buyer protection applies only to eligible orders from published listings paid through marketplace checkout: ${appOrigin}/invite?ref=${encodeURIComponent(savedInviteUsername)}`;
                window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
              }}
              disabled={!savedInviteUsername}
              className="w-full py-2.5 px-4 rounded-lg bg-[#25D366] hover:bg-[#20bd5a] text-slate-950 font-extrabold flex items-center justify-center gap-2 text-xs transition-colors disabled:opacity-50"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Share Invite on WhatsApp</span>
            </button>
          </div>

          <Link href="/invite" className="inline-block">
            <Button variant="secondary" size="sm" className="text-xs">
              <span>Open Email Invitation Hub</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </Link>
        </div>
      )}
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sx-muted text-sm">Loading profile...</div>}>
      <ProfileContent />
    </Suspense>
  );
}

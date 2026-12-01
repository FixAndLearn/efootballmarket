"use client";

import { createClient, setRememberDevicePreference } from "@/lib/supabase/client";
import { endLocalSessionFallback } from "@/lib/auth/endLocalSession";
import { Profile } from "@/types/database";
import { User } from "@supabase/supabase-js";
import { useEffect, useState, useCallback, useRef } from "react";

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [signOutError, setSignOutError] = useState("");
  const currentUserId = useRef<string | null>(null);
  const authEventVersion = useRef(0);
  const signOutPending = useRef(false);

  const fetchProfile = useCallback(async (userId: string) => {
    try {
      const supabase = createClient();
      // Sensitive columns (email, phone, balances) are no longer readable off
      // public.profiles by an ordinary session: `authenticated` holds
      // column-level SELECT on the safe columns only. The caller's OWN row is
      // served by get_my_profile() -- SECURITY DEFINER, WHERE id = auth.uid().
      const { data, error } = await supabase.rpc("get_my_profile");

      const row = Array.isArray(data) ? data[0] : data;
      // A slow profile response for a previous account must never overwrite
      // the profile belonging to the currently authenticated account.
      if (currentUserId.current === userId) {
        setProfile(!error && row ? (row as Profile) : null);
      }
    } catch (err) {
      console.warn("Could not load user profile:", err);
    }
  }, []);

  useEffect(() => {
    const supabase = createClient();

    // Subscribe before the fallback check. Auth events are the source of truth;
    // otherwise a late getUser() response can overwrite a newer sign-in event
    // with a stale null result during client navigation.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      // A browser SIGNED_OUT event alone does not guarantee a domain-scoped
      // server cookie was removed; wait for the same-origin cookie purge.
      if (signOutPending.current) return;
      authEventVersion.current += 1;
      const authUser = session?.user ?? null;
      const previousUserId = currentUserId.current;
      currentUserId.current = authUser?.id ?? null;
      setUser(authUser);

      if (!authUser) {
        setProfile(null);
      } else {
        if (previousUserId !== authUser.id) setProfile(null);
        // Do not await Supabase calls inside onAuthStateChange: defer the
        // profile RPC until the auth callback has returned to avoid blocking
        // other auth events on the same client.
        window.setTimeout(() => void fetchProfile(authUser.id), 0);
      }
      setLoading(false);
    });

    const versionAtCheckStart = authEventVersion.current;
    const checkUser = async () => {
      try {
        const {
          data: { user: currentUser },
        } = await supabase.auth.getUser();

        if (authEventVersion.current === versionAtCheckStart) {
          currentUserId.current = currentUser?.id ?? null;
          setUser(currentUser);
          if (currentUser) {
            await fetchProfile(currentUser.id);
          } else {
            setProfile(null);
          }
        }
      } catch (err) {
        console.warn("Auth status verification error:", err);
      } finally {
        setLoading(false);
      }
    };

    void checkUser();

    return () => {
      subscription.unsubscribe();
    };
  }, [fetchProfile]);

  const signOut = async () => {
    if (signOutPending.current) return;
    signOutPending.current = true;
    authEventVersion.current += 1;
    setSignOutError("");
    try {
      await createClient().auth.signOut();
    } catch {
      // Still clear the session from this device when the auth service fails.
    }
    // The browser client may remove a host-only cookie but leave an older
    // parent-domain SSR cookie with the same name. Always expire both scopes,
    // even if Supabase reported successful remote revocation.
    const ended = await endLocalSessionFallback();
    if (!ended) {
      signOutPending.current = false;
      // Do NOT hide the logged-in UI while the browser still has auth cookies.
      setSignOutError("Could not end this session. Check your connection and try Log Out again.");
      return;
    }

    try {
      setRememberDevicePreference(false);
    } catch {
      // The server endpoint already expired this preference cookie.
    }
    currentUserId.current = null;
    setUser(null);
    setProfile(null);
    // A fallback cookie purge cannot clear the Supabase browser client's
    // in-memory session. A hard navigation prevents it being reused.
    window.location.assign("/login?message=signed-out");
  };

  const displayName =
    profile?.first_name
      ? `${profile.first_name}${profile.last_name ? ` ${profile.last_name}` : ""}`.trim()
      : profile?.username
      ? `@${profile.username}`
      : user?.user_metadata?.first_name
      ? `${user.user_metadata.first_name}`.trim()
      : user?.email
      ? user.email.split("@")[0]
      : "My Account";

  return {
    user,
    profile,
    loading,
    signOut,
    signOutError,
    isAuthenticated: Boolean(user),
    displayName,
  };
}

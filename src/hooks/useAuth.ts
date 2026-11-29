"use client";

import { createClient, setRememberDevicePreference } from "@/lib/supabase/client";
import { Profile } from "@/types/database";
import { User } from "@supabase/supabase-js";
import { useEffect, useState, useCallback, useRef } from "react";

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const currentUserId = useRef<string | null>(null);
  const authEventVersion = useRef(0);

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
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      setRememberDevicePreference(false);
      currentUserId.current = null;
      setUser(null);
      setProfile(null);
    } catch (err) {
      console.error("Sign out error:", err);
    }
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
    isAuthenticated: Boolean(user),
    displayName,
  };
}

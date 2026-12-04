import { createBrowserClient } from "@supabase/ssr";

const REMEMBER_DEVICE_MAX_AGE = 60 * 60 * 24 * 365;

type BrowserClientOptions = { rememberDevice?: boolean };

export function createClient(options?: BrowserClientOptions) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  // Keep the normal app-wide client as a singleton. Auth flows can request a
  // one-off client with persistent cookie expiry for the current sign-in.
  if (!options) return createBrowserClient(url, anonKey);

  return createBrowserClient(url, anonKey, {
    isSingleton: false,
    ...(options.rememberDevice
      ? { cookieOptions: { maxAge: REMEMBER_DEVICE_MAX_AGE } }
      : {}),
  });
}

export function setRememberDevicePreference(remember: boolean) {
  if (typeof document === "undefined") return;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = remember
    ? `efm_remember_device=1; Max-Age=${REMEMBER_DEVICE_MAX_AGE}; Path=/; SameSite=Lax${secure}`
    : `efm_remember_device=; Max-Age=0; Path=/; SameSite=Lax${secure}`;
}

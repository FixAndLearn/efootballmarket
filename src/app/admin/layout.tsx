import React, { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSuperAdminEmail } from "@/lib/security/adminAuth";
import { AdminSidebar } from "@/components/admin/AdminSidebar";

interface AdminLayoutProps {
  children: React.ReactNode;
}

export const metadata = {
  title: "Admin Console | eFootballMarket Kenya",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminLayout({ children }: AdminLayoutProps) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?redirect=/admin");
  }

  // Even a recognized super-admin email must have an active profile. Use the
  // same suspension and user_roles fallback as the administrative APIs, so
  // the layout cannot appear accessible while every queue request is denied.
  const { data: rpcRow, error: profileError } = await supabase.rpc("get_my_profile");
  const profile = (Array.isArray(rpcRow) ? rpcRow[0] : rpcRow) as
    | { role?: string | null; is_suspended?: boolean | null }
    | null;
  let hasAdminAccess = Boolean(!profileError && profile && !profile.is_suspended &&
    (isSuperAdminEmail(user.email) || profile.role === "admin" || profile.role === "super_admin"));
  if (!hasAdminAccess && !profileError && profile && !profile.is_suspended) {
    const { data: roles, error: roleError } = await supabase.from("user_roles")
      .select("role_id").eq("user_id", user.id).in("role_id", ["admin", "super_admin"]);
    hasAdminAccess = !roleError && Boolean(roles?.length);
  }

  if (!hasAdminAccess) {
    redirect("/?error=unauthorized_admin_access");
  }

  // AAL2 (MFA) gate. Admin APIs already hard-fail with ADMIN_MFA_REQUIRED
  // without a verified TOTP challenge; rendering the console chrome without
  // one only invites confusion. The enrollment page lives at /mfa, outside
  // this layout, so the blocker never loops.
  const { data: assurance } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assurance?.currentLevel !== "aal2") {
    return (
      <main className="min-h-screen bg-sx-canvas text-sx-ink flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-sx-border bg-sx-card p-8 space-y-4 text-center">
          <h1 className="text-lg font-extrabold font-display">Admin console is locked</h1>
          <p className="text-sm text-sx-ink-soft">
            Your session has not completed multi-factor authentication. Enroll or
            challenge your TOTP authenticator to unlock the admin console.
          </p>
          <Link
            href="/mfa"
            className="inline-flex items-center justify-center rounded-xl bg-sx-contrast px-5 py-2.5 text-sm font-bold text-sx-contrast-fg hover:opacity-90 transition"
          >
            Go to MFA Enrollment
          </Link>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-sx-canvas text-sx-ink flex flex-col lg:flex-row">
      <Suspense
        fallback={
          <aside className="w-full lg:w-64 bg-sx-subtle border-b lg:border-b-0 lg:border-r border-sx-border p-4 text-xs text-sx-muted shrink-0">
            Loading operations menu...
          </aside>
        }
      >
        <AdminSidebar userEmail={user.email!} />
      </Suspense>
      <main className="flex-1 min-w-0 bg-sx-canvas p-4 sm:p-6 lg:p-8 overflow-y-auto">
        <div className="max-w-[1440px] mx-auto space-y-6">{children}</div>
      </main>
    </div>
  );
}

import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { isSuperAdminEmail, isUserAdmin } from "@/lib/security/adminAuth";
import { getClientIp } from "@/lib/security/guards";

export interface AdminContext {
  user: User;
  admin: SupabaseClient;
  primaryClient: SupabaseClient;
  isSuperAdmin: boolean;
}

export async function getCallerProfileSafe(
  userClient: SupabaseClient,
  userId: string
): Promise<{
  id?: string;
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  phone_number?: string | null;
  email?: string | null;
  role?: string | null;
  is_suspended?: boolean | null;
} | null> {
  if (hasServiceRoleKey()) {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("profiles")
      .select("id, username, first_name, last_name, phone_number, email, role, is_suspended")
      .eq("id", userId)
      .maybeSingle();
    if (!error) return data;
  }

  const { data: rpcData, error: rpcError } = await userClient.rpc("get_my_profile");
  if (rpcError) return null;
  return Array.isArray(rpcData) ? rpcData[0] || null : rpcData || null;
}

export async function requireAdminContext(options?: {
  requireServiceRole?: boolean;
}): Promise<AdminContext | { error: NextResponse }> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const serviceRoleReady = hasServiceRoleKey();
  if (options?.requireServiceRole && !serviceRoleReady) {
    return {
      error: NextResponse.json(
        { error: "Server administrative service role key is not configured." },
        { status: 503 }
      ),
    };
  }

  const admin = createAdminClient();
  const primaryClient = serviceRoleReady ? admin : supabase;

  let profile: { role?: string | null; is_suspended?: boolean | null } | null = null;
  let profileError: any = null;
  if (serviceRoleReady) {
    const res = await primaryClient
      .from("profiles")
      .select("role, is_suspended")
      .eq("id", user.id)
      .maybeSingle();
    profile = res.data;
    profileError = res.error;
  } else {
    const res = await supabase.rpc("get_my_profile");
    profile = Array.isArray(res.data) ? res.data[0] || null : res.data;
    profileError = res.error;
  }

  if (profileError || !profile || profile.is_suspended) {
    return {
      error: NextResponse.json({ error: "Forbidden: Admin access required." }, { status: 403 }),
    };
  }

  let authorized = isUserAdmin(user.email, profile.role, profile.is_suspended);
  if (!authorized) {
    const { data: roleRows, error: roleError } = await primaryClient
      .from("user_roles")
      .select("role_id")
      .eq("user_id", user.id)
      .in("role_id", ["admin", "super_admin"]);

    authorized = Boolean(!roleError && roleRows && roleRows.length > 0);
  }

  if (!authorized) {
    return {
      error: NextResponse.json({ error: "Forbidden: Admin access required." }, { status: 403 }),
    };
  }

  // Admin AAL2 (MFA) gate — admin actions move money and sensitive data, so a
  // password alone is never enough. The MFA page (/mfa)
  // performs client-side TOTP enrollment/challenge and is deliberately NOT
  // behind this gate; every admin API call is.
  const { data: assurance, error: assuranceError } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assuranceError || !assurance || assurance.currentLevel !== "aal2") {
    return {
      error: NextResponse.json(
        {
          error:
            "Admin access requires multi-factor authentication. Enroll or challenge your TOTP authenticator at /mfa, then reload.",
          code: "ADMIN_MFA_REQUIRED",
        },
        { status: 403 }
      ),
    };
  }

  return {
    user,
    admin,
    primaryClient,
    isSuperAdmin: isSuperAdminEmail(user.email),
  };
}

export async function listAllAuthEmails(
  adminClient: SupabaseClient
): Promise<Map<string, string>> {
  const emailMap = new Map<string, string>();
  if (!hasServiceRoleKey()) return emailMap;

  try {
    let page = 1;
    const perPage = 1000;
    while (page <= 20) {
      const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
      if (error || !data?.users?.length) break;
      for (const u of data.users) {
        if (u.id && u.email) {
          emailMap.set(u.id, u.email);
        }
      }
      if (data.users.length < perPage) break;
      page += 1;
    }
  } catch {
    // non-blocking email enrichment fallback
  }

  return emailMap;
}

export async function writeAdminAuditLog(
  client: SupabaseClient,
  params: {
    actorId: string;
    actorEmail?: string | null;
    action: string;
    resourceType: string;
    resourceId: string;
    changes?: Record<string, unknown>;
    req?: NextRequest;
  }
): Promise<void> {
  try {
    const { error } = await client.from("audit_logs").insert({
      actor_id: params.actorId,
      admin_id: params.actorId,
      admin_email: params.actorEmail || null,
      action: params.action,
      resource_type: params.resourceType,
      resource_id: params.resourceId,
      ip_address: params.req ? getClientIp(params.req) : null,
      changes: {
        ...(params.changes || {}),
        actor_email: params.actorEmail || null,
      },
    });
    if (error) console.warn("[adminAudit] Audit log insert failed:", error.code);
  } catch (err) {
    console.warn("[adminAudit] Audit log write skipped:", err instanceof Error ? err.message : "error");
  }
}

export function isMpesaB2CConfigured(): boolean {
  return Boolean(
    process.env.MPESA_CONSUMER_KEY?.trim() &&
      process.env.MPESA_CONSUMER_SECRET?.trim() &&
      process.env.MPESA_B2C_SECURITY_CREDENTIAL?.trim() &&
      process.env.MPESA_WEBHOOK_SECRET?.trim() &&
      process.env.NEXT_PUBLIC_APP_URL?.trim()
  );
}

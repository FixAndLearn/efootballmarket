import { isSuperAdminEmail, isUserAdmin } from "@/lib/security/adminAuth";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminSupabase = createAdminClient();
    const primaryClient = hasServiceRoleKey() ? adminSupabase : supabase;

    // Check caller privileges
    const { data: callerProfile, error: callerProfileError } = await primaryClient
      .from("profiles")
      .select("role, is_suspended")
      .eq("id", user.id)
      .single();

    if (callerProfileError || !callerProfile || !isUserAdmin(user.email, callerProfile.role, callerProfile.is_suspended)) {
      return NextResponse.json({ error: "Forbidden: Admin access required." }, { status: 403 });
    }

    // Fetch all profiles
    const { data: profiles, error } = await primaryClient
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) throw error;

    // Fetch auth emails if admin client is available
    let usersWithEmail = profiles || [];
    try {
      const { data: authData } = await adminSupabase.auth.admin.listUsers();
      if (authData?.users) {
        const emailMap = new Map(authData.users.map((u) => [u.id, u.email]));
        usersWithEmail = usersWithEmail.map((p) => {
          const email = emailMap.get(p.id) || "";
          const isSuper = isSuperAdminEmail(email);
          return {
            ...p,
            email,
            is_super_admin: isSuper,
            role: isSuper ? "super_admin" : p.role || "user",
          };
        });
      }
    } catch {
      // Non-blocking fallback
    }

    return NextResponse.json({
      users: usersWithEmail,
      isSuperAdmin: isSuperAdminEmail(user.email),
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

const actionSchema = z.object({
  targetUserId: z.string().uuid(),
  action: z.enum([
    "grant_admin",
    "dismiss_admin",
    "ban_user",
    "unban_user",
    // ID verification was previously unreachable: is_verified_seller is read
    // all over the UI but no route could ever set it, so the "ID-Verified"
    // tier could not be earned by anyone.
    "verify_seller",
    "unverify_seller",
  ]),
  reason: z.string().optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminSupabase = createAdminClient();
    const primaryClient = hasServiceRoleKey() ? adminSupabase : supabase;

    const { data: callerProfile, error: callerProfileError } = await primaryClient
      .from("profiles")
      .select("role, is_suspended")
      .eq("id", user.id)
      .single();

    const isCallerSuperAdmin = isSuperAdminEmail(user.email);
    const isCallerAdmin = Boolean(
      !callerProfileError &&
        callerProfile &&
        isUserAdmin(user.email, callerProfile.role, callerProfile.is_suspended)
    );

    if (!isCallerAdmin) {
      return NextResponse.json({ error: "Forbidden: Admin privileges required." }, { status: 403 });
    }

    const json = await req.json();
    const parsed = actionSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid action payload", details: parsed.error.format() }, { status: 400 });
    }

    const { targetUserId, action, reason } = parsed.data;

    // The protected-account check must fail closed. If the auth lookup fails,
    // do not continue with a role or suspension mutation that could target the
    // primary Super Admin while their email is temporarily unavailable.
    let targetEmail = "";
    try {
      const { data: targetAuth, error: targetAuthError } =
        await adminSupabase.auth.admin.getUserById(targetUserId);
      if (targetAuthError) throw targetAuthError;
      targetEmail = targetAuth?.user?.email || "";
    } catch (lookupError: any) {
      console.error("Could not verify target account before admin action:", lookupError?.message);
      return NextResponse.json(
        { error: "Could not verify the target account. No changes were made; try again later." },
        { status: 503 }
      );
    }

    // IMMUTABLE PROTECTION: Primary Super Admin cannot be dismissed or banned!
    if (isSuperAdminEmail(targetEmail)) {
      return NextResponse.json(
        { error: "Action rejected: Primary Super Admin privileges cannot be altered." },
        { status: 400 }
      );
    }

    // Do not report success when a privileged database mutation was rejected or
    // the target profile does not exist. Notifications below remain best-effort.
    const updateTargetProfile = async (updates: any) => {
      const { data, error } = await primaryClient
        .from("profiles")
        .update(updates)
        .eq("id", targetUserId)
        .select("id")
        .maybeSingle();
      if (error) {
        console.error("Admin profile update failed:", error.message);
        return { error: "The user update could not be saved.", status: 500 };
      }
      if (!data) return { error: "Target user profile not found.", status: 404 };
      return null;
    };

    // Only Super Admin can grant or dismiss admin privileges!
    if ((action === "grant_admin" || action === "dismiss_admin") && !isCallerSuperAdmin) {
      return NextResponse.json(
        { error: "Forbidden: Only the Primary Super Admin can manage admin privileges." },
        { status: 403 }
      );
    }

    if (action === "grant_admin") {
      const updateFailure = await updateTargetProfile({ role: "admin" });
      if (updateFailure) {
        return NextResponse.json({ error: updateFailure.error }, { status: updateFailure.status });
      }

      // Sync user_roles so RLS is_admin_user() stays aligned with profiles.role.
      const { error: roleErr } = await primaryClient
        .from("user_roles")
        .upsert(
          { user_id: targetUserId, role_id: "admin" },
          { onConflict: "user_id,role_id", ignoreDuplicates: true }
        );
      if (roleErr) throw roleErr;

      try {
        await primaryClient.from("audit_logs").insert({
          actor_id: user.id,
          action: "ADMIN_ROLE_GRANTED",
          resource_type: "profiles",
          resource_id: targetUserId,
          changes: { role: "admin", actor_email: user.email || null },
        });
      } catch (logErr: any) {
        console.error("grant_admin audit write failed:", logErr?.message);
      }

      // Notify user
      await primaryClient.from("notifications").insert({
        recipient_id: targetUserId,
        type: "admin_role_granted",
        title: "Administrator Privileges Granted",
        message: "You have been granted platform administrator privileges by Brian Okibo, Super Admin.",
        action_url: "/admin",
        is_read: false,
      });

      return NextResponse.json({ success: true, message: "User successfully promoted to Administrator." });
    }

    if (action === "dismiss_admin") {
      const updateFailure = await updateTargetProfile({ role: "user" });
      if (updateFailure) {
        return NextResponse.json({ error: updateFailure.error }, { status: updateFailure.status });
      }

      const { error: delRoleErr } = await primaryClient
        .from("user_roles")
        .delete()
        .eq("user_id", targetUserId)
        .in("role_id", ["admin", "super_admin"]);
      if (delRoleErr) throw delRoleErr;

      const { error: buyerRoleErr } = await primaryClient
        .from("user_roles")
        .upsert(
          { user_id: targetUserId, role_id: "buyer" },
          { onConflict: "user_id,role_id", ignoreDuplicates: true }
        );
      if (buyerRoleErr) throw buyerRoleErr;

      try {
        await primaryClient.from("audit_logs").insert({
          actor_id: user.id,
          action: "ADMIN_ROLE_REVOKED",
          resource_type: "profiles",
          resource_id: targetUserId,
          changes: { role: "user", actor_email: user.email || null },
        });
      } catch (logErr: any) {
        console.error("dismiss_admin audit write failed:", logErr?.message);
      }

      await primaryClient.from("notifications").insert({
        recipient_id: targetUserId,
        type: "admin_role_revoked",
        title: "Administrator Privileges Revoked",
        message: "Your platform administrator privileges have been dismissed by the Super Admin.",
        action_url: "/dashboard/buyer",
        is_read: false,
      });

      return NextResponse.json({ success: true, message: "Administrator dismissed back to regular user." });
    }

    if (action === "ban_user") {
      if (!hasServiceRoleKey()) {
        return NextResponse.json(
          { error: "Secure suspension is temporarily unavailable. No changes were made." },
          { status: 503 }
        );
      }
      const { error: suspensionError } = await adminSupabase.rpc("admin_suspend_user_atomic", {
        p_target_user_id: targetUserId,
        p_report_id: null,
        p_actor_id: user.id,
      });
      if (suspensionError) {
        console.error("Atomic admin suspension failed:", suspensionError.message);
        return NextResponse.json(
          { error: "The user could not be suspended safely; no partial suspension was committed." },
          { status: 500 }
        );
      }

      try {
        await primaryClient.from("audit_logs").insert({
          actor_id: user.id,
          action: "USER_SUSPENDED",
          resource_type: "profiles",
          resource_id: targetUserId,
          changes: { is_suspended: true, reason: reason || null, actor_email: user.email || null },
        });
      } catch (logErr: any) {
        console.error("ban_user audit write failed:", logErr?.message);
      }

      await primaryClient.from("notifications").insert({
        recipient_id: targetUserId,
        type: "account_suspended",
        title: "Account Suspended for Rule Violation",
        message: reason || "Your account has been suspended by administration for violating marketplace rules.",
        action_url: "/dispute-policy",
        is_read: false,
      });

      return NextResponse.json({ success: true, message: "User banned and their active listings taken down." });
    }

    if (action === "unban_user") {
      const updateFailure = await updateTargetProfile({ is_suspended: false });
      if (updateFailure) {
        return NextResponse.json({ error: updateFailure.error }, { status: updateFailure.status });
      }

      try {
        await primaryClient.from("audit_logs").insert({
          actor_id: user.id,
          action: "USER_REINSTATED",
          resource_type: "profiles",
          resource_id: targetUserId,
          changes: { is_suspended: false, actor_email: user.email || null },
        });
      } catch (logErr: any) {
        console.error("unban_user audit write failed:", logErr?.message);
      }

      await primaryClient.from("notifications").insert({
        recipient_id: targetUserId,
        type: "account_reinstated",
        title: "Account Reinstated",
        message: "Your account suspension has been lifted by administration.",
        action_url: "/dashboard/buyer",
        is_read: false,
      });

      return NextResponse.json({ success: true, message: "User account reinstated." });
    }

    if (action === "verify_seller" || action === "unverify_seller") {
      const verified = action === "verify_seller";

      const updateFailure = await updateTargetProfile({ is_verified_seller: verified });
      if (updateFailure) {
        return NextResponse.json({ error: updateFailure.error }, { status: updateFailure.status });
      }

      // Record the decision in the platform audit log. `seller_verifications`
      // is NOT usable here: it requires id_document_front_url and
      // selfie_with_id_url, and no seller-facing document upload flow exists
      // yet, so an INSERT would violate NOT NULL. audit_logs is the audit
      // mechanism this codebase already relies on.
      try {
        await primaryClient.from("audit_logs").insert({
          actor_id: user.id,
          action: verified ? "SELLER_ID_VERIFIED" : "SELLER_ID_VERIFICATION_REVOKED",
          resource_type: "profiles",
          resource_id: targetUserId,
          changes: {
            is_verified_seller: verified,
            reason: reason || null,
            actor_email: user.email || null,
          },
        });
      } catch (logErr: any) {
        // Never block the decision on the audit row, but surface it.
        console.error("seller verification audit write failed:", logErr?.message);
      }

      await primaryClient.from("notifications").insert({
        recipient_id: targetUserId,
        type: verified ? "seller_verified" : "seller_verification_revoked",
        title: verified ? "Seller Identity Verified" : "Seller Verification Removed",
        message: verified
          ? "Your identity check is complete. The ID-Verified badge now appears on your listings and storefront."
          : "Your seller identity verification has been removed by administration.",
        action_url: "/dashboard/seller",
        is_read: false,
      });

      return NextResponse.json({
        success: true,
        message: verified ? "Seller marked as ID-Verified." : "Seller verification removed.",
      });
    }

    return NextResponse.json({ error: "Unhandled action" }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

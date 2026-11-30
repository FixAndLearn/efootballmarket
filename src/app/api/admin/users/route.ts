import { isSuperAdminEmail } from "@/lib/security/adminAuth";
import { listAllAuthEmails, requireAdminContext, writeAdminAuditLog } from "@/lib/security/adminApi";
import { hasServiceRoleKey } from "@/lib/supabase/admin";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAdminContext();
    if ("error" in ctx) return ctx.error;
    const { user, admin: adminSupabase, primaryClient, isSuperAdmin } = ctx;

    const inspectUserId = req.nextUrl.searchParams.get("userId");
    if (inspectUserId) {
      const uuidCheck = z.string().uuid().safeParse(inspectUserId);
      if (!uuidCheck.success) {
        return NextResponse.json({ error: "Invalid userId" }, { status: 400 });
      }

      const [
        profileRes,
        listingsRes,
        ordersRes,
        withdrawalsRes,
        claimsRes,
        verifRes,
        auditRes,
      ] = await Promise.all([
        primaryClient.from("profiles").select("*").eq("id", inspectUserId).maybeSingle(),
        primaryClient
          .from("listings")
          .select("id, title, price, currency, platform, status, deleted_at, created_at")
          .eq("seller_id", inspectUserId)
          .order("created_at", { ascending: false })
          .limit(20),
        primaryClient
          .from("orders")
          .select("id, order_number, buyer_id, seller_id, total_amount, status, created_at")
          .or(`buyer_id.eq.${inspectUserId},seller_id.eq.${inspectUserId}`)
          .order("created_at", { ascending: false })
          .limit(20),
        primaryClient
          .from("seller_withdrawals")
          .select("id, amount, phone_number, status, b2c_transaction_id, failure_reason, created_at")
          .eq("seller_id", inspectUserId)
          .order("created_at", { ascending: false })
          .limit(20),
        primaryClient
          .from("account_recall_claims")
          .select("id, order_id, claimed_amount, status, created_at")
          .eq("claimant_id", inspectUserId)
          .order("created_at", { ascending: false })
          .limit(10),
        primaryClient
          .from("seller_verification_requests")
          .select("id, game_display_name, game_platform, status, admin_note, created_at")
          .eq("seller_id", inspectUserId)
          .order("created_at", { ascending: false })
          .limit(5),
        primaryClient
          .from("audit_logs")
          .select("id, action, resource_type, resource_id, admin_email, changes, created_at")
          .eq("resource_id", inspectUserId)
          .order("created_at", { ascending: false })
          .limit(20),
      ]);

      let email = profileRes.data?.email || "";
      if (!email && hasServiceRoleKey()) {
        try {
          const { data } = await adminSupabase.auth.admin.getUserById(inspectUserId);
          email = data.user?.email || "";
        } catch {
          // non-blocking
        }
      }

      return NextResponse.json({
        profile: profileRes.data ? { ...profileRes.data, email } : null,
        listings: listingsRes.data || [],
        orders: ordersRes.data || [],
        withdrawals: withdrawalsRes.data || [],
        recallClaims: claimsRes.data || [],
        verifications: verifRes.data || [],
        auditLogs: auditRes.data || [],
      });
    }

    const { data: profiles, error } = await primaryClient
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) throw error;

    const emailMap = await listAllAuthEmails(adminSupabase);

    const usersWithEmail = (profiles || []).map((p: any) => {
      const email = emailMap.get(p.id) || p.email || "";
      const isSuper = isSuperAdminEmail(email);
      return {
        ...p,
        email,
        is_super_admin: isSuper,
        role: isSuper ? "super_admin" : p.role || "user",
      };
    });

    return NextResponse.json(
      {
        users: usersWithEmail,
        isSuperAdmin,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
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
    "verify_seller",
    "unverify_seller",
  ]),
  reason: z.string().trim().max(500).optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await requireAdminContext();
    if ("error" in ctx) return ctx.error;
    const { user, admin: adminSupabase, primaryClient, isSuperAdmin: isCallerSuperAdmin } = ctx;

    const json = await req.json();
    const parsed = actionSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid action payload", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const { targetUserId, action, reason } = parsed.data;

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

    if (isSuperAdminEmail(targetEmail)) {
      return NextResponse.json(
        { error: "Action rejected: Primary Super Admin privileges cannot be altered." },
        { status: 400 }
      );
    }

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

      const { error: roleErr } = await primaryClient
        .from("user_roles")
        .upsert(
          { user_id: targetUserId, role_id: "admin" },
          { onConflict: "user_id,role_id", ignoreDuplicates: true }
        );
      if (roleErr) throw roleErr;

      await writeAdminAuditLog(primaryClient, {
        actorId: user.id,
        actorEmail: user.email,
        action: "ADMIN_ROLE_GRANTED",
        resourceType: "profiles",
        resourceId: targetUserId,
        changes: { role: "admin" },
        req,
      });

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

      await writeAdminAuditLog(primaryClient, {
        actorId: user.id,
        actorEmail: user.email,
        action: "ADMIN_ROLE_REVOKED",
        resourceType: "profiles",
        resourceId: targetUserId,
        changes: { role: "user" },
        req,
      });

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

      await writeAdminAuditLog(primaryClient, {
        actorId: user.id,
        actorEmail: user.email,
        action: "USER_SUSPENDED",
        resourceType: "profiles",
        resourceId: targetUserId,
        changes: { is_suspended: true, reason: reason || null },
        req,
      });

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

      await writeAdminAuditLog(primaryClient, {
        actorId: user.id,
        actorEmail: user.email,
        action: "USER_REINSTATED",
        resourceType: "profiles",
        resourceId: targetUserId,
        changes: { is_suspended: false },
        req,
      });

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

      await writeAdminAuditLog(primaryClient, {
        actorId: user.id,
        actorEmail: user.email,
        action: verified ? "SELLER_ID_VERIFIED" : "SELLER_ID_VERIFICATION_REVOKED",
        resourceType: "profiles",
        resourceId: targetUserId,
        changes: { is_verified_seller: verified, reason: reason || null },
        req,
      });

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

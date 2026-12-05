import { NextResponse } from "next/server";
import { requireAdminContext } from "@/lib/security/adminApi";
import { heldSellerReserve } from "@/lib/admin/heldSellerReserve";

export const dynamic = "force-dynamic";

export interface AdminActionItem {
  id: string;
  kind:
    | "listing_review"
    | "dispute"
    | "withdrawal"
    | "payment_claim"
    | "refund_due"
    | "recall_claim"
    | "report"
    | "scammer"
    | "verification"
    | "availability"
    | "support_case";
  title: string;
  subtitle: string;
  severity: "high" | "medium" | "low";
  href: string;
  createdAt: string;
}

export async function GET() {
  try {
    const ctx = await requireAdminContext({ requireServiceRole: true });
    if ("error" in ctx) return ctx.error;
    const { primaryClient } = ctx;

    const [
      pendingReviewsRes,
      publishedListingsRes,
      activeListingsRes,
      openDisputesRes,
      openSupportRes,
      financialTotalsRes,
      pendingPaymentsRes,
      refundEscrowRes,
      openRecallRes,
      pendingReportsRes,
      pendingScammersRes,
      openVerificationsRes,
      pendingAvailRes,
      readyWaRes,
      totalUsersRes,
      suspendedUsersRes,
      activeEscrowOrdersRes,
      tournamentsRes,
      articlesRes,
      pendingOffersRes,
      pendingReviewRowsRes,
      openDisputeRowsRes,
      openSupportRowsRes,
      pendingWithdrawalRowsRes,
      pendingPaymentRowsRes,
      openRecallRowsRes,
      pendingReportRowsRes,
      pendingScammerRowsRes,
      openVerificationRowsRes,
      recentAuditRes,
    ] = await Promise.all([
      primaryClient
        .from("listings")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending_review")
        .is("deleted_at", null),
      primaryClient
        .from("listings")
        .select("id", { count: "exact", head: true })
        .in("status", ["published", "active"])
        .is("deleted_at", null),
      primaryClient
        .from("listings")
        .select("id", { count: "exact", head: true })
        .is("deleted_at", null),
      primaryClient
        .from("disputes")
        .select("id", { count: "exact", head: true })
        .in("status", ["open", "under_review"]),
      primaryClient
        .from("support_cases")
        .select("id", { count: "exact", head: true })
        .in("status", ["open", "in_progress"]),
      primaryClient.rpc("admin_queue_financial_totals"),
      primaryClient
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("status", "payment_pending"),
      primaryClient
        .from("escrow_accounts")
        .select("order_id, net_amount, initial_release_amount, held_amount, updated_at")
        .eq("escrow_state", "refund_pending")
        .order("updated_at", { ascending: false })
        .limit(10),
      primaryClient
        .from("account_recall_claims")
        .select("id", { count: "exact", head: true })
        .in("status", ["open", "investigating"]),
      primaryClient
        .from("reports")
        .select("id", { count: "exact", head: true })
        .in("status", ["pending", "investigating"]),
      primaryClient
        .from("scammer_reports")
        .select("id", { count: "exact", head: true })
        .eq("verified_status", "pending"),
      primaryClient
        .from("seller_verification_requests")
        .select("id", { count: "exact", head: true })
        .in("status", ["pending", "under_review", "needs_info"]),
      primaryClient
        .from("availability_pings")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
      primaryClient
        .from("whatsapp_channel_post_queue")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
      primaryClient.from("profiles").select("id", { count: "exact", head: true }),
      primaryClient
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("is_suspended", true),
      primaryClient
        .from("orders")
        .select("id", { count: "exact", head: true })
        .in("status", ["escrow_locked", "seller_delivered", "buyer_reviewing", "recall_window", "disputed"]),
      primaryClient
        .from("tournaments")
        .select("id", { count: "exact", head: true }),
      primaryClient
        .from("news_articles")
        .select("id", { count: "exact", head: true }),
      primaryClient
        .from("listing_offers")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
      primaryClient
        .from("listings")
        .select("id, title, price, currency, created_at, seller:profiles(username)")
        .eq("status", "pending_review")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(5),
      primaryClient
        .from("disputes")
        .select("id, order_id, reason, status, created_at, order:orders(order_number, total_amount)")
        .in("status", ["open", "under_review"])
        .order("created_at", { ascending: false })
        .limit(5),
      primaryClient
        .from("support_cases")
        .select("id, case_number, topic, status, created_at")
        .in("status", ["open", "in_progress"])
        .order("created_at", { ascending: false })
        .limit(5),
      primaryClient
        .from("seller_withdrawals")
        .select("id, amount, phone_number, status, created_at, seller:profiles!seller_withdrawals_seller_id_fkey(username)")
        .in("status", ["pending", "processing"])
        .order("created_at", { ascending: false })
        .limit(5),
      primaryClient
        .from("orders")
        .select("id, order_number, total_amount, created_at, listing:listings!listing_id(title)")
        .eq("status", "payment_pending")
        .order("created_at", { ascending: false })
        .limit(5),
      primaryClient
        .from("account_recall_claims")
        .select("id, order_id, claimed_amount, status, created_at")
        .in("status", ["open", "investigating"])
        .order("created_at", { ascending: false })
        .limit(5),
      primaryClient
        .from("reports")
        .select("id, reason, status, created_at")
        .in("status", ["pending", "investigating"])
        .order("created_at", { ascending: false })
        .limit(5),
      primaryClient
        .from("scammer_reports")
        .select("id, phone_number, username_alias, created_at")
        .eq("verified_status", "pending")
        .order("created_at", { ascending: false })
        .limit(5),
      primaryClient
        .from("seller_verification_requests")
        .select("id, game_display_name, status, created_at, seller:profiles!seller_verification_requests_seller_id_fkey(username)")
        .in("status", ["pending", "under_review", "needs_info"])
        .order("created_at", { ascending: false })
        .limit(5),
      primaryClient
        .from("audit_logs")
        .select("id, action, resource_type, resource_id, admin_email, created_at")
        .order("created_at", { ascending: false })
        .limit(8),
    ]);

    // Counts are exact; limited row previews must NEVER be used as queue totals.
    // Reject partial responses rather than quietly converting an outage to a
    // cleared queue, including accounts, editorial and recent-audit requests.
    const countResults = [pendingReviewsRes, publishedListingsRes, activeListingsRes,
      openDisputesRes, openSupportRes, pendingPaymentsRes, openRecallRes,
      pendingReportsRes, pendingScammersRes, openVerificationsRes, pendingAvailRes,
      readyWaRes, totalUsersRes, suspendedUsersRes, activeEscrowOrdersRes,
      tournamentsRes, articlesRes, pendingOffersRes];
    const rowResults = [refundEscrowRes, pendingReviewRowsRes, openDisputeRowsRes,
      openSupportRowsRes, pendingWithdrawalRowsRes, pendingPaymentRowsRes,
      openRecallRowsRes, pendingReportRowsRes, pendingScammerRowsRes,
      openVerificationRowsRes, recentAuditRes];
    if (countResults.some((res) => res.error || !Number.isSafeInteger(res.count) || Number(res.count) < 0) ||
        rowResults.some((res) => res.error || !Array.isArray(res.data)) ||
        financialTotalsRes.error || !Array.isArray(financialTotalsRes.data) ||
        financialTotalsRes.data.length !== 1) {
      throw new Error("At least one administrative queue is unavailable.");
    }
    const financial = financialTotalsRes.data[0];
    const pendingWithdrawals = Number(financial.pending_withdrawals);
    const pendingWithdrawalsSum = Number(financial.pending_withdrawals_sum);
    const refundPending = Number(financial.refund_pending);
    const refundReserveSum = Number(financial.refund_reserve_sum);
    if ([financial.pending_withdrawals, financial.pending_withdrawals_sum, financial.refund_pending, financial.refund_reserve_sum]
          .some((value) => value === null || value === undefined) ||
        !Number.isSafeInteger(pendingWithdrawals) || !Number.isSafeInteger(refundPending) ||
        !Number.isFinite(pendingWithdrawalsSum) || !Number.isFinite(refundReserveSum) ||
        pendingWithdrawalsSum < 0 || refundReserveSum < 0 || pendingWithdrawals < 0 || refundPending < 0) {
      throw new Error("Incomplete financial queue totals.");
    }

    const refundRows = refundEscrowRes.data || [];
    const actionItems: AdminActionItem[] = [];

    for (const d of openDisputeRowsRes.data || []) {
      const ord: any = Array.isArray((d as any).order) ? (d as any).order[0] : (d as any).order;
      actionItems.push({
        id: `dispute-${d.id}`,
        kind: "dispute",
        title: `Escrow Dispute · Order ${ord?.order_number || String(d.order_id).slice(0, 8)}`,
        subtitle: `${d.reason || "Arbitration needed"} · KES ${Number(ord?.total_amount || 0).toLocaleString()}`,
        severity: "high",
        href: "/admin?tab=disputes",
        createdAt: d.created_at,
      });
    }

    for (const c of openSupportRowsRes.data || []) {
      actionItems.push({
        id: `support-${c.id}`,
        kind: "support_case",
        title: `Support Case · ${c.case_number}`,
        subtitle: `${String(c.topic).replaceAll("_", " ")} · ${c.status}`,
        severity: c.topic === "active_order" ? "high" : "medium",
        href: "/admin?tab=support",
        createdAt: c.created_at,
      });
    }

    for (const c of openRecallRowsRes.data || []) {
      actionItems.push({
        id: `recall-${c.id}`,
        kind: "recall_claim",
        title: `Account Recovery Claim · ${c.status}`,
        subtitle: `KES ${Number(c.claimed_amount || 0).toLocaleString()} held pending evidence review`,
        severity: "high",
        href: "/admin/recall-claims",
        createdAt: c.created_at,
      });
    }

    for (const r of refundRows) {
      const reserve = heldSellerReserve(r);
      actionItems.push({
        id: `refund-${r.order_id}`,
        kind: "refund_due",
        title: `Manual Buyer Refund Due`,
        subtitle: `Order ${String(r.order_id).slice(0, 8)} · ${reserve > 0
          ? `KES ${reserve.toLocaleString()} held seller reserve; verify buyer refund and receipt`
          : "No held seller reserve; reconcile ledger before marking any refund"}`,
        severity: "high",
        href: "/admin?tab=orders",
        createdAt: r.updated_at,
      });
    }

    for (const w of pendingWithdrawalRowsRes.data || []) {
      const seller: any = Array.isArray((w as any).seller) ? (w as any).seller[0] : (w as any).seller;
      actionItems.push({
        id: `wd-${w.id}`,
        kind: "withdrawal",
        title: `M-Pesa Payout · KES ${Number(w.amount || 0).toLocaleString()}`,
        subtitle: `@${seller?.username || "seller"} · ${w.phone_number} (${w.status})`,
        severity: "high",
        href: "/admin?tab=withdrawals",
        createdAt: w.created_at,
      });
    }

    for (const l of pendingReviewRowsRes.data || []) {
      const seller: any = Array.isArray((l as any).seller) ? (l as any).seller[0] : (l as any).seller;
      actionItems.push({
        id: `listing-${l.id}`,
        kind: "listing_review",
        title: `Approve/Reject Squad: ${l.title}`,
        subtitle: `@${seller?.username || "seller"} · ${l.currency || "KES"} ${Number(l.price || 0).toLocaleString()}`,
        severity: "medium",
        href: "/admin?tab=listings",
        createdAt: l.created_at,
      });
    }

    for (const o of pendingPaymentRowsRes.data || []) {
      const listing: any = Array.isArray((o as any).listing) ? (o as any).listing[0] : (o as any).listing;
      const ageHours = Math.round(
        (Date.now() - new Date(o.created_at).getTime()) / (60 * 60 * 1000)
      );
      const isStale = ageHours >= 24;
      actionItems.push({
        id: `pay-${o.id}`,
        kind: "payment_claim",
        title: `${isStale ? "Stale " : ""}Pending Payment · #${o.order_number}`,
        subtitle: `${listing?.title || "Squad order"} · KES ${Number(o.total_amount || 0).toLocaleString()} (${ageHours}h old)`,
        severity: isStale ? "high" : "medium",
        href: "/admin?tab=payments",
        createdAt: o.created_at,
      });
    }

    for (const rep of pendingReportRowsRes.data || []) {
      actionItems.push({
        id: `report-${rep.id}`,
        kind: "report",
        title: `Listing Report · ${String(rep.reason || "flagged").replace(/_/g, " ")}`,
        subtitle: `Requires moderation review`,
        severity: "medium",
        href: "/admin?tab=reports",
        createdAt: rep.created_at,
      });
    }

    for (const sc of pendingScammerRowsRes.data || []) {
      actionItems.push({
        id: `scam-${sc.id}`,
        kind: "scammer",
        title: `Verify Scammer Report · ${sc.phone_number || sc.username_alias || "Unknown"}`,
        subtitle: `Waiting before appearing in public lookup`,
        severity: "medium",
        href: "/admin?tab=scammers",
        createdAt: sc.created_at,
      });
    }

    for (const ver of openVerificationRowsRes.data || []) {
      const seller: any = Array.isArray((ver as any).seller) ? (ver as any).seller[0] : (ver as any).seller;
      actionItems.push({
        id: `ver-${ver.id}`,
        kind: "verification",
        title: `EFM Trust Check · @${seller?.username || "seller"}`,
        subtitle: `In-game: ${ver.game_display_name} (${ver.status})`,
        severity: "low",
        href: "/admin/verifications",
        createdAt: ver.created_at,
      });
    }

    const severityRank = { high: 0, medium: 1, low: 2 };
    actionItems.sort((a, b) => {
      const diff = severityRank[a.severity] - severityRank[b.severity];
      if (diff !== 0) return diff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    const counts = {
      pendingReviews: pendingReviewsRes.count || 0,
      publishedListings: publishedListingsRes.count || 0,
      activeListings: activeListingsRes.count || 0,
      openDisputes: openDisputesRes.count || 0,
      openSupportCases: openSupportRes.count || 0,
      pendingWithdrawals,
      pendingWithdrawalsSum,
      pendingPayments: pendingPaymentsRes.count || 0,
      refundPending,
      refundReserveSum,
      openRecallClaims: openRecallRes.count || 0,
      pendingReports: pendingReportsRes.count || 0,
      pendingScammers: pendingScammersRes.count || 0,
      pendingVerifications: openVerificationsRes.count || 0,
      pendingAvailabilityPings: pendingAvailRes.count || 0,
      readyWaPosts: readyWaRes.count || 0,
      totalUsers: totalUsersRes.count || 0,
      suspendedUsers: suspendedUsersRes.count || 0,
      activeEscrowOrders: activeEscrowOrdersRes.count || 0,
      tournamentsCount: tournamentsRes.count || 0,
      articlesCount: articlesRes.count || 0,
      pendingOffers: pendingOffersRes.count || 0,
    };

    const totalActionNeeded =
      counts.pendingReviews +
      counts.openDisputes +
      counts.openSupportCases +
      counts.pendingWithdrawals +
      counts.pendingPayments +
      counts.refundPending +
      counts.openRecallClaims +
      counts.pendingReports +
      counts.pendingScammers +
      counts.pendingVerifications +
      counts.pendingAvailabilityPings +
      counts.readyWaPosts;

    return NextResponse.json(
      {
        counts,
        totalActionNeeded,
        actionItems,
        recentAuditLogs: recentAuditRes.data || [],
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    console.error("GET /api/admin/summary failed:", err?.message);
    return NextResponse.json({ error: "Could not load admin summary." }, { status: 500 });
  }
}

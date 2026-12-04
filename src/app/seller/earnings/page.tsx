import { EarningsWithdrawSection } from "@/components/seller/EarningsWithdrawSection";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatCurrency } from "@/lib/utils";
import { formatDisplayPhone } from "@/lib/utils/phone";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AlertCircle, ArrowLeft, Building2, CheckCircle2, Clock, Smartphone } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

export const revalidate = 0;

export default async function SellerEarningsPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?redirect=/seller/earnings");
  }

  const adminSupabase = createAdminClient();
  const serviceRoleConfigured = hasServiceRoleKey();
  const primaryClient = serviceRoleConfigured ? adminSupabase : supabase;

  // Show existing balances and historical withdrawal records without reserving new funds.
  const profilePromise = serviceRoleConfigured
    ? primaryClient
        .from("profiles")
        .select("available_balance, escrow_balance, completed_sales_count, phone_number")
        .eq("id", user.id)
        .maybeSingle()
    : supabase.rpc("get_my_profile").then(({ data, error }) => ({
        data: Array.isArray(data) ? data[0] ?? null : data ?? null,
        error,
      }));

  const [{ data: profile }, { data: withdrawals }] = await Promise.all([
    profilePromise,
    primaryClient
      .from("seller_withdrawals")
      .select("*")
      .eq("seller_id", user.id)
      .order("created_at", { ascending: false }),
  ]);

  const availableBalance = Number(profile?.available_balance || 0);
  const escrowBalance = Number(profile?.escrow_balance || 0);
  const completedSales = profile?.completed_sales_count || 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 pb-24 md:pb-12 w-full space-y-8">
      <div>
        <Link
          href="/dashboard/seller"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-sx-muted hover:text-sx-ink transition-colors mb-2"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Seller Dashboard</span>
        </Link>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-sx-ink font-display">
              Seller Earnings &amp; M-Pesa Withdrawals
            </h1>
            <p className="text-xs sm:text-sm text-sx-muted mt-1">
              New withdrawal requests and payouts are paused while provider transfers are reconciled.
            </p>
          </div>
          <Link href="/dashboard/seller">
            <Button variant="primary" size="md">
              Manage Listings &amp; Orders
            </Button>
          </Link>
        </div>
      </div>

      {/* Prominent Active Withdrawal Banner & Action */}
      <EarningsWithdrawSection
        availableBalance={availableBalance}
        escrowBalance={escrowBalance}
      />

      {/* Financial Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
        <div className="p-6 rounded-2xl bg-pitch-surface border border-pitch-border shadow-xl">
          <span className="block text-xs uppercase font-bold text-sx-muted tracking-wider">
            Available Balance
          </span>
          <span className="text-3xl font-extrabold text-sx-green-text font-display mt-2 block font-mono">
            {formatCurrency(availableBalance)}
          </span>
          <p className="text-[11px] text-sx-muted mt-2">
            Recorded seller balance. New requests are paused and this page does not reserve funds or send M-Pesa transfers.
          </p>
        </div>

        <div className="p-6 rounded-2xl bg-pitch-surface border border-pitch-border shadow-xl">
          <span className="block text-xs uppercase font-bold text-sx-amber-text tracking-wider">
            Locked in Escrow
          </span>
          <span className="text-3xl font-extrabold text-sx-amber-text font-display mt-2 block font-mono">
            {formatCurrency(escrowBalance)}
          </span>
          <p className="text-[11px] text-sx-muted mt-2">
            Awaiting buyer inspection or order completion.
          </p>
        </div>

        <div className="p-6 rounded-2xl bg-pitch-surface border border-pitch-border shadow-xl">
          <span className="block text-xs uppercase font-bold text-sx-info-text tracking-wider">
            Completed Sales
          </span>
          <span className="text-3xl font-extrabold text-sx-ink font-display mt-2 block">
            {completedSales}
          </span>
          <p className="text-[11px] text-sx-muted mt-2">
            Count of completed marketplace orders on your seller profile.
          </p>
        </div>
      </div>

      <div role="status" className="p-5 rounded-2xl bg-pitch-surface border border-sx-amber-border shadow-xl space-y-2">
        <div className="flex items-center gap-2 text-sx-amber-text font-bold text-sm">
          <Clock className="w-4 h-4" />
          <span>Existing withdrawal requests need reconciliation</span>
        </div>
        <p className="text-xs text-sx-ink-soft leading-relaxed">
          Earlier pending requests may already have a balance reserved; processing requests may have reached M-Pesa even if no provider ID was saved. A timeout or rejection is not proof that funds were never sent. We will not retry a transfer, release a reserved balance or record a new payout without statement-backed review. Contact the Escrow Desk with the withdrawal ID and any M-Pesa receipt.
        </p>
      </div>

      {/* Withdrawal History Table */}
      <div className="bg-pitch-surface border border-pitch-border rounded-2xl p-6 shadow-xl space-y-4">
        <h2 className="text-base font-bold text-sx-ink font-display">
          M-Pesa Payout History
        </h2>

        {withdrawals && withdrawals.length > 0 ? (
          <div className="divide-y divide-sx-border">
            {withdrawals.map((w: any) => {
              const isPending = w.status === "pending" || w.status === "processing";
              const isProcessing = w.status === "processing";
              const isCompleted = w.status === "completed";
              const isRejected = w.status === "rejected";
              const isFailed = w.status === "failed";

              return (
                <div key={w.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-semibold text-sx-ink-soft">
                        To: {formatDisplayPhone(w.phone_number)}
                      </span>
                      {isPending && (
                        <Badge variant="warning" size="sm" className="font-bold">
                          {isProcessing ? "PROCESSING · RECONCILIATION" : "PENDING · RECONCILIATION"}
                        </Badge>
                      )}
                      {isCompleted && (
                        <Badge variant="success" size="sm" className="font-bold">
                          RECORDED PAID · CHECK M-PESA RECEIPT
                        </Badge>
                      )}
                      {(isRejected || isFailed) && (
                        <Badge variant="danger" size="sm" className="font-bold">
                          {isFailed ? "PAYOUT FAILED" : "REJECTED"}
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-sx-muted">
                      <span>{new Date(w.created_at).toLocaleString()}</span>
                      <span>/</span>
                      {isPending && (
                        <span className="text-sx-amber-text/90 font-medium">
                          {isProcessing ? "Provider transfer may be in flight; no retries" : "Reserved amount may be held; no new payout"}
                        </span>
                      )}
                      {isCompleted && (
                        <span className="text-sx-green-text/90 font-medium">
                          Recorded as paid; confirm against your M-Pesa SMS or statement
                        </span>
                      )}
                      {(isRejected || isFailed) && (
                        <span className="text-sx-red-text/90 font-medium break-words">
                          {w.failure_reason
                            ? `Reason: ${w.failure_reason}`
                            : isFailed
                              ? "Historical failure recorded; do not assume no transfer occurred. Contact support."
                              : "Historical rejection recorded; compare your balance and M-Pesa statement with support."}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-left sm:text-right">
                    <span className="text-base font-bold text-sx-green-text font-mono">
                      {formatCurrency(w.amount)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={Smartphone}
            title="No withdrawals yet"
            description="You have not requested any balance payouts yet. When buyers complete orders, your cleared earnings appear in your available balance."
          />
        )}
      </div>
    </div>
  );
}

"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { isSuperAdminEmail } from "@/lib/security/adminAuth";
import { formatCurrency } from "@/lib/utils";
import { formatDisplayPhone, formatWhatsAppPhone } from "@/lib/utils/phone";
import {
  BadgeCheck,
  Ban,
  CheckCircle2,
  Crown,
  Eye,
  MessageCircle,
  Search,
  Shield,
  ShieldCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";

interface AdminUsersTabProps {
  filteredUsers: any[];
  userSearch: string;
  onChangeSearch: (q: string) => void;
  isSuperAdmin: boolean;
  actionLoading: boolean;
  onUserAction: (
    userId: string,
    action:
      | "grant_admin"
      | "dismiss_admin"
      | "ban_user"
      | "unban_user"
      | "verify_seller"
      | "unverify_seller",
    reason?: string
  ) => void;
}

export function AdminUsersTab({
  filteredUsers,
  userSearch,
  onChangeSearch,
  isSuperAdmin,
  actionLoading,
  onUserAction,
}: AdminUsersTabProps) {
  const [banTarget, setBanTarget] = useState<any | null>(null);
  const [banReason, setBanReason] = useState("");
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectData, setInspectData] = useState<any | null>(null);

  const openInspector = async (userId: string) => {
    setInspectLoading(true);
    setInspectData({ loading: true });
    try {
      const res = await fetch(`/api/admin/users?userId=${encodeURIComponent(userId)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not inspect user");
      setInspectData(data);
    } catch (err: any) {
      setInspectData({ error: err?.message || "Failed to load user details." });
    } finally {
      setInspectLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sx-border pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-sx-amber-text text-xs font-bold uppercase tracking-wider mb-1">
            <Users className="w-3.5 h-3.5" />
            <span>RBAC, Verification &amp; Account Inspector</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-sx-ink font-display flex items-center gap-2.5">
            <span>User Directory</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-sx-amber-tint text-sx-amber-text border border-sx-amber-border font-mono font-bold">
              {filteredUsers.length} accounts
            </span>
          </h2>
          <p className="text-xs text-sx-muted mt-0.5">
            Inspect balances, verify seller identity badges, assign admin roles, and suspend bad actors with audit reasons.
          </p>
        </div>
        <div className="relative min-w-[260px]">
          <Search className="w-4 h-4 text-sx-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={userSearch}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder="Search username, email, phone..."
            className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-sx-card border border-sx-border text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
          />
        </div>
      </div>

      <div className="bg-sx-card border border-sx-border rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-sx-subtle border-b border-sx-border text-sx-muted text-[11px] uppercase tracking-wider">
              <tr>
                <th className="p-3.5">User Profile</th>
                <th className="p-3.5">Email &amp; Balances</th>
                <th className="p-3.5">Role &amp; Badges</th>
                <th className="p-3.5">Standing</th>
                <th className="p-3.5 text-right">Administrative Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sx-border">
              {filteredUsers.length > 0 ? (
                filteredUsers.map((u) => {
                  const isTargetSuperAdmin = isSuperAdminEmail(u.email);
                  const isTargetAdmin = u.role === "admin" || isTargetSuperAdmin;

                  return (
                    <tr key={u.id} className="hover:bg-sx-subtle/50 transition-colors">
                      <td className="p-3.5">
                        <span className="font-bold text-sx-ink block">@{u.username}</span>
                        {u.phone_number && (
                          <span className="text-[10px] font-mono text-sx-ink-soft block">
                            {formatDisplayPhone(u.phone_number)}
                          </span>
                        )}
                        <span className="text-[10px] text-sx-muted font-mono">
                          {u.id.slice(0, 8)} · Tier: {u.seller_tier || "new"}
                        </span>
                      </td>

                      <td className="p-3.5">
                        <span className="text-sx-ink-soft font-mono text-[11px] block">
                          {u.email || "No email on record"}
                        </span>
                        <span className="text-[10px] font-mono text-sx-green-text block">
                          Avail: {formatCurrency(u.available_balance || 0)} · Escrow:{" "}
                          {formatCurrency(u.escrow_balance || 0)}
                        </span>
                        <span className="text-[10px] text-sx-muted">
                          {u.completed_sales_count || 0} sales ·{" "}
                          {u.seller_rating ? `★ ${u.seller_rating}` : "No reviews"}
                        </span>
                      </td>

                      <td className="p-3.5 space-y-1">
                        {isTargetSuperAdmin ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text font-extrabold text-[10px] uppercase">
                            <Crown className="w-3 h-3" />
                            Super Admin
                          </span>
                        ) : isTargetAdmin ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text font-bold text-[10px] uppercase">
                            <Shield className="w-3 h-3" />
                            Administrator
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-sx-stone text-sx-muted text-[10px]">
                            Trader
                          </span>
                        )}
                        <div className="flex flex-wrap gap-1">
                          {u.is_verified_seller && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sx-info-tint border border-sx-info-border text-sx-info-text text-[9px] font-bold">
                              <ShieldCheck className="w-2.5 h-2.5" /> ID Verified
                            </span>
                          )}
                          {u.is_efm_trust_verified && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text text-[9px] font-bold">
                              <BadgeCheck className="w-2.5 h-2.5" /> EFM Checked
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-3.5">
                        {u.is_suspended ? (
                          <span className="px-2 py-0.5 rounded-full bg-sx-red-tint text-sx-red-text border border-sx-red-border text-[10px] font-bold">
                            Suspended
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-sx-green-tint text-sx-green-text border border-sx-green-border text-[10px] font-bold">
                            Good Standing
                          </span>
                        )}
                        {Number(u.confirmed_recall_count || 0) > 0 && (
                          <span className="block text-[10px] font-bold text-sx-red-text mt-1">
                            {u.confirmed_recall_count} upheld recall(s)
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void openInspector(u.id)}
                            className="text-[11px] py-1 px-2"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Inspect</span>
                          </Button>

                          {u.phone_number && (
                            <a
                              href={`https://wa.me/${formatWhatsAppPhone(
                                u.phone_number
                              )}?text=${encodeURIComponent(
                                `Hello @${u.username || "Trader"}, this is eFootballMarket Admin.`
                              )}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sx-green-tint border border-sx-green-border text-sx-green-text text-[11px] font-bold"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>WhatsApp</span>
                            </a>
                          )}

                          {isTargetSuperAdmin ? (
                            <span className="text-[10px] font-bold text-sx-muted italic">
                              Immutable Super Admin
                            </span>
                          ) : (
                            <>
                              {isSuperAdmin && (
                                <>
                                  {isTargetAdmin ? (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => onUserAction(u.id, "dismiss_admin")}
                                      disabled={actionLoading}
                                      className="text-[11px] py-1 px-2 text-sx-amber-text"
                                    >
                                      <UserMinus className="w-3.5 h-3.5 mr-1" />
                                      Dismiss Admin
                                    </Button>
                                  ) : (
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      size="sm"
                                      onClick={() => onUserAction(u.id, "grant_admin")}
                                      disabled={actionLoading}
                                      className="text-[11px] py-1 px-2 text-sx-green-text"
                                    >
                                      <UserPlus className="w-3.5 h-3.5 mr-1" />
                                      Make Admin
                                    </Button>
                                  )}
                                </>
                              )}

                              {/* Both Super Admin and Admins can verify/unverify seller IDs */}
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  onUserAction(
                                    u.id,
                                    u.is_verified_seller ? "unverify_seller" : "verify_seller"
                                  )
                                }
                                disabled={actionLoading}
                                className={`text-[11px] py-1 px-2 ${
                                  u.is_verified_seller ? "text-sx-amber-text" : "text-sx-green-text"
                                }`}
                              >
                                <ShieldCheck className="w-3.5 h-3.5 mr-1" />
                                {u.is_verified_seller ? "Unverify ID" : "Verify ID"}
                              </Button>

                              {u.is_suspended ? (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => onUserAction(u.id, "unban_user")}
                                  disabled={actionLoading}
                                  className="text-[11px] py-1 px-2 text-sx-green-text"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                                  Lift Ban
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  variant="danger"
                                  size="sm"
                                  onClick={() => {
                                    setBanTarget(u);
                                    setBanReason("");
                                  }}
                                  disabled={actionLoading}
                                  className="text-[11px] py-1 px-2 font-semibold"
                                >
                                  <Ban className="w-3.5 h-3.5 mr-1" />
                                  Ban User
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-sx-muted">
                    No users match your search query.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ban Reason Modal */}
      {banTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md bg-sx-card border border-sx-border rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-sx-ink flex items-center gap-2">
                <Ban className="w-4 h-4 text-sx-red-text" />
                <span>Suspend Account @{banTarget.username}</span>
              </h3>
              <button type="button" onClick={() => setBanTarget(null)} className="text-sx-muted hover:text-sx-ink">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-sx-ink-soft">
              Suspending runs <code className="font-mono">admin_suspend_user_atomic</code>, immediately blocks logins &amp; admin access, and archives their active listings.
            </p>
            <div>
              <label className="block text-xs font-semibold text-sx-ink-soft mb-1">
                Suspension Reason (Sent to user &amp; saved to audit logs)
              </label>
              <textarea
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                rows={3}
                placeholder="e.g. Attempted off-platform escrow bypass or confirmed scam report."
                className="w-full rounded-xl bg-sx-canvas border border-sx-border p-3 text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-red"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setBanTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                isLoading={actionLoading}
                onClick={() => {
                  onUserAction(
                    banTarget.id,
                    "ban_user",
                    banReason.trim() || "Suspended by administration for violating marketplace rules."
                  );
                  setBanTarget(null);
                  setBanReason("");
                }}
              >
                Confirm Account Suspension
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* User Inspector Modal / Drawer */}
      {inspectData && (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-2xl h-full bg-sx-canvas border-l border-sx-border p-6 overflow-y-auto space-y-5">
            <div className="flex items-center justify-between border-b border-sx-border pb-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-sx-green-text">
                  360° Account Inspector
                </span>
                <h3 className="text-lg font-extrabold text-sx-ink">
                  {inspectData.profile ? `@${inspectData.profile.username}` : "User Record"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectData(null)}
                className="p-2 rounded-lg bg-sx-subtle border border-sx-border text-sx-muted hover:text-sx-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {inspectLoading || inspectData.loading ? (
              <p className="text-xs text-sx-muted py-12 text-center">Loading user history...</p>
            ) : inspectData.error ? (
              <p className="text-xs text-sx-red-text">{inspectData.error}</p>
            ) : (
              <div className="space-y-5 text-xs">
                {/* Profile Summary */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-sx-border bg-sx-card p-3">
                    <span className="text-[10px] text-sx-muted block">Available</span>
                    <span className="text-sm font-black font-mono text-sx-green-text">
                      {formatCurrency(inspectData.profile?.available_balance || 0)}
                    </span>
                  </div>
                  <div className="rounded-xl border border-sx-border bg-sx-card p-3">
                    <span className="text-[10px] text-sx-muted block">Escrow Held</span>
                    <span className="text-sm font-black font-mono text-sx-amber-text">
                      {formatCurrency(inspectData.profile?.escrow_balance || 0)}
                    </span>
                  </div>
                  <div className="rounded-xl border border-sx-border bg-sx-card p-3">
                    <span className="text-[10px] text-sx-muted block">Seller Tier</span>
                    <span className="text-sm font-bold text-sx-ink uppercase">
                      {inspectData.profile?.seller_tier || "new"}
                    </span>
                  </div>
                  <div className="rounded-xl border border-sx-border bg-sx-card p-3">
                    <span className="text-[10px] text-sx-muted block">Recall Claims</span>
                    <span className="text-sm font-bold text-sx-ink">
                      {inspectData.profile?.confirmed_recall_count || 0} upheld /{" "}
                      {inspectData.profile?.recall_claims_count || 0} total
                    </span>
                  </div>
                </div>

                {/* Recent Listings */}
                <div className="rounded-xl border border-sx-border bg-sx-card p-4 space-y-2">
                  <h4 className="font-bold text-sx-ink">
                    Listings ({inspectData.listings?.length || 0})
                  </h4>
                  {(inspectData.listings || []).length === 0 ? (
                    <p className="text-sx-muted">No listings created.</p>
                  ) : (
                    <div className="divide-y divide-sx-border">
                      {inspectData.listings.map((l: any) => (
                        <div key={l.id} className="py-2 flex items-center justify-between gap-2">
                          <span className="font-semibold text-sx-ink truncate">{l.title}</span>
                          <span className="font-mono text-sx-muted shrink-0">
                            {formatCurrency(l.price)} · {l.status}
                            {l.deleted_at ? " (deleted)" : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Recent Orders */}
                <div className="rounded-xl border border-sx-border bg-sx-card p-4 space-y-2">
                  <h4 className="font-bold text-sx-ink">
                    Orders ({inspectData.orders?.length || 0})
                  </h4>
                  {(inspectData.orders || []).length === 0 ? (
                    <p className="text-sx-muted">No orders yet.</p>
                  ) : (
                    <div className="divide-y divide-sx-border">
                      {inspectData.orders.map((o: any) => (
                        <div key={o.id} className="py-2 flex items-center justify-between gap-2">
                          <span className="font-mono text-sx-ink">
                            #{o.order_number} (
                            {o.buyer_id === inspectData.profile?.id ? "Buyer" : "Seller"})
                          </span>
                          <span className="font-mono text-sx-muted">
                            {formatCurrency(o.total_amount)} · {o.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Withdrawals */}
                <div className="rounded-xl border border-sx-border bg-sx-card p-4 space-y-2">
                  <h4 className="font-bold text-sx-ink">
                    Withdrawals ({inspectData.withdrawals?.length || 0})
                  </h4>
                  {(inspectData.withdrawals || []).length === 0 ? (
                    <p className="text-sx-muted">No withdrawals requested.</p>
                  ) : (
                    <div className="divide-y divide-sx-border">
                      {inspectData.withdrawals.map((w: any) => (
                        <div key={w.id} className="py-2 flex items-center justify-between gap-2">
                          <span className="font-mono text-sx-green-text font-bold">
                            {formatCurrency(w.amount)}
                          </span>
                          <span className="font-mono text-sx-muted">
                            {w.status} {w.b2c_transaction_id ? `(${w.b2c_transaction_id})` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Audit Logs targeting this user */}
                <div className="rounded-xl border border-sx-border bg-sx-card p-4 space-y-2">
                  <h4 className="font-bold text-sx-ink">
                    Audit History ({inspectData.auditLogs?.length || 0})
                  </h4>
                  {(inspectData.auditLogs || []).length === 0 ? (
                    <p className="text-sx-muted">No admin actions recorded on this profile.</p>
                  ) : (
                    <div className="divide-y divide-sx-border">
                      {inspectData.auditLogs.map((a: any) => (
                        <div key={a.id} className="py-2 flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-sx-ink">{a.action}</span>
                          <span className="font-mono text-sx-muted">
                            {new Date(a.created_at).toLocaleDateString("en-KE")}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

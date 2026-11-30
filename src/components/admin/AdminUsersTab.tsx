"use client";

import React from "react";
import { Button } from "@/components/ui/Button";
import { isSuperAdminEmail } from "@/lib/security/adminAuth";
import { formatDisplayPhone, formatWhatsAppPhone } from "@/lib/utils/phone";
import {
  Ban,
  CheckCircle2,
  Crown,
  MessageCircle,
  Search,
  Shield,
  ShieldCheck,
  UserMinus,
  UserPlus,
  Users,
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
      | "unverify_seller"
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
  return (
    <div className="space-y-6 animate-in fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-pitch-border/80 pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-sx-amber-text text-xs font-bold uppercase tracking-wider mb-1">
            <Users className="w-3.5 h-3.5" />
            <span>RBAC &amp; Access Control</span>
          </div>
          <h2 className="text-2xl font-bold text-sx-ink font-display flex items-center gap-2.5">
            <span>User Directory</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-sx-amber-tint text-sx-amber-text border border-sx-amber-border font-mono font-bold">
              {filteredUsers.length} accounts
            </span>
          </h2>
          <p className="text-xs text-sx-muted mt-0.5">
            Grant or dismiss administrator privileges, ban scam accounts, and manage trader access.
          </p>
        </div>
        <div className="relative min-w-[260px]">
          <Search className="w-4 h-4 text-sx-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={userSearch}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder="Search user or email..."
            className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-pitch-surface border border-pitch-border text-xs text-sx-ink-soft placeholder:text-sx-muted focus:outline-none focus:border-amber-400 shadow-sm"
          />
        </div>
      </div>

      <div className="bg-pitch-surface border border-pitch-border rounded-2xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-pitch-card border-b border-pitch-border text-sx-muted text-[11px] uppercase tracking-wider">
              <tr>
                <th className="p-3.5">User Profile</th>
                <th className="p-3.5">Email</th>
                <th className="p-3.5">Platform Role</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5">Sales / Rating</th>
                <th className="p-3.5 text-right">Administrative Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pitch-border/60">
              {filteredUsers.length > 0 ? (
                filteredUsers.map((u) => {
                  const isTargetSuperAdmin = isSuperAdminEmail(u.email);
                  const isTargetAdmin = u.role === "admin" || isTargetSuperAdmin;

                  return (
                    <tr key={u.id} className="hover:bg-pitch-card/40 transition-colors">
                      <td className="p-3.5">
                        <span className="font-bold text-sx-ink block">@{u.username}</span>
                        {u.phone_number && (
                          <span className="text-[10px] font-mono text-sx-ink-soft block">
                            {formatDisplayPhone(u.phone_number)}
                          </span>
                        )}
                        <span className="text-[10px] text-sx-muted">ID: {u.id.slice(0, 8)}...</span>
                      </td>
                      <td className="p-3.5 text-sx-ink-soft font-mono text-[11px]">
                        {u.email || "No email on record"}
                      </td>
                      <td className="p-3.5">
                        {isTargetSuperAdmin ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text font-extrabold text-[10px] uppercase">
                            <Crown className="w-3 h-3 text-sx-amber-text" />
                            Super Admin
                          </span>
                        ) : isTargetAdmin ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-brand-500/20 border border-brand-500/40 text-sx-green-text font-bold text-[10px] uppercase">
                            <Shield className="w-3 h-3 text-sx-green-text" />
                            Administrator
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-sx-stone text-sx-muted text-[10px]">
                            Trader
                          </span>
                        )}
                      </td>
                      <td className="p-3.5">
                        {u.is_suspended ? (
                          <span className="px-2 py-0.5 rounded-full bg-sx-red-tint text-sx-red-text border border-sx-red-border text-[10px] font-bold">
                            Banned / Suspended
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-sx-green-tint text-sx-green-text border border-sx-green-border text-[10px] font-bold">
                            Active &amp; Good Standing
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-sx-muted">
                        <span>{u.completed_sales_count || 0} sales</span> /{" "}
                        <span>{u.seller_rating ? `⭐ ${u.seller_rating}` : "No reviews yet"}</span>
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {u.phone_number && (
                            <a
                              href={`https://wa.me/${formatWhatsAppPhone(
                                u.phone_number
                              )}?text=${encodeURIComponent(
                                `Hello @${u.username || "Trader"}, this is eFootballMarket Admin.`
                              )}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Reach user on WhatsApp directly"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#25D366]/15 border border-[#25D366]/40 text-sx-green-text hover:bg-[#25D366]/25 text-[11px] font-bold transition-colors"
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
                                      className="text-[11px] py-1 px-2 text-sx-amber-text hover:text-sx-red-text"
                                      title="Dismiss Administrator privileges"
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
                                      title="Grant Administrator privileges"
                                    >
                                      <UserPlus className="w-3.5 h-3.5 mr-1" />
                                      Make Admin
                                    </Button>
                                  )}
                                </>
                              )}

                              {!isSuperAdmin && (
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
                                  title={
                                    u.is_verified_seller
                                      ? "Remove the ID-Verified badge"
                                      : "Mark this seller as ID-Verified (confirm you reviewed their ID)"
                                  }
                                >
                                  <ShieldCheck className="w-3.5 h-3.5 mr-1" />
                                  {u.is_verified_seller ? "Unverify" : "Verify ID"}
                                </Button>
                              )}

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
                                  onClick={() => onUserAction(u.id, "ban_user")}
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
                  <td colSpan={6} className="p-8 text-center text-sx-muted">
                    No users match your search query.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

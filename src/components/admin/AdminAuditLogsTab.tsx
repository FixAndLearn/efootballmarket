"use client";

import React, { useCallback, useEffect, useState } from "react";
import { FileSearch, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface AdminAuditLogsTabProps {
  onFeedback: (fb: { type: "success" | "error"; message: string } | null) => void;
}

export function AdminAuditLogsTab({ onFeedback }: AdminAuditLogsTabProps) {
  const [logs, setLogs] = useState<any[]>([]);
  const [actions, setActions] = useState<string[]>([]);
  const [resources, setResources] = useState<string[]>([]);
  const [actionFilter, setActionFilter] = useState("all");
  const [resourceFilter, setResourceFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (actionFilter !== "all") params.set("action", actionFilter);
      if (resourceFilter !== "all") params.set("resource", resourceFilter);
      if (search.trim()) params.set("q", search.trim());

      const res = await fetch(`/api/admin/audit-logs?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load audit logs.");
      setLogs(data.logs || []);
      setActions(data.filters?.actions || []);
      setResources(data.filters?.resources || []);
    } catch (err: any) {
      onFeedback({ type: "error", message: err?.message || "Failed to load audit logs." });
    } finally {
      setLoading(false);
    }
  }, [actionFilter, resourceFilter, search, onFeedback]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sx-border pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-sx-info-text text-xs font-bold uppercase tracking-wider mb-1">
            <FileSearch className="w-3.5 h-3.5" />
            <span>Immutable Accountability Trail</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-sx-ink font-display">
            Admin Audit Logs ({logs.length})
          </h2>
          <p className="text-xs text-sx-muted mt-0.5">
            Track every moderation decision, role grant, escrow ruling, withdrawal update, and system setting change.
          </p>
        </div>

        <Button type="button" variant="secondary" size="sm" onClick={() => void loadLogs()} isLoading={loading}>
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-sx-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search resource ID, actor, changes..."
            className="w-full pl-8 pr-3 py-2 rounded-xl bg-sx-card border border-sx-border text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
          />
        </div>

        <select
          aria-label="Filter by audit action"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="rounded-xl bg-sx-card border border-sx-border px-3 py-2 text-xs font-semibold text-sx-ink focus:outline-none focus:border-sx-green"
        >
          <option value="all">All Actions</option>
          {actions.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by resource type"
          value={resourceFilter}
          onChange={(e) => setResourceFilter(e.target.value)}
          className="rounded-xl bg-sx-card border border-sx-border px-3 py-2 text-xs font-semibold text-sx-ink focus:outline-none focus:border-sx-green"
        >
          <option value="all">All Resource Types</option>
          {resources.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </div>

      <div className="rounded-2xl border border-sx-border bg-sx-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-sx-subtle border-b border-sx-border text-[11px] uppercase text-sx-muted">
              <tr>
                <th className="p-3.5">Timestamp</th>
                <th className="p-3.5">Actor</th>
                <th className="p-3.5">Action</th>
                <th className="p-3.5">Target</th>
                <th className="p-3.5">Payload / Changes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sx-border">
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-sx-muted">
                    Loading audit log entries...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-sx-muted">
                    No matching audit events found.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-sx-subtle/50 align-top">
                    <td className="p-3.5 whitespace-nowrap font-mono text-[11px] text-sx-muted">
                      {new Date(log.created_at).toLocaleString("en-KE")}
                    </td>
                    <td className="p-3.5">
                      <span className="font-bold text-sx-ink block">
                        @{log.actor_username || "system"}
                      </span>
                      {log.resolved_email && (
                        <span className="text-[10px] font-mono text-sx-muted block">
                          {log.resolved_email}
                        </span>
                      )}
                      {log.ip_address && (
                        <span className="text-[10px] font-mono text-sx-muted block">
                          IP: {log.ip_address}
                        </span>
                      )}
                    </td>
                    <td className="p-3.5">
                      <span className="px-2 py-0.5 rounded-full border border-sx-info-border bg-sx-info-tint text-sx-info-text font-mono text-[10px] font-bold">
                        {log.action}
                      </span>
                    </td>
                    <td className="p-3.5 font-mono text-[11px]">
                      <span className="text-sx-ink font-semibold block">{log.resource_type}</span>
                      <span className="text-sx-muted">{log.resource_id}</span>
                    </td>
                    <td className="p-3.5 max-w-md">
                      <pre className="text-[10px] font-mono text-sx-ink-soft whitespace-pre-wrap break-all bg-sx-subtle rounded-lg p-2 border border-sx-border">
                        {JSON.stringify(log.changes || {}, null, 0)}
                      </pre>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

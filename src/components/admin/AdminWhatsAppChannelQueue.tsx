"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Clipboard, ExternalLink, Loader2, MessageCircle, RefreshCw, Send, ShieldAlert, X } from "lucide-react";
import { SUPPORT_WHATSAPP_CHANNEL_URL } from "@/lib/constants/support";

type SourceType = "listing" | "tournament" | "article";
type PostStatus = "pending" | "opened" | "posted" | "dismissed";

interface ChannelPost {
  id: string;
  source_type: SourceType;
  source_id: string;
  source_title: string;
  post_url: string;
  post_text: string;
  status: PostStatus;
  created_at: string;
  updated_at: string;
  posted_at: string | null;
}

const SOURCE_LABEL: Record<SourceType, string> = {
  listing: "Squad listing",
  tournament: "Tournament",
  article: "Blog / update",
};

export function AdminWhatsAppChannelQueue() {
  const [posts, setPosts] = useState<ChannelPost[]>([]);
  const [statusFilter, setStatusFilter] = useState<"pending" | "opened" | "posted" | "dismissed" | "all">("pending");
  const [loading, setLoading] = useState(true);
  const [preparing, setPreparing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadPosts = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/whatsapp-channel", { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not load the queue.");
      setPosts(data.posts || []);
    } catch (err: any) {
      setError(err.message || "Could not load the queue.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  const counts = useMemo(() => ({
    pending: posts.filter((post) => post.status === "pending").length,
    opened: posts.filter((post) => post.status === "opened").length,
    posted: posts.filter((post) => post.status === "posted").length,
    dismissed: posts.filter((post) => post.status === "dismissed").length,
  }), [posts]);

  const visiblePosts = useMemo(
    () => statusFilter === "all" ? posts : posts.filter((post) => post.status === statusFilter),
    [posts, statusFilter]
  );

  const prepareNewPosts = async () => {
    setPreparing(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/whatsapp-channel", { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not prepare posts.");
      setPosts(data.posts || []);
      setStatusFilter("pending");
      setNotice(data.candidateCount
        ? "Checked published content. Any new items are now separate drafts; nothing was sent to WhatsApp."
        : "No eligible published items were found.");
    } catch (err: any) {
      setError(err.message || "Could not prepare posts.");
    } finally {
      setPreparing(false);
    }
  };

  const updateStatus = async (
    post: ChannelPost,
    status: PostStatus,
    openedChannel = false
  ) => {
    setBusyId(post.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/whatsapp-channel", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: post.id, status }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not update the post.");
      setPosts((current) => current.map((item) => item.id === post.id
        ? { ...item, status, posted_at: status === "posted" ? new Date().toISOString() : null }
        : item
      ));
      setNotice(
        openedChannel
          ? "Opened your WhatsApp Channel and marked this draft as posted to save a step. WhatsApp does not confirm publication; use Return to ready if it was not posted."
          : status === "posted"
            ? "Marked as posted. WhatsApp does not confirm publication."
            : status === "opened"
              ? "WhatsApp handoff marked as posted automatically."
              : status === "dismissed"
                ? "Draft dismissed."
                : "Draft returned to the queue."
      );
    } catch (err: any) {
      setError(err.message || "Could not update the post.");
    } finally {
      setBusyId(null);
    }
  };

  const copyPost = async (post: ChannelPost) => {
    try {
      await navigator.clipboard.writeText(post.post_text);
      setCopiedId(post.id);
      window.setTimeout(() => setCopiedId((current) => current === post.id ? null : current), 1800);
    } catch {
      setError("Clipboard access failed. Select and copy the post text manually.");
    }
  };

  const openChannelsAndMarkPosted = async (post: ChannelPost) => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(post.post_text);
      copied = true;
    } catch {
      // The post remains visible and can still be copied manually.
    }

    await updateStatus(post, "posted", true);
    if (!copied) {
      setError("Opened your WhatsApp Channel and marked the draft automatically, but clipboard access failed. Copy the draft text manually before posting.");
    }
  };

  return (
    <section className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-sx-border pb-5">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sx-green-text mb-2">
            <MessageCircle className="w-4 h-4" />
            Manual Channel publishing queue
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-sx-ink font-display">WhatsApp Channel Posts</h1>
          <p className="mt-1 text-sm text-sx-muted max-w-2xl">
            Collect public listings, open tournaments, and published articles into separate ready-to-copy posts.
          </p>
        </div>
        <button
          type="button"
          onClick={prepareNewPosts}
          disabled={preparing || loading}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {preparing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          {preparing ? "Preparing drafts…" : "Prepare new posts"}
        </button>
      </header>

      <div className="flex gap-3 rounded-xl border border-sx-amber-border bg-sx-amber-tint p-4 text-sm text-sx-ink-soft">
        <ShieldAlert className="w-5 h-5 shrink-0 text-sx-amber-text mt-0.5" />
        <p>
          Opening Channels copies the draft and automatically marks it “Posted” to save you a step. WhatsApp does not confirm to this site that the post was actually published, so if Channels fails to open or you do not post it, use “Return to ready” to correct the status. Only public titles, prices, and links are included—never account credentials or seller contact details.
        </p>
      </div>

      {notice && <div role="status" className="rounded-lg border border-sx-green-border bg-sx-green-tint p-3 text-sm text-sx-green-text">{notice}</div>}
      {error && <div role="alert" className="rounded-lg border border-sx-red-border bg-sx-red-tint p-3 text-sm text-sx-red-text">{error}</div>}

      <div className="flex flex-wrap items-center gap-2">
        {(["pending", "opened", "posted", "dismissed", "all"] as const).map((status) => {
          const count = status === "all" ? posts.length : counts[status];
          const label = status === "pending" ? "Ready" : status === "opened" ? "Opened" : status === "posted" ? "Posted" : status === "dismissed" ? "Dismissed" : "All";
          return (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${statusFilter === status ? "border-sx-green-border bg-sx-green-tint text-sx-green-text" : "border-sx-border bg-sx-canvas text-sx-muted hover:text-sx-ink"}`}
            >
              {label} <span className="ml-1 opacity-75">{count}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-sx-muted"><Loader2 className="w-5 h-5 animate-spin" />Loading queue…</div>
      ) : visiblePosts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-sx-border bg-sx-canvas p-10 text-center">
          <MessageCircle className="mx-auto mb-3 h-8 w-8 text-sx-muted" />
          <h2 className="font-bold text-sx-ink">{statusFilter === "pending" ? "No ready posts" : "Nothing in this view yet"}</h2>
          <p className="mx-auto mt-1 max-w-lg text-sm text-sx-muted">Tap “Prepare new posts” to collect published listings, registration-open tournaments, and published blog articles. The first scan may include existing published content.</p>
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {visiblePosts.map((post) => (
            <article key={post.id} className="rounded-2xl border border-sx-border bg-sx-canvas p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="inline-flex rounded-full bg-sx-stone px-2.5 py-1 text-[11px] font-bold text-sx-muted">{SOURCE_LABEL[post.source_type] || "Website update"}</span>
                  <h2 className="mt-2 text-base font-bold text-sx-ink break-words">{post.source_title}</h2>
                </div>
                <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold ${post.status === "posted" ? "border-sx-green-border bg-sx-green-tint text-sx-green-text" : post.status === "opened" ? "border-sx-info-border bg-sx-info-tint text-sx-info-text" : post.status === "dismissed" ? "border-sx-border bg-sx-stone text-sx-muted" : "border-sx-amber-border bg-sx-amber-tint text-sx-amber-text"}`}>
                  {post.status === "posted" ? "Posted" : post.status === "opened" ? "Opened · not confirmed" : post.status === "dismissed" ? "Dismissed" : "Ready"}
                </span>
              </div>

              <textarea
                readOnly
                aria-label={`Prepared post for ${post.source_title}`}
                value={post.post_text}
                rows={Math.min(8, Math.max(4, post.post_text.split("\n").length + 1))}
                className="w-full resize-y rounded-xl border border-sx-border bg-sx-subtle p-3 text-sm leading-relaxed text-sx-ink"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyPost(post)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-sx-contrast px-3 py-2 text-xs font-bold text-sx-contrast-fg hover:opacity-90"
                >
                  {copiedId === post.id ? <Check className="w-4 h-4" /> : <Clipboard className="w-4 h-4" />}
                  {copiedId === post.id ? "Copied" : "Copy post"}
                </button>
                <a
                  href={SUPPORT_WHATSAPP_CHANNEL_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => { void openChannelsAndMarkPosted(post); }}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-sx-info-border bg-sx-info-tint px-3 py-2 text-xs font-bold text-sx-info-text hover:brightness-95"
                >
                  <ExternalLink className="w-4 h-4" /> Open our Channel · mark posted
                </a>
                {post.status !== "posted" && post.status !== "dismissed" && (
                  <button type="button" disabled={busyId === post.id} onClick={() => updateStatus(post, "posted")} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-sx-green-border bg-sx-green-tint px-3 py-2 text-xs font-bold text-sx-green-text hover:brightness-95 disabled:opacity-50">
                    {busyId === post.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    Mark posted
                  </button>
                )}
                {post.status === "pending" && (
                  <button type="button" disabled={busyId === post.id} onClick={() => updateStatus(post, "dismissed")} className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-sx-muted hover:text-sx-red-text disabled:opacity-50">
                    <X className="w-4 h-4" /> Dismiss
                  </button>
                )}
                {post.status !== "pending" && (
                  <button type="button" disabled={busyId === post.id} onClick={() => updateStatus(post, "pending")} className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-sx-muted hover:text-sx-ink disabled:opacity-50">
                    Return to ready
                  </button>
                )}
              </div>
              <p className="text-[11px] text-sx-muted break-all">{post.post_url}</p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

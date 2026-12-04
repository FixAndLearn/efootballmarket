"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, Copy, Mail, MessageSquareText, Send } from "lucide-react";
import { WhatsAppIcon } from "@/components/support/WhatsAppSupport";
import { Button } from "@/components/ui/Button";
import { buildSupportWhatsAppUrl, SUPPORT_EMAIL } from "@/lib/constants/support";
import { STATUS_LABELS, type SupportCasePublic, type SupportTopic } from "@/lib/support/cases";

type TopicId = SupportTopic;

const TOPICS: Array<{
  id: TopicId;
  label: string;
  placeholderRef: string;
  templatePrefix: string;
}> = [
  {
    id: "active_order",
    label: "Active Order / Till 1572931",
    placeholderRef: "Order # (e.g. EFM-1024) or M-Pesa code",
    templatePrefix: "Hello eFootballMarket Desk, I need help with an active escrow order",
  },
  {
    id: "withdrawal",
    label: "M-Pesa Withdrawal Status",
    placeholderRef: "Username & Withdrawal amount (KES)",
    templatePrefix: "Hello eFootballMarket Desk, I am checking on a seller M-Pesa withdrawal request",
  },
  {
    id: "verification",
    label: "Seller EFM Trust Check",
    placeholderRef: "Username & preferred check time",
    templatePrefix: "Hello eFootballMarket Desk, I would like to arrange my live EFM Trust Check",
  },
  {
    id: "scammer_appeal",
    label: "Scammer Check Report / Appeal",
    placeholderRef: "Phone number (07...) or handle",
    templatePrefix: "Hello eFootballMarket Desk, I am submitting evidence or an appeal for Scammer Check",
  },
  {
    id: "custom_squad",
    label: "Custom Squad Sourcing",
    placeholderRef: "Platform, target OVR/Epics & KES budget",
    templatePrefix: "Hello eFootballMarket Desk, I want help finding a seller-listed Clean Konami ID squad",
  },
  {
    id: "other",
    label: "Other Support Question",
    placeholderRef: "Related username or request reference",
    templatePrefix: "Hello eFootballMarket Desk, I have another support question",
  },
];

function getFaqs(inspectionHours: number) {
  return [
    {
      q: "My M-Pesa STK Push prompt timed out or failed — what should I do?",
      a: "Do not start another STK prompt or send a new Till transfer just because the first prompt timed out. Check your M-Pesa SMS and Order Room for a verified settlement. If funds were deducted or the status is uncertain, share the order number and existing receipt with the Escrow Desk for statement reconciliation.",
    },
    {
      q: "When is a seller M-Pesa withdrawal paid out?",
      a: "After the buyer confirms and release succeeds, 80% of net seller proceeds credits your Available Balance and 20% stays held for 7 days against account recovery. An M-Pesa withdrawal is a separate request reviewed and processed manually by our desk; timing varies.",
    },
    {
      q: `How do I verify a Clean Konami ID during the ${inspectionHours}-hour check?`,
      a: "In eFootball open Extras -> Support -> Link Data and verify Google Play and Apple Game Center both show Not Linked. Record your first login in one uncut screen video, then bind your own email at my.konami.net before confirming release.",
    },
    {
      q: "How do I appeal a recycled phone number listed on Scammer Check?",
      a: "Scammer Check appeals are free. Send the phone number and brief proof (such as your SIM registration date or resolved order ID) via email to support@efootballmarket.co.ke or via WhatsApp below.",
    },
  ];
}

export function SupportMessageBuilder({ inspectionHours = 24 }: { inspectionHours?: number }) {
  const faqs = getFaqs(inspectionHours);
  const [topic, setTopic] = useState<TopicId>("active_order");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [caseAuth, setCaseAuth] = useState<"loading" | "guest" | "ready" | "unavailable">("loading");
  const [cases, setCases] = useState<SupportCasePublic[]>([]);
  const [casePage, setCasePage] = useState(0);
  const [caseTotal, setCaseTotal] = useState(0);
  const [casesLoading, setCasesLoading] = useState(true);
  const [caseBusy, setCaseBusy] = useState(false);
  const [caseError, setCaseError] = useState("");
  const [caseNumber, setCaseNumber] = useState("");
  const caseRequest = useRef<{ id: string; fingerprint: string } | null>(null);
  const caseLoadSequence = useRef(0);

  const loadCases = useCallback(async (page = 0) => {
    const sequence = ++caseLoadSequence.current;
    setCasesLoading(true);
    try {
      const response = await fetch(`/api/support/cases?page=${page}`, { cache: "no-store" });
      if (sequence !== caseLoadSequence.current) return;
      if (response.status === 401) { setCaseAuth("guest"); return; }
      if (!response.ok) { setCaseAuth("unavailable"); return; }
      const data = await response.json();
      if (sequence !== caseLoadSequence.current) return;
      setCases(data.cases || []);
      setCaseTotal(Number(data.total || 0));
      setCaseAuth("ready");
    } catch {
      if (sequence === caseLoadSequence.current) setCaseAuth("unavailable");
    } finally {
      if (sequence === caseLoadSequence.current) setCasesLoading(false);
    }
  }, []);

  useEffect(() => { void loadCases(casePage); }, [loadCases, casePage]);

  useEffect(() => {
    const params = new URL(window.location.href).searchParams;
    const linkedOrder = params.get("order");
    if (linkedOrder && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(linkedOrder)) {
      setOrderId(linkedOrder);
      setTopic("active_order");
      setReference((params.get("reference") || "").trim().slice(0, 120));
    }
  }, []);

  const submitCase = async () => {
    if (note.trim().length < 10) {
      setCaseError("Write at least 10 characters before submitting a private case.");
      return;
    }
    setCaseBusy(true);
    setCaseError("");
    setCaseNumber("");
    try {
      const draft = {
        topic,
        reference: reference.trim(),
        description: note.trim(),
        ...(orderId && topic === "active_order" ? { orderId } : {}),
      };
      // Keep the ID for a retry of the SAME draft after a lost response.
      // Editing a draft must never make the server return an old saved case.
      const fingerprint = JSON.stringify(draft);
      if (caseRequest.current?.fingerprint !== fingerprint) {
        caseRequest.current = { id: crypto.randomUUID(), fingerprint };
      }
      const response = await fetch("/api/support/cases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: caseRequest.current.id, ...draft }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "Your case could not be saved.");
      setCaseNumber(data.case.case_number);
      setNote("");
      caseRequest.current = null;
      setCasePage(0);
      await loadCases(0);
    } catch (error) {
      setCaseError(error instanceof Error ? error.message : "Your case could not be saved. Keep this draft and retry.");
    } finally {
      setCaseBusy(false);
    }
  };

  const activeTopic = TOPICS.find((t) => t.id === topic) || TOPICS[0];

  const assembledMessage = [
    activeTopic.templatePrefix + ".",
    reference.trim() ? `Reference: ${reference.trim()}` : null,
    note.trim() ? `Details: ${note.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const whatsappHref = buildSupportWhatsAppUrl(assembledMessage);
  const emailHref = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
    `[eFootballMarket] ${activeTopic.label}`
  )}&body=${encodeURIComponent(assembledMessage)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(assembledMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <>
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Quick Message Builder */}
      <div className="lg:col-span-7 rounded-2xl bg-sx-canvas border border-sx-border p-5 sm:p-6 space-y-5 shadow-panel">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sx-green-text">
            <MessageSquareText className="w-4 h-4" />
            <span>Quick Support Message Builder</span>
          </div>
          <h2 className="text-lg font-bold text-sx-ink font-display">
            Reach the Nairobi Desk with Exact Context
          </h2>
          <p className="text-xs text-sx-muted">
            Select your topic and include an order reference for faster resolution. Never include Konami passwords, login codes, or M-Pesa PINs. A WhatsApp or email draft is not sent until you send it; signed-in traders can also save a private, trackable case here.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Support topic">
          {TOPICS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={topic === item.id}
              onClick={() => setTopic(item.id)}
              className={`min-h-9 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer ${
                topic === item.id
                  ? "bg-sx-green border-sx-green text-white"
                  : "bg-sx-subtle border-sx-border text-sx-ink-soft hover:border-sx-border-strong"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-sx-ink">
              Reference <span className="text-sx-muted font-normal">(optional)</span>
            </span>
            <input
              type="text"
              value={reference}
              onChange={(e) => { setReference(e.target.value); setOrderId(null); }}
              placeholder={activeTopic.placeholderRef}
              maxLength={120}
              className="w-full h-10 px-3 rounded-xl bg-sx-subtle border border-sx-border text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-sx-ink">
              Short summary <span className="text-sx-muted font-normal">(required for a trackable case; optional for drafts)</span>
            </span>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Explain what happened or what you need..."
              maxLength={1500}
              className="w-full p-3 rounded-xl bg-sx-subtle border border-sx-border text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
            />
          </label>
        </div>

        <div className="p-3.5 rounded-xl bg-sx-stone border border-sx-border text-xs text-sx-ink-soft font-mono whitespace-pre-wrap">
          {assembledMessage}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-10 px-4 py-2 rounded-full bg-sx-green hover:bg-sx-green-hover text-white text-xs font-bold transition-colors"
          >
            <WhatsAppIcon className="w-4 h-4 shrink-0" />
            <span>Open WhatsApp Draft</span>
          </a>

          <a
            href={emailHref}
            className="inline-flex items-center justify-center gap-2 min-h-10 px-4 py-2 rounded-full bg-sx-stone hover:bg-sx-elevated border border-sx-border text-sx-ink text-xs font-bold transition-colors"
          >
            <Mail className="w-3.5 h-3.5 text-sx-green-text" />
            <span>Open Email Draft</span>
          </a>

          <Button type="button" variant="outline" size="sm" onClick={handleCopy}>
            {copied ? <Check className="w-3.5 h-3.5 text-sx-green-text" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? "Copied" : "Copy Text"}</span>
          </Button>
        </div>

        <div className="border-t border-sx-border pt-4 space-y-2.5">
          <p className="text-sm font-bold text-sx-ink">Save a private support case</p>
          <p className="text-xs text-sx-muted leading-relaxed">
            Signed-in traders get a case number and can see the desk’s status and latest response below. Opening a case does <strong>not</strong> pause an order or start a refund: for a funded order, use <strong>Open Dispute</strong> in the Order Room before release.
          </p>
          {orderId && topic === "active_order" && (
            <p className="text-xs text-sx-green-text">The order link will be checked against your account before it is attached to the case.</p>
          )}
          {caseAuth === "guest" ? (
            <p className="text-xs text-sx-muted">
              <Link href="/login?redirect=%2Fcontact" className="font-bold text-sx-green-text underline">Sign in to save and track a case</Link>. Copy your draft first if you want to keep it during sign-in; WhatsApp and email drafts remain available without an account.
            </p>
          ) : caseAuth === "ready" ? (
            <Button type="button" variant="secondary" size="sm" onClick={() => void submitCase()} disabled={caseBusy} isLoading={caseBusy}>
              Submit Private Support Case
            </Button>
          ) : caseAuth === "loading" ? (
            <p role="status" className="text-xs text-sx-muted">Checking sign-in for private cases…</p>
          ) : (
            <p role="status" className="text-xs text-sx-amber-text">Case tracking is unavailable right now. Keep this draft and use WhatsApp or email instead.</p>
          )}
          {caseError && <p role="alert" className="text-xs text-sx-red-text">{caseError}</p>}
          {caseNumber && <p role="status" className="text-xs font-semibold text-sx-green-text">Case {caseNumber} was saved. <a href="#my-support-cases" className="underline">View its status below</a>.</p>}
        </div>
      </div>

      {/* Right: Self-Service FAQ Accordion */}
      <div className="lg:col-span-5 rounded-2xl bg-sx-subtle border border-sx-border p-5 sm:p-6 space-y-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-sx-green-text">
            Quick Answers
          </span>
          <h3 className="text-base font-bold text-sx-ink font-display mt-0.5">
            Frequently Asked Questions
          </h3>
        </div>

        <div className="space-y-2.5">
          {faqs.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={faq.q}
                className="rounded-xl bg-sx-canvas border border-sx-border overflow-hidden"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`support-faq-${idx}`}
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full px-4 py-3 text-left flex items-center justify-between gap-2 text-xs font-bold text-sx-ink hover:bg-sx-stone/50 transition-colors cursor-pointer"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-sx-muted shrink-0 transition-transform ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                <div id={`support-faq-${idx}`} hidden={!isOpen} className="px-4 pb-3.5 pt-0.5 text-xs text-sx-muted leading-relaxed border-t border-sx-border/60">
                  {faq.a}
                </div>
              </div>
            );
          })}
        </div>

        <div className="pt-1 flex items-center gap-2 text-[11px] text-sx-muted">
          <Send className="w-3.5 h-3.5 text-sx-green-text shrink-0" />
          <span>Operating hours: Mon – Sun, 8:00 AM – 10:00 PM EAT</span>
        </div>
      </div>
    </div>

    <section id="my-support-cases" aria-labelledby="my-support-cases-title" className="mt-6 rounded-2xl border border-sx-border bg-sx-subtle p-5 sm:p-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="my-support-cases-title" className="text-base font-bold text-sx-ink">My private support cases</h2>
          <p className="text-xs text-sx-muted">Your private cases, 20 per page. Status is not a payment or dispute decision; urgent order problems still belong in your Order Room.</p>
        </div>
        {caseAuth === "ready" && <button type="button" onClick={() => void loadCases(casePage)} disabled={casesLoading} className="min-h-9 rounded-full border border-sx-border px-3 text-xs font-semibold text-sx-ink">Refresh cases</button>}
      </div>
      {caseAuth === "guest" ? (
        <p className="text-xs text-sx-muted">Sign in to view any cases you submitted. WhatsApp and email drafts do not appear here.</p>
      ) : caseAuth === "unavailable" ? (
        <p role="status" className="text-xs text-sx-amber-text">Case status could not be loaded. Please try again later or contact the desk with your case number.</p>
      ) : caseAuth === "loading" || casesLoading ? (
        <p role="status" className="text-xs text-sx-muted">Loading private cases…</p>
      ) : cases.length === 0 ? (
        <p className="text-xs text-sx-muted">{casePage > 0 ? "No cases on this page. Go back to recent cases." : "No saved cases yet. Submit a short summary above to receive a case number."}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {cases.map((item) => (
            <article key={item.id} className="rounded-xl border border-sx-border bg-sx-canvas p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-mono font-bold text-sm text-sx-ink">{item.case_number}</h3>
                <span className="text-xs font-semibold text-sx-green-text">{STATUS_LABELS[item.status]}</span>
              </div>
              <p className="text-xs text-sx-muted">{TOPICS.find((entry) => entry.id === item.topic)?.label || "Support"} · {new Date(item.created_at).toLocaleDateString("en-KE")}</p>
              <p className="text-xs text-sx-ink-soft whitespace-pre-wrap break-words">{item.description}</p>
              {item.order_id && <Link href={`/orders/${item.order_id}`} className="text-xs font-bold text-sx-green-text underline">View linked order</Link>}
              {item.public_response && <p className="rounded-lg bg-sx-green-tint border border-sx-green-border p-2 text-xs text-sx-ink-soft whitespace-pre-wrap break-words"><strong>Desk response:</strong> {item.public_response}</p>}
            </article>
          ))}
        </div>
      )}
      {caseAuth === "ready" && (
        <div className="flex items-center gap-3 text-xs text-sx-muted" aria-label="My support case pages">
          <Button type="button" variant="secondary" size="sm" disabled={casesLoading || casePage === 0} onClick={() => setCasePage((current) => current - 1)}>Previous</Button>
          <span>Page {casePage + 1} · {caseTotal} case{caseTotal === 1 ? "" : "s"}</span>
          <Button type="button" variant="secondary" size="sm" disabled={casesLoading || (casePage + 1) * 20 >= caseTotal} onClick={() => setCasePage((current) => current + 1)}>Next</Button>
        </div>
      )}
    </section>
    </>
  );
}

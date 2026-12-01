"use client";

import React, { useState } from "react";
import { Check, ChevronDown, Copy, Mail, MessageSquareText, Send } from "lucide-react";
import { WhatsAppIcon } from "@/components/support/WhatsAppSupport";
import { Button } from "@/components/ui/Button";
import { buildSupportWhatsAppUrl, SUPPORT_EMAIL } from "@/lib/constants/support";

type TopicId =
  | "active_order"
  | "withdrawal"
  | "verification"
  | "scammer_appeal"
  | "custom_squad";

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
];

function getFaqs(inspectionHours: number) {
  return [
    {
      q: "My M-Pesa STK Push prompt timed out or failed — what should I do?",
      a: "Wait 30 seconds and check your M-Pesa SMS inbox before retrying so you do not pay twice. If Safaricom already deducted funds for Till 1572931, check your Order Room or share the M-Pesa receipt code with support right away.",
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
            Select your topic and include an order reference for faster resolution. Never include Konami passwords, login codes, or M-Pesa PINs. Your draft is only sent when you choose to send it in WhatsApp or email.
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
              onChange={(e) => setReference(e.target.value)}
              placeholder={activeTopic.placeholderRef}
              maxLength={120}
              className="w-full h-10 px-3 rounded-xl bg-sx-subtle border border-sx-border text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-sx-ink">
              Short summary <span className="text-sx-muted font-normal">(optional)</span>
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
  );
}

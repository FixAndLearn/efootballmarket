"use client";

import React, { useState } from "react";
import { Bell, CheckCircle2, Loader2, Mail, MessageCircle } from "lucide-react";
import { normalizePhoneNumber } from "@/lib/utils/phone";

interface QuietAlertOptInProps {
  topic: "tournament" | "buyer_requests" | "new_squads" | "custom_filter";
  compact?: boolean;
  searchQuery?: string;
  filters?: Record<string, any>;
}

export function QuietAlertOptIn({
  topic,
  compact = false,
  searchQuery,
  filters,
}: QuietAlertOptInProps) {
  const [contact, setContact] = useState("");
  const [loading, setLoading] = useState(false);
  const [savedChannel, setSavedChannel] = useState<"email" | "whatsapp" | null>(null);
  const [savedContact, setSavedContact] = useState("");
  const [serverMessage, setServerMessage] = useState("");
  const [error, setError] = useState("");

  const labels = {
    tournament: {
      placeholder: "Email or 07... / 01... WhatsApp",
      button: "Notify Me",
      waMessage:
        "Hello eFootballMarket, please notify me on WhatsApp when the next 1v1 or Knockout Cup opens for registration.",
    },
    buyer_requests: {
      placeholder: "Email or 07... / 01... seller number",
      button: "Alert Me",
      waMessage:
        "Hello eFootballMarket, please notify me on WhatsApp when new Buyer Squad Requests are posted.",
    },
    new_squads: {
      placeholder: "Email (instant) or 07... WhatsApp",
      button: "Save Alert",
      waMessage:
        "Hello eFootballMarket, please notify me when new eFootball squad listings matching my alert go live.",
    },
    custom_filter: {
      placeholder: "Email (instant) or 07... WhatsApp",
      button: "Save Drop Alert",
      waMessage:
        "Hello eFootballMarket, please notify me when a squad matching my saved filter goes live.",
    },
  }[topic];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const trimmed = contact.trim();
    if (!trimmed) {
      setError("Enter your email address or Kenyan 07... / 01... number.");
      return;
    }

    const looksLikeEmail = trimmed.includes("@");
    if (looksLikeEmail) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        setError("Enter a valid email address (e.g. name@gmail.com).");
        return;
      }
    } else {
      const norm = normalizePhoneNumber(trimmed);
      if (!norm.isValid) {
        setError("Enter an email address or a valid Kenyan 07... / 01... number.");
        return;
      }
    }

    setLoading(true);
    try {
      const res = await fetch("/api/drop-alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contact: trimmed,
          topic,
          searchQuery: searchQuery || undefined,
          filters: filters || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not save your drop alert.");
      }
      setSavedChannel(data.channel || (looksLikeEmail ? "email" : "whatsapp"));
      setSavedContact(data.contact || trimmed);
      setServerMessage(
        data.message || "Saved! You will be alerted when matching squads drop."
      );
    } catch (err: any) {
      setError(err?.message || "Could not save drop alert right now.");
    } finally {
      setLoading(false);
    }
  };

  const whatsappHref = `https://wa.me/254105472373?text=${encodeURIComponent(
    savedContact
      ? `${labels.waMessage} (My contact: ${savedContact})`
      : labels.waMessage
  )}`;

  if (savedChannel) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 text-sx-green-text font-semibold">
          {savedChannel === "email" ? (
            <Mail className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{serverMessage}</span>
        </span>
        {savedChannel === "whatsapp" && (
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sx-green hover:bg-sx-green-hover text-white font-bold text-xs transition-colors"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Confirm on WhatsApp</span>
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <form
        onSubmit={handleSave}
        className={`flex ${compact ? "flex-row" : "flex-col sm:flex-row"} items-stretch sm:items-center gap-2`}
      >
        <input
          type="text"
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          placeholder={labels.placeholder}
          aria-label="Email or WhatsApp number for drop alerts"
          className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-sx-canvas border border-sx-border-strong text-xs text-sx-ink placeholder:text-sx-muted focus:outline-none focus:border-sx-green"
        />
        <button
          type="submit"
          disabled={loading}
          className="h-10 px-3.5 rounded-lg bg-sx-green hover:bg-sx-green-hover text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Bell className="w-3.5 h-3.5" />
          )}
          <span>{labels.button}</span>
        </button>
      </form>
      {error && <p className="text-[11px] text-sx-red-text">{error}</p>}
    </div>
  );
}

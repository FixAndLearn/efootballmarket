import React from "react";
import {
  BadgeCheck,
  BookOpenCheck,
  Lock,
  Receipt,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { PolicyIconName } from "@/lib/policies/catalog";

interface PolicyIconProps {
  name: PolicyIconName;
  className?: string;
}

export function PolicyIcon({ name, className = "w-4 h-4" }: PolicyIconProps) {
  switch (name) {
    case "scale":
      return <Scale className={className} aria-hidden="true" />;
    case "lock":
      return <Lock className={className} aria-hidden="true" />;
    case "receipt":
      return <Receipt className={className} aria-hidden="true" />;
    case "shield-alert":
      return <ShieldAlert className={className} aria-hidden="true" />;
    case "shield-check":
      return <ShieldCheck className={className} aria-hidden="true" />;
    case "book-open":
      return <BookOpenCheck className={className} aria-hidden="true" />;
    case "badge-check":
      return <BadgeCheck className={className} aria-hidden="true" />;
  }
}

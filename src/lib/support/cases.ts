import { z } from "zod";

// Keep these values aligned with the CHECK constraints on private support tables.
export const SUPPORT_TOPICS = [
  "active_order",
  "withdrawal",
  "verification",
  "scammer_appeal",
  "custom_squad",
  "other",
] as const;

export const SUPPORT_STATUSES = ["open", "in_progress", "resolved"] as const;

export type SupportTopic = (typeof SUPPORT_TOPICS)[number];
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

/** Best-effort guard against accidentally pasting secrets into help text.
 * It cannot replace the user-facing warning or secure staff handling.
 */
export function containsLikelySupportSecret(text: string): boolean {
  return /\b(?:m[\s-]*pesa\s*)?pin\b(?:\s*(?:is|was|code))?\s*[:=#-]?\s*\d{4,6}\b|\b(?:otp|login[\s-]*code|verification[\s-]*code)\b(?:\s*(?:is|was))?\s*[:=#-]?\s*\d{6,8}\b|\bpassword\s*(?:(?:is|was)\s*|[:=]\s*)\S{8,}/i.test(text);
}

export const supportCaseInput = z.object({
  requestId: z.string().uuid(),
  topic: z.enum(SUPPORT_TOPICS),
  reference: z.string().trim().max(120).default(""),
  description: z.string().trim().min(10).max(1500).refine(
    (value) => !containsLikelySupportSecret(value),
    "Remove any PIN, password or login code before sending."
  ),
  orderId: z.string().uuid().optional(),
}).strict().refine(
  (value) => !value.orderId || value.topic === "active_order",
  { message: "Only active-order cases can attach a verified order.", path: ["orderId"] }
);

export const supportCaseUpdate = z.object({
  caseId: z.string().uuid(),
  revision: z.number().int().min(1),
  status: z.enum(SUPPORT_STATUSES),
  publicResponse: z.string().trim().min(10).max(2000).refine(
    (value) => !containsLikelySupportSecret(value),
    "Remove any PIN, password or login code before sending."
  ).optional(),
}).strict().refine(
  (value) => value.status !== "resolved" || Boolean(value.publicResponse),
  { message: "A customer-visible response is required to resolve a case.", path: ["publicResponse"] }
);

export function matchesSupportCaseInput(
  saved: Pick<SupportCasePublic, "topic" | "order_id" | "reference" | "description">,
  input: z.infer<typeof supportCaseInput>
): boolean {
  return saved.topic === input.topic
    && saved.description === input.description
    && saved.order_id === (input.orderId || null)
    // A linked order's verified number replaces the untrusted typed reference.
    && (input.orderId ? true : saved.reference === input.reference);
}

export const TOPIC_LABELS: Record<SupportTopic, string> = {
  active_order: "Active Order / Till 1572931",
  withdrawal: "M-Pesa Withdrawal Status",
  verification: "Seller EFM Trust Check",
  scammer_appeal: "Scammer Check Report / Appeal",
  custom_squad: "Custom Squad Sourcing",
  other: "Other Support Question",
};

export const STATUS_LABELS: Record<SupportStatus, string> = {
  open: "Received — awaiting review",
  in_progress: "Desk is reviewing",
  resolved: "Resolved — read the desk response",
};

export interface SupportCasePublic {
  id: string;
  case_number: string;
  order_id: string | null;
  topic: SupportTopic;
  reference: string;
  description: string;
  status: SupportStatus;
  public_response: string | null;
  created_at: string;
  updated_at: string;
}

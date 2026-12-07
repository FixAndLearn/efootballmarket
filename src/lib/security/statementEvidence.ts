import { z } from "zod";

/**
 * Statement-backed evidence required before an order that looks abandoned
 * (no provider evidence in the database) may be closed. A missing payment row
 * never disproves an offline Manual Till transfer; only a Till-statement
 * reconciliation recorded by the operator does. The app verifies everything it
 * can (order state, active provider attempts, escrow balances); the operator
 * asserts only what the app cannot see.
 */
export const statementEvidenceSchema = z.object({
  statementReference: z
    .string()
    .trim()
    .min(4, "Enter the Till statement / payout reference you checked")
    .max(80, "Reference is too long")
    .regex(
      /^[A-Za-z0-9][A-Za-z0-9 _\-./#+]{3,79}$/,
      "Use letters, digits, spaces and _ - . / # + only"
    ),
  statementOutcome: z.literal("no_transfer"),
  evidenceNote: z.string().trim().min(10, "Note what you checked (at least 10 characters)").max(400),
});

export type StatementEvidence = z.infer<typeof statementEvidenceSchema>;

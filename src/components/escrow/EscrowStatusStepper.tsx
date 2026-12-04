import { EscrowState } from "@/types/database";
import { CheckCircle2, Clock, AlertTriangle, XCircle } from "lucide-react";

export interface EscrowStatusStepperProps {
  state: EscrowState;
}

export function EscrowStatusStepper({ state }: EscrowStatusStepperProps) {
  const steps = [
    { id: "payment", label: "Payment", shortLabel: "Pay" },
    { id: "escrow", label: "Escrow Lock", shortLabel: "Lock" },
    { id: "delivery", label: "Credentials", shortLabel: "Deliver" },
    { id: "inspection", label: "24h Inspect", shortLabel: "24h Check" },
    { id: "recall", label: "7d Recall Hold", shortLabel: "7d Hold" },
    { id: "completed", label: "Settled", shortLabel: "Settled" },
  ];

  let currentStepIndex = 0;
  const isDisputed = state === "disputed";
  const isRefundPending = state === "refund_pending" || state === "refunded";
  const isCancelled = state === "cancelled";

  switch (state) {
    case "pending":
    case "payment_initiated":
      currentStepIndex = 0;
      break;
    case "payment_received":
    case "waiting_for_seller":
      currentStepIndex = 2;
      break;
    case "seller_delivered":
    case "buyer_reviewing":
      currentStepIndex = 3;
      break;
    case "recall_window":
      currentStepIndex = 4;
      break;
    case "completed":
      currentStepIndex = steps.length;
      break;
    case "disputed":
      currentStepIndex = 3;
      break;
    default:
      currentStepIndex = 0;
  }

  if (isDisputed) {
    return (
      <div className="p-4 rounded-xl bg-sx-red-tint border border-sx-red-border flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-sx-red-text shrink-0 mt-0.5" />
        <div>
          <h4 className="text-sm font-bold text-sx-red-text">Escrow Dispute Opened</h4>
          <p className="text-xs text-sx-ink-soft mt-0.5 leading-relaxed">
            A dispute is open for moderator review. Before order completion or while a 20% recall hold remains locked, further payout is paused pending evidence review; a post-release dispute does not automatically reverse an M-Pesa transfer already sent.
          </p>
        </div>
      </div>
    );
  }

  if (isRefundPending) {
    return (
      <div className="p-4 rounded-xl bg-sx-amber-tint border border-sx-amber-border flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-sx-amber-text shrink-0 mt-0.5" />
        <div>
          <h4 className="text-sm font-bold text-sx-amber-text">Refund Decision Recorded</h4>
          <p className="text-xs text-sx-ink-soft mt-0.5 leading-relaxed">
            A refund was approved for manual follow-up. This status does not confirm that M-Pesa funds were sent; contact the Escrow Desk for transfer confirmation.
          </p>
        </div>
      </div>
    );
  }

  if (isCancelled) {
    return (
      <div className="p-4 rounded-xl bg-sx-stone border border-sx-border flex items-start gap-3">
        <XCircle className="w-5 h-5 text-sx-muted shrink-0 mt-0.5" />
        <div>
          <h4 className="text-sm font-bold text-sx-ink">Order Cancelled</h4>
          <p className="text-xs text-sx-muted mt-0.5 leading-relaxed">
            This unpaid order was cancelled before funding entered escrow. No funds are held and the listing reservation has been released.
          </p>
        </div>
      </div>
    );
  }

  const progressRatio = Math.min(
    1,
    Math.max(0, currentStepIndex / (steps.length - 1))
  );

  return (
    <div className="w-full py-3">
      <div className="flex items-start justify-between relative">
        {/* Connecting line behind step circles */}
        <div className="absolute top-3.5 sm:top-4 left-4 right-4 h-0.5 bg-sx-stone z-0" />
        <div
          className="absolute top-3.5 sm:top-4 left-4 h-0.5 bg-sx-green z-0 transition-all duration-500"
          style={{ width: `calc(${progressRatio * 100}% - ${progressRatio * 2}rem)` }}
        />

        {steps.map((step, index) => {
          const isDone =
            index < currentStepIndex || currentStepIndex >= steps.length;
          const isCurrent =
            index === currentStepIndex && currentStepIndex < steps.length;

          return (
            <div
              key={step.id}
              className="relative z-10 flex flex-col items-center flex-1 min-w-0 px-0.5"
            >
              <div
                className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-xs font-bold transition shadow-sm ${
                  isDone
                    ? "bg-sx-green text-white"
                    : isCurrent
                    ? "bg-sx-green text-white ring-4 ring-sx-green-tint border border-sx-green-border"
                    : "bg-sx-stone border border-sx-border-strong text-sx-muted"
                }`}
              >
                {isDone ? (
                  <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.5] text-white" />
                ) : isCurrent ? (
                  <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
                ) : (
                  index + 1
                )}
              </div>
              <span
                className={`mt-1.5 text-[9.5px] sm:text-[11px] tracking-tight text-center leading-tight ${
                  isDone || isCurrent
                    ? "text-sx-ink font-bold"
                    : "text-sx-muted font-medium"
                }`}
              >
                <span className="sm:hidden">{step.shortLabel}</span>
                <span className="hidden sm:inline">{step.label}</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

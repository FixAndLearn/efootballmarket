import { sendTransactionalEmail } from "@/lib/resend";

/**
 * Dispatches an 8-digit OTP verification code email with responsive dark-mode styling.
 */
export async function sendOtpVerificationEmail(params: {
  email: string;
  code: string;
  purpose?: "signup" | "login";
}) {
  const isSignup = params.purpose === "signup";
  const title = isSignup ? "Verify Your eFootball Market Account" : "Your 8-Digit Sign-In Code";
  const intro = isSignup
    ? "Welcome to eFootball Market. Please use the following 8-digit code to complete your registration:"
    : "Use this 8-digit code to securely sign in to your eFootball Market escrow dashboard:";

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>${title}</title>
      </head>
      <body style="margin: 0; padding: 0; background-color: #0b1120; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #e2e8f0;">
        <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #0b1120; padding: 40px 16px;">
          <tr>
            <td align="center">
              <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 520px; background-color: #111c33; border: 1px solid #1e293b; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
                <!-- Header -->
                <tr>
                  <td style="padding: 28px 32px; background: linear-gradient(135deg, #065f46 0%, #047857 100%); text-align: center;">
                    <h1 style="margin: 0; font-size: 22px; font-weight: 800; color: #ffffff; letter-spacing: 0.5px;">eFootball Market</h1>
                    <p style="margin: 6px 0 0; font-size: 13px; color: #a7f3d0;">eFootball Marketplace Kenya</p>
                  </td>
                </tr>

                <!-- Content -->
                <tr>
                  <td style="padding: 32px 32px 24px;">
                    <h2 style="margin: 0 0 12px; font-size: 18px; font-weight: 700; color: #f8fafc;">${title}</h2>
                    <p style="margin: 0 0 24px; font-size: 14px; line-height: 1.6; color: #94a3b8;">${intro}</p>

                    <!-- OTP Code Box -->
                    <div style="background-color: #0b1324; border: 2px dashed #059669; border-radius: 12px; padding: 20px; text-align: center; margin: 24px 0;">
                      <span style="font-family: 'Courier New', Courier, monospace; font-size: 36px; font-weight: 800; letter-spacing: 8px; color: #10b981; display: inline-block;">
                        ${params.code}
                      </span>
                    </div>

                    <p style="margin: 16px 0 0; font-size: 13px; color: #64748b; line-height: 1.5;">
                      This code is valid for <strong>60 minutes</strong>. Never share this code with anyone. eFootball Market staff will never request your code.
                    </p>
                  </td>
                </tr>

                <!-- Footer -->
                <tr>
                  <td style="padding: 20px 32px; background-color: #0b1324; border-top: 1px solid #1e293b; text-align: center;">
                    <p style="margin: 0; font-size: 11px; color: #64748b;">
                      &copy; ${new Date().getFullYear()} eFootball Market Kenya (efootballmarket.co.ke). All rights reserved.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;

  return sendTransactionalEmail({
    to: params.email,
    subject: `${params.code} is your eFootball Market verification code`,
    html,
    text: `Your eFootball Market verification code is: ${params.code}. Valid for 60 minutes.`,
    idempotencyKey: `otp-${params.email}-${Date.now()}`,
  });
}

/**
 * Dispatches an escrow payment received notice to the seller.
 */
export async function sendEscrowPaymentReceivedEmail(params: {
  sellerEmail: string;
  sellerName: string;
  buyerName: string;
  orderId: string;
  amount: number;
  squadTitle: string;
}) {
  const escapeHtml = (value: string) =>
    value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = `
    <!DOCTYPE html>
    <html>
      <head><meta charset="utf-8" /></head>
      <body style="margin: 0; padding: 0; background-color: #0b1120; font-family: sans-serif; color: #e2e8f0;">
        <table width="100%" cellpadding="0" cellspacing="0" style="padding: 40px 16px;">
          <tr>
            <td align="center">
              <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 520px; background-color: #111c33; border: 1px solid #1e293b; border-radius: 16px; overflow: hidden;">
                <tr>
                  <td style="padding: 24px; background-color: #047857; text-align: center; color: white;">
                    <h2 style="margin: 0;">Payment Secured in Escrow</h2>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 28px;">
                    <p style="margin: 0 0 16px; font-size: 14px; color: #cbd5e1;">Hi <strong>${escapeHtml(params.sellerName)}</strong>,</p>
                    <p style="margin: 0 0 16px; font-size: 14px; color: #cbd5e1; line-height: 1.6;">
                      Buyer <strong>${escapeHtml(params.buyerName)}</strong> has deposited <strong>KES ${params.amount.toLocaleString()}</strong> into institutional escrow for your listing:
                    </p>
                    <div style="background-color: #0b1324; border: 1px solid #1e293b; border-radius: 10px; padding: 14px; margin: 16px 0;">
                      <p style="margin: 0; font-size: 13px; font-weight: 700; color: #38bdf8;">${escapeHtml(params.squadTitle)}</p>
                      <p style="margin: 4px 0 0; font-size: 11px; color: #64748b;">Order Ref: #${params.orderId.slice(0, 8)}</p>
                    </div>
                    <p style="margin: 16px 0; font-size: 13px; color: #f59e0b; line-height: 1.5;">
                      Please log in to your dashboard to deliver the Konami ID credentials to the buyer. Payout timing follows the current marketplace escrow terms; this email is a payment notice, not a payout confirmation.
                    </p>
                    <div style="text-align: center; margin: 24px 0;">
                      <a href="https://www.efootballmarket.co.ke/orders/${params.orderId}" style="background-color: #059669; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 13px; display: inline-block;">
                        Deliver Account Credentials
                      </a>
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;

  return sendTransactionalEmail({
    to: params.sellerEmail,
    subject: `Payment Secured: KES ${params.amount.toLocaleString()} in Escrow for Order #${params.orderId.slice(0, 8)}`,
    html,
    text: `Payment of KES ${params.amount.toLocaleString()} has been received in escrow for Order #${params.orderId.slice(0, 8)}. Please log in to deliver credentials.`,
    idempotencyKey: `escrow-pay-${params.orderId}`,
  });
}

/**
 * Alerts a seller when a buyer submits an offer on one of their listings.
 */
export async function sendSellerOfferNotificationEmail(params: {
  sellerEmail: string;
  sellerName: string;
  buyerName: string;
  listingTitle: string;
  offeredAmount: number;
  originalPrice: number;
  discountPercentage: number;
  offerId: string;
  isSwap?: boolean;
}) {
  const escapeHtml = (value: string) =>
    value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const subject = params.isSwap
    ? `New swap proposal for ${params.listingTitle}`
    : `New offer: KES ${params.offeredAmount.toLocaleString()} for ${params.listingTitle}`;
  const actionUrl = "https://www.efootballmarket.co.ke/dashboard/seller";
  const offerLabel = params.isSwap ? "Cash top-up offered" : "Buyer’s offer";

  const html = `
    <!DOCTYPE html>
    <html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
    <body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
          <tr><td style="padding:18px 22px;background:#047857;color:#fff;font-weight:800;">eFootballMarket · Seller alert</td></tr>
          <tr><td style="padding:24px 22px;">
            <h1 style="margin:0 0 8px;font-size:21px;line-height:1.3;">${params.isSwap ? "New swap proposal" : "New buyer offer"}</h1>
            <p style="margin:0 0 18px;color:#64748b;font-size:14px;line-height:1.5;">Hi ${escapeHtml(params.sellerName || "Seller")}, ${escapeHtml(params.buyerName || "A buyer")} has made an offer on your listing.</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;">
              <tr><td style="padding:12px 14px;color:#64748b;font-size:12px;font-weight:700;width:40%;">Listing</td><td style="padding:12px 14px;color:#0f172a;font-size:13px;font-weight:700;">${escapeHtml(params.listingTitle)}</td></tr>
              <tr><td style="padding:12px 14px;border-top:1px solid #bbf7d0;color:#64748b;font-size:12px;font-weight:700;">${offerLabel}</td><td style="padding:12px 14px;border-top:1px solid #bbf7d0;color:#047857;font-size:14px;font-weight:800;">KES ${params.offeredAmount.toLocaleString()}</td></tr>
              ${params.isSwap ? "" : `<tr><td style="padding:12px 14px;border-top:1px solid #bbf7d0;color:#64748b;font-size:12px;font-weight:700;">Asking price</td><td style="padding:12px 14px;border-top:1px solid #bbf7d0;color:#0f172a;font-size:13px;">KES ${params.originalPrice.toLocaleString()} · ${params.discountPercentage}% below asking</td></tr>`}
            </table>
            <p style="margin:18px 0;color:#475569;font-size:13px;line-height:1.6;">Review the offer and accept, decline, or counter from your Seller Hub. Do not share login credentials over email.</p>
            <p style="margin:22px 0;text-align:center;"><a href="${actionUrl}" style="display:inline-block;padding:12px 22px;border-radius:9px;background:#047857;color:#fff;text-decoration:none;font-size:13px;font-weight:800;">Review in Seller Hub</a></p>
          </td></tr>
        </table>
      </td></tr></table>
    </body></html>`;

  return sendTransactionalEmail({
    to: params.sellerEmail,
    subject,
    html,
    text: `${subject}\nHi ${params.sellerName}, ${params.buyerName} submitted ${params.isSwap ? "a swap proposal" : "an offer"} on ${params.listingTitle}. ${offerLabel}: KES ${params.offeredAmount.toLocaleString()}. Review in Seller Hub: ${actionUrl}`,
    idempotencyKey: `seller-offer-${params.offerId}`,
  });
}

/**
 * Dispatches an official invitation email to join eFootball Market.
 */
export async function sendUserInvitationEmail(params: {
  toEmail: string;
  inviterName: string;
  inviteCode: string;
  inviteUrl: string;
  personalMessage?: string;
}) {
  const safeName = escapeEmailHtml(params.inviterName);
  const safeMessage = params.personalMessage ? escapeEmailHtml(params.personalMessage) : "";
  const safeCode = escapeEmailHtml(params.inviteCode);
  const safeUrl = escapeEmailHtml(params.inviteUrl);
  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>You're Invited to eFootball Market</title>
      </head>
      <body style="margin: 0; padding: 0; background-color: #0b1120; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #e2e8f0;">
        <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #0b1120; padding: 40px 16px;">
          <tr>
            <td align="center">
              <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 520px; background-color: #111c33; border: 1px solid #1e293b; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
                <!-- Header -->
                <tr>
                  <td style="padding: 28px 32px; background: linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%); text-align: center;">
                    <h1 style="margin: 0; font-size: 22px; font-weight: 800; color: #ffffff; letter-spacing: 0.5px;">eFootball Market</h1>
                    <p style="margin: 6px 0 0; font-size: 13px; color: #bfdbfe;">Kenya's eFootball Account Marketplace</p>
                  </td>
                </tr>

                <!-- Content -->
                <tr>
                  <td style="padding: 32px 32px 24px;">
                    <h2 style="margin: 0 0 12px; font-size: 18px; font-weight: 700; color: #f8fafc;">You've Been Invited!</h2>
                    <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
                      <strong>${safeName}</strong> has invited you to join eFootballMarket, a marketplace for seller-listed eFootball accounts. Account contents are not pre-audited; buyer protection applies only to eligible orders placed from a published listing and paid through marketplace checkout.
                    </p>

                    ${safeMessage
                        ? `<div style="background-color: #0b1324; border-left: 4px solid #3b82f6; border-radius: 8px; padding: 14px 16px; margin: 20px 0; font-size: 13px; color: #94a3b8; font-style: italic;">
                            "${safeMessage}"
                          </div>`
                        : ""}

                    <!-- Highlights Box -->
                    <div style="background-color: #0b1324; border: 1px solid #1e293b; border-radius: 12px; padding: 18px; margin: 20px 0;">
                      <p style="margin: 0 0 10px; font-size: 13px; font-weight: 700; color: #10b981;">What you get:</p>
                      <p style="margin: 4px 0; font-size: 13px; color: #cbd5e1;">1. Buyer protection for eligible marketplace checkout orders</p>
                      <p style="margin: 4px 0; font-size: 13px; color: #cbd5e1;">2. A policy-defined inspection window for eligible marketplace orders</p>
                      <p style="margin: 4px 0; font-size: 13px; color: #cbd5e1;">3. Konami account-risk and anti-scam guidance</p>
                    </div>
                    <p style="font-size: 12px; line-height: 1.6; color: #fbbf24;">Konami's terms prohibit account sales and transfers except as expressly permitted. Marketplace checks cannot override those restrictions or guarantee access. <a href="https://legal.konami.com/games/efootball/terms/tou/202607/en-us.html" style="color: #fbbf24;">Read Konami's terms</a> before you proceed.</p>

                    <div style="text-align: center; margin: 28px 0 16px;">
                      <a href="${safeUrl}" style="background-color: #22c55e; color: #0b1220; padding: 14px 28px; border-radius: 10px; text-decoration: none; font-weight: 800; font-size: 14px; display: inline-block; box-shadow: 0 4px 14px rgba(34,197,94,0.35);">
                        Accept Invitation &amp; Join Market
                      </a>
                    </div>

                    <p style="margin: 16px 0 0; font-size: 12px; color: #64748b; text-align: center;">
                      Invite code: <strong style="color: #f59e0b;">${safeCode}</strong>
                    </p>
                  </td>
                </tr>

                <!-- Footer -->
                <tr>
                  <td style="padding: 20px 32px; background-color: #0b1324; border-top: 1px solid #1e293b; text-align: center;">
                    <p style="margin: 0; font-size: 11px; color: #64748b;">
                      eFootball Market | Safaricom Till 1572931 | Nairobi, Kenya
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;

  return sendTransactionalEmail({
    to: params.toEmail,
    subject: `${params.inviterName} invited you to eFootball Market Kenya`,
    html,
    text: `${params.inviterName} has invited you to eFootball Market Kenya. Konami's terms prohibit selling or transferring game accounts except as expressly permitted; marketplace checks cannot override them. Read https://legal.konami.com/games/efootball/terms/tou/202607/en-us.html. Join here: ${params.inviteUrl}`,
    idempotencyKey: `invite-${params.inviteCode}`,
  });
}


/**
 * Admin operations alert.
 *
 * Email is the delivery path. It needs one key, has no per-message cost, and
 * lands on a phone instantly via the mail app -- so it is the only path that
 * actually reaches a human.
 *
 * Deliberately plain: a monospace block that survives dark mode, small
 * screens, and text-only clients. Tables and gradients are for customers;
 * an operator needs to read the amount and the order number and move on.
 */
export async function sendAdminAlertEmail(params: {
  toEmail: string;
  subject: string;
  body: string;
  severity?: "info" | "action";
}) {
  const isAction = params.severity === "action";
  const accent = isAction ? "#b91c1c" : "#047857";
  const accentSoft = isAction ? "#fee2e2" : "#d1fae5";
  const escapeHtml = (value: string) =>
    value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  // Admin alert payloads are also used for WhatsApp and contain WhatsApp
  // markdown. Convert that syntax to clean email labels instead of exposing
  // literal asterisks inside a monospace block.
  const lines = params.body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) =>
      line
        .replace(/^\*([^*]+)\*:\s*/, "$1: ")
        .replace(/^\*([^*]+)\*$/, "$1")
    );
  const alertHeading = lines[0] || params.subject;
  const detailLines = lines.slice(1);
  const linkify = (value: string) => {
    const escaped = escapeHtml(value);
    return escaped.replace(/https:\/\/[^\s<]+/g, (url) => {
      const cleanUrl = url.replace(/[),.;]+$/, "");
      const suffix = url.slice(cleanUrl.length);
      return `<a href="${cleanUrl}" style="color:#047857;font-weight:700;text-decoration:underline;word-break:break-all;">${cleanUrl}</a>${suffix}`;
    });
  };
  const detailHtml = detailLines
    .map((line) => {
      const field = line.match(/^([^:]{1,48}):\s*(.*)$/);
      if (field) {
        return `<tr>
          <td style="padding:11px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;font-size:12px;font-weight:700;vertical-align:top;width:34%;">${escapeHtml(field[1])}</td>
          <td style="padding:11px 12px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:13px;line-height:1.55;vertical-align:top;">${linkify(field[2])}</td>
        </tr>`;
      }
      return `<tr><td colspan="2" style="padding:11px 12px;border-bottom:1px solid #e2e8f0;color:#334155;font-size:13px;line-height:1.6;">${linkify(line)}</td></tr>`;
    })
    .join("");
  const plainBody = [alertHeading, ...detailLines].join("\n");

  const html = `
  <!DOCTYPE html>
  <html>
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>${escapeHtml(params.subject)}</title>
    </head>
    <body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f1f5f9;padding:24px 12px;">
        <tr><td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
            <tr>
              <td style="padding:16px 20px;background:${accent};">
                <p style="margin:0;color:#ffffff;font-size:12px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;">${isAction ? "Action required" : "eFootballMarket"} · Admin alert</p>
              </td>
            </tr>
            <tr>
              <td style="padding:22px 20px 8px;">
                <h1 style="margin:0;color:#0f172a;font-size:20px;line-height:1.35;font-weight:800;">${escapeHtml(alertHeading)}</h1>
                <p style="margin:7px 0 0;color:#64748b;font-size:12px;line-height:1.5;">${escapeHtml(params.subject)}</p>
              </td>
            </tr>
            <tr><td style="padding:14px 20px 20px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;background:${accentSoft};">
                ${detailHtml}
              </table>
              <div style="margin-top:18px;padding:13px 14px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;">
                <p style="margin:0;color:#475569;font-size:12px;line-height:1.6;">Sent automatically by eFootballMarket. Reply to this message to reach the notification recipient.</p>
              </div>
            </td></tr>
          </table>
          <p style="margin:12px 0 0;color:#94a3b8;font-size:11px;">efootballmarket.co.ke</p>
        </td></tr>
      </table>
    </body>
  </html>`;

  return sendTransactionalEmail({
    to: params.toEmail,
    subject: `${isAction ? "[ACTION] " : ""}${params.subject}`,
    html,
    text: plainBody,
  });
}

/** Notify a seller of an administrator's listing review decision. */
export async function sendSellerListingReviewEmail(params: {
  sellerEmail: string;
  sellerName: string;
  listingTitle: string;
  listingId: string;
  decision: "approved" | "rejected";
  reason?: string;
  idempotencyKey: string;
}) {
  const escapeHtml = (value: string) =>
    value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const approved = params.decision === "approved";
  const heading = approved ? "Your listing is approved" : "Changes needed before your listing can go live";
  const subject = approved
    ? `Listing approved: ${params.listingTitle}`
    : `Listing update required: ${params.listingTitle}`;
  const actionUrl = approved
    ? `https://www.efootballmarket.co.ke/listings/${encodeURIComponent(params.listingId)}`
    : `https://www.efootballmarket.co.ke/seller/edit-listing/${encodeURIComponent(params.listingId)}`;
  const reasonHtml = params.reason
    ? `<div style="margin:18px 0;padding:14px 16px;border:1px solid #fbbf24;background:#fffbeb;border-radius:10px"><p style="margin:0 0 6px;color:#92400e;font-size:12px;font-weight:800;text-transform:uppercase">Admin review reason</p><p style="margin:0;color:#78350f;font-size:14px;line-height:1.65;white-space:pre-wrap">${escapeHtml(params.reason)}</p></div>`
    : "";
  const nextStep = approved
    ? "Your listing is now visible in the marketplace. You can open it below to review the live page."
    : "Your listing has not been published. Please use the reason above to correct the listing, then resubmit it for review from your Seller Dashboard.";
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden"><tr><td style="padding:18px 22px;background:${approved ? "#047857" : "#92400e"};color:#fff;font-weight:800">eFootballMarket · Listing review</td></tr><tr><td style="padding:24px 22px"><h1 style="margin:0 0 10px;font-size:21px;line-height:1.3">${heading}</h1><p style="margin:0 0 14px;color:#475569;font-size:14px;line-height:1.6">Hi ${escapeHtml(params.sellerName || "Seller")}, your listing <strong>${escapeHtml(params.listingTitle)}</strong> has been reviewed by the eFootballMarket team.</p>${reasonHtml}<p style="margin:14px 0;color:#475569;font-size:14px;line-height:1.6">${nextStep}</p><p style="margin:16px 0 0"><a href="${actionUrl}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:${approved ? "#059669" : "#b45309"};color:#fff;text-decoration:none;font-size:13px;font-weight:800">${approved ? "View live listing" : "Edit listing"}</a></p><p style="margin:24px 0 0;color:#94a3b8;font-size:11px">This review notice was sent automatically by eFootballMarket.</p></td></tr></table></td></tr></table></body></html>`;
  const text = [
    `Hi ${params.sellerName || "Seller"},`,
    `Your listing "${params.listingTitle}" has been ${approved ? "approved and published" : "rejected and not published"}.`,
    params.reason ? `Admin review reason: ${params.reason}` : "",
    nextStep,
    actionUrl,
  ].filter(Boolean).join("\n\n");

  return sendTransactionalEmail({
    to: params.sellerEmail,
    subject,
    html,
    text,
    idempotencyKey: params.idempotencyKey,
  });
}

function escapeEmailHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Alerts a buyer (signed-in saved search or guest drop alert) when a matching
 * squad goes live or drops by >=10% in price.
 */
export async function sendDropAlertMatchEmail(params: {
  toEmail: string;
  reason: "new_listing" | "price_drop" | "favorite_price_drop";
  listingId: string;
  listingTitle: string;
  ovr: number;
  epics: number;
  coins: number;
  platform: string;
  priceKes: number;
  oldPriceKes?: number;
  unsubscribeUrl?: string;
  idempotencyKey: string;
}) {
  const isPriceDrop = params.reason !== "new_listing" && Number(params.oldPriceKes || 0) > params.priceKes;
  const dropPct = isPriceDrop
    ? Math.round(((Number(params.oldPriceKes) - params.priceKes) / Number(params.oldPriceKes)) * 100)
    : 0;

  const subject = isPriceDrop
    ? `Price Drop (-${dropPct}%): ${params.listingTitle} now KES ${params.priceKes.toLocaleString()}`
    : `Squad Drop Alert: ${params.listingTitle} (${params.ovr} OVR) · KES ${params.priceKes.toLocaleString()}`;

  const inspectUrl = `https://www.efootballmarket.co.ke/listings/${encodeURIComponent(params.listingId)}`;
  const checkoutUrl = `https://www.efootballmarket.co.ke/pay/${encodeURIComponent(params.listingId)}`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden">
        <tr><td style="padding:18px 22px;background:#047857;color:#ffffff;font-weight:800;font-size:13px">eFootballMarket · ${isPriceDrop ? "Price Drop Alert" : "Live Squad Alert"}</td></tr>
        <tr><td style="padding:24px 22px">
          <h1 style="margin:0 0 8px;font-size:20px;line-height:1.3">${escapeEmailHtml(params.listingTitle)}</h1>
          <p style="margin:0 0 16px;color:#475569;font-size:14px;line-height:1.55">
            ${isPriceDrop ? `A squad matching your alert just dropped ${dropPct}% from KES ${Number(params.oldPriceKes).toLocaleString()} to <strong>KES ${params.priceKes.toLocaleString()}</strong>.` : `A new squad matching your saved alert just went live with Till 1572931 escrow protection.`}
          </p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px">
            <tr><td style="padding:10px 14px;color:#64748b;font-size:12px;font-weight:700">Team Strength</td><td style="padding:10px 14px;color:#0f172a;font-size:13px;font-weight:800">${params.ovr} OVR · ${escapeEmailHtml(params.platform.toUpperCase())}</td></tr>
            <tr><td style="padding:10px 14px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;font-weight:700">Epics &amp; Coins</td><td style="padding:10px 14px;border-top:1px solid #e2e8f0;color:#0f172a;font-size:13px">${params.epics} Epics · ${params.coins.toLocaleString()} Coins</td></tr>
            <tr><td style="padding:10px 14px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;font-weight:700">Escrow Price</td><td style="padding:10px 14px;border-top:1px solid #e2e8f0;color:#047857;font-size:15px;font-weight:800">KES ${params.priceKes.toLocaleString()} (KES 0 buyer fee)</td></tr>
          </table>
          <p style="margin:20px 0 12px;text-align:center">
            <a href="${inspectUrl}" style="display:inline-block;padding:12px 20px;border-radius:9px;background:#047857;color:#ffffff;text-decoration:none;font-size:13px;font-weight:800;margin-right:8px">Inspect Squad</a>
            <a href="${checkoutUrl}" style="display:inline-block;padding:12px 20px;border-radius:9px;background:#0f172a;color:#ffffff;text-decoration:none;font-size:13px;font-weight:800">M-Pesa Checkout</a>
          </p>
          ${params.unsubscribeUrl ? `<p style="margin:18px 0 0;font-size:11px;color:#94a3b8;text-align:center"><a href="${escapeEmailHtml(params.unsubscribeUrl)}" style="color:#64748b">Unsubscribe from this alert</a></p>` : ""}
        </td></tr>
      </table>
    </td></tr></table>
  </body></html>`;

  return sendTransactionalEmail({
    to: params.toEmail,
    subject,
    html,
    text: `${subject}\n${params.ovr} OVR · ${params.epics} Epics · ${params.coins.toLocaleString()} Coins\nInspect: ${inspectUrl}\nCheckout: ${checkoutUrl}`,
    idempotencyKey: params.idempotencyKey,
  });
}

/**
 * Notifies a buyer via email when a seller accepts or counters their offer.
 */
export async function sendBuyerOfferUpdateEmail(params: {
  buyerEmail: string;
  buyerName: string;
  listingId: string;
  listingTitle: string;
  offerId: string;
  status: "accepted" | "countered";
  amountKes: number;
  sellerNote?: string | null;
}) {
  const isAccepted = params.status === "accepted";
  const checkoutUrl = `https://www.efootballmarket.co.ke/pay/${encodeURIComponent(params.listingId)}?offerId=${encodeURIComponent(params.offerId)}`;
  const subject = isAccepted
    ? `Offer Accepted (KES ${params.amountKes.toLocaleString()}): Complete Checkout for ${params.listingTitle}`
    : `Counter-Offer (KES ${params.amountKes.toLocaleString()}) on ${params.listingTitle}`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden">
        <tr><td style="padding:18px 22px;background:${isAccepted ? "#047857" : "#b45309"};color:#ffffff;font-weight:800;font-size:13px">eFootballMarket · Offer Update</td></tr>
        <tr><td style="padding:24px 22px">
          <h1 style="margin:0 0 8px;font-size:20px;line-height:1.3">${isAccepted ? "Your offer was accepted!" : "Seller proposed a counter price"}</h1>
          <p style="margin:0 0 16px;color:#475569;font-size:14px;line-height:1.55">
            Hi ${escapeEmailHtml(params.buyerName || "Trader")}, ${isAccepted ? `your offer of <strong>KES ${params.amountKes.toLocaleString()}</strong> for <strong>${escapeEmailHtml(params.listingTitle)}</strong> was accepted (valid for 12 hours).` : `the seller countered at <strong>KES ${params.amountKes.toLocaleString()}</strong> for <strong>${escapeEmailHtml(params.listingTitle)}</strong>.`}
          </p>
          ${params.sellerNote ? `<div style="margin:14px 0;padding:12px 14px;background:#f8fafc;border-left:4px solid #047857;border-radius:8px;font-size:13px;color:#334155">Seller note: "${escapeEmailHtml(params.sellerNote)}"</div>` : ""}
          <p style="margin:20px 0;text-align:center">
            <a href="${checkoutUrl}" style="display:inline-block;padding:13px 24px;border-radius:9px;background:#047857;color:#ffffff;text-decoration:none;font-size:14px;font-weight:800">
              ${isAccepted ? `Pay KES ${params.amountKes.toLocaleString()} via M-Pesa` : `Accept KES ${params.amountKes.toLocaleString()} & Pay`}
            </a>
          </p>
        </td></tr>
      </table>
    </td></tr></table>
  </body></html>`;

  return sendTransactionalEmail({
    to: params.buyerEmail,
    subject,
    html,
    text: `${subject}\nProceed to Till 1572931 checkout: ${checkoutUrl}`,
    idempotencyKey: `buyer-offer-${params.offerId}-${params.status}-${params.amountKes}`,
  });
}

/**
 * Alerts the buyer when a seller accepts a squad swap proposal and opens the 2-sided escrow room.
 */
export async function sendSwapEscrowOpenedEmail(params: {
  buyerEmail: string;
  buyerName: string;
  orderId: string;
  orderNumber: string;
  listingTitle: string;
  topUpAmount: number;
}) {
  const roomUrl = `https://www.efootballmarket.co.ke/orders/${encodeURIComponent(params.orderId)}`;
  const subject = `Swap Escrow Room Open (#${params.orderNumber}): ${params.listingTitle}`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden">
        <tr><td style="padding:18px 22px;background:#047857;color:#ffffff;font-weight:800;font-size:13px">eFootballMarket · 2-Sided Swap Escrow</td></tr>
        <tr><td style="padding:24px 22px">
          <h1 style="margin:0 0 8px;font-size:20px;line-height:1.3">Your swap proposal was accepted!</h1>
          <p style="margin:0 0 16px;color:#475569;font-size:14px;line-height:1.55">
            Hi ${escapeEmailHtml(params.buyerName || "Trader")}, the seller opened Swap Escrow Order <strong>#${escapeEmailHtml(params.orderNumber)}</strong> for <strong>${escapeEmailHtml(params.listingTitle)}</strong>. Complete the M-Pesa escrow lock (KES ${params.topUpAmount.toLocaleString()}) so both parties can exchange Konami credentials inside the encrypted Dual Vault.
          </p>
          <p style="margin:20px 0;text-align:center">
            <a href="${roomUrl}" style="display:inline-block;padding:13px 24px;border-radius:9px;background:#047857;color:#ffffff;text-decoration:none;font-size:14px;font-weight:800">Open Swap Escrow Room</a>
          </p>
        </td></tr>
      </table>
    </td></tr></table>
  </body></html>`;

  return sendTransactionalEmail({
    to: params.buyerEmail,
    subject,
    html,
    text: `${subject}\nOpen your 2-Sided Swap Escrow Room: ${roomUrl}`,
    idempotencyKey: `swap-room-${params.orderId}`,
  });
}

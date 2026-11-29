import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const WIDTH = 960;
const HEIGHT = 540;

function esc(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildStepSvg(step, total) {
  const pills = Array.from({ length: total }, (_, idx) => {
    const num = String(idx + 1).padStart(2, "0");
    const active = idx + 1 === step.num;
    const done = idx + 1 < step.num;
    const x = 678 + idx * 50;
    const fill = active ? "#059669" : done ? "#064E3B" : "#162032";
    const stroke = active ? "#34D399" : done ? "#10B981" : "#2E3D56";
    const textFill = active || done ? "#FFFFFF" : "#94A3B8";
    return `
      <rect x="${x}" y="22" width="42" height="24" rx="12" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
      <text x="${x + 21}" y="38" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="11" font-weight="700" fill="${textFill}">${num}</text>
    `;
  }).join("");

  const progressWidth = Math.round((WIDTH * step.num) / total);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#070B11"/>
      <stop offset="55%" stop-color="#0C1420"/>
      <stop offset="100%" stop-color="#061A15"/>
    </linearGradient>
    <linearGradient id="panel" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#101928"/>
      <stop offset="100%" stop-color="#0B111B"/>
    </linearGradient>
  </defs>

  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bg)"/>
  <circle cx="880" cy="480" r="220" fill="#059669" opacity="0.10"/>
  <circle cx="90" cy="90" r="160" fill="#10B981" opacity="0.06"/>

  <!-- Header Bar -->
  <circle cx="48" cy="34" r="14" fill="#059669"/>
  <path d="M42 34 L46 38 L55 29" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="72" y="39" font-family="DejaVu Sans, Arial, sans-serif" font-size="17" font-weight="800" fill="#FFFFFF">eFootballMarket</text>
  <text x="248" y="38" font-family="DejaVu Sans, Arial, sans-serif" font-size="11" font-weight="700" letter-spacing="1.2" fill="#34D399">KONAMI ID ESCROW GUIDE</text>
  ${pills}

  <!-- Step Tag & Title -->
  <text x="36" y="84" font-family="DejaVu Sans, Arial, sans-serif" font-size="12" font-weight="700" letter-spacing="1.2" fill="#34D399">${esc(step.kicker)}</text>
  <text x="36" y="118" font-family="DejaVu Sans, Arial, sans-serif" font-size="26" font-weight="800" fill="#FFFFFF">${esc(step.title)}</text>

  <!-- Main Stage Card -->
  <rect x="36" y="140" width="888" height="304" rx="18" fill="url(#panel)" stroke="#263449" stroke-width="1.5"/>

  <!-- Left Info Column -->
  <rect x="58" y="164" width="218" height="28" rx="14" fill="${step.badgeBg}" stroke="${step.badgeStroke}" stroke-width="1.2"/>
  <text x="167" y="182" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="11" font-weight="700" fill="${step.badgeText}">${esc(step.badge)}</text>

  <text x="58" y="220" font-family="DejaVu Sans, Arial, sans-serif" font-size="18" font-weight="700" fill="#F8FAFC">${esc(step.headline1)}</text>
  <text x="58" y="245" font-family="DejaVu Sans, Arial, sans-serif" font-size="18" font-weight="700" fill="#F8FAFC">${esc(step.headline2)}</text>

  <!-- Bullet Points -->
  <circle cx="66" cy="288" r="5" fill="#10B981"/>
  <text x="82" y="293" font-family="DejaVu Sans, Arial, sans-serif" font-size="13.5" fill="#E2E8F0">${esc(step.bullets[0])}</text>

  <circle cx="66" cy="326" r="5" fill="#10B981"/>
  <text x="82" y="331" font-family="DejaVu Sans, Arial, sans-serif" font-size="13.5" fill="#E2E8F0">${esc(step.bullets[1])}</text>

  <circle cx="66" cy="364" r="5" fill="#10B981"/>
  <text x="82" y="369" font-family="DejaVu Sans, Arial, sans-serif" font-size="13.5" fill="#E2E8F0">${esc(step.bullets[2])}</text>

  <!-- Right Mock Visual Box -->
  <rect x="536" y="164" width="366" height="256" rx="14" fill="#070B11" stroke="${step.boxStroke}" stroke-width="1.8"/>
  <text x="556" y="194" font-family="DejaVu Sans, Arial, sans-serif" font-size="11" font-weight="700" letter-spacing="1" fill="${step.boxTitleColor}">${esc(step.boxLabel)}</text>
  <line x1="556" y1="208" x2="882" y2="208" stroke="#1E293B" stroke-width="1"/>

  <rect x="556" y="224" width="326" height="54" rx="10" fill="${step.row1Bg}" stroke="${step.row1Stroke}" stroke-width="1.2"/>
  <text x="572" y="246" font-family="DejaVu Sans, Arial, sans-serif" font-size="10.5" font-weight="700" fill="#94A3B8">${esc(step.row1Label)}</text>
  <text x="572" y="266" font-family="DejaVu Sans, Arial, sans-serif" font-size="13.5" font-weight="800" fill="${step.row1ValueColor}">${esc(step.row1Value)}</text>

  <rect x="556" y="290" width="326" height="54" rx="10" fill="${step.row2Bg}" stroke="${step.row2Stroke}" stroke-width="1.2"/>
  <text x="572" y="312" font-family="DejaVu Sans, Arial, sans-serif" font-size="10.5" font-weight="700" fill="#94A3B8">${esc(step.row2Label)}</text>
  <text x="572" y="332" font-family="DejaVu Sans, Arial, sans-serif" font-size="13.5" font-weight="800" fill="${step.row2ValueColor}">${esc(step.row2Value)}</text>

  <rect x="556" y="356" width="326" height="46" rx="10" fill="${step.row3Bg}" stroke="${step.row3Stroke}" stroke-width="1.2"/>
  <text x="719" y="384" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="12" font-weight="800" fill="${step.row3ValueColor}">${esc(step.row3Value)}</text>

  <!-- Bottom Caption Pill -->
  <rect x="36" y="462" width="888" height="44" rx="10" fill="#0B111B" stroke="#263449" stroke-width="1.2"/>
  <text x="480" y="489" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="13.5" font-weight="700" fill="#F1F5F9">${esc(step.footer)}</text>

  <!-- Progress Track -->
  <rect x="0" y="534" width="${WIDTH}" height="6" fill="#111827"/>
  <rect x="0" y="534" width="${progressWidth}" height="6" fill="#10B981"/>
</svg>`;
}

const STEPS = [
  {
    num: 1,
    kicker: "STEP 01  |  CHECKOUT PAYMENT HOLD",
    title: "Pay via M-Pesa Till 1572931 (KES 0 Buyer Fee)",
    badge: "FUNDS HELD ON PLATFORM",
    badgeBg: "#064E3B",
    badgeStroke: "#34D399",
    badgeText: "#6EE7B7",
    headline1: "Never send money to a seller's",
    headline2: "personal 07... or 01... line.",
    bullets: [
      "Complete checkout STK Push on /pay/[id]",
      "Safaricom receipt auto-locks the squad",
      "Seller gets 12h handover deadline",
    ],
    boxStroke: "#10B981",
    boxTitleColor: "#34D399",
    boxLabel: "CHECKOUT SETTLEMENT",
    row1Bg: "#0F172A",
    row1Stroke: "#1E293B",
    row1Label: "OFFICIAL BUY GOODS TILL",
    row1Value: "Till 1572931 (KES 0 Fee)",
    row1ValueColor: "#34D399",
    row2Bg: "#0F172A",
    row2Stroke: "#1E293B",
    row2Label: "ESCROW STATUS",
    row2Value: "Locked · Seller Cannot Withdraw",
    row2ValueColor: "#F8FAFC",
    row3Bg: "#064E3B",
    row3Stroke: "#10B981",
    row3Value: "12-Hour Seller Delivery Timer Active",
    row3ValueColor: "#6EE7B7",
    footer: "Step 1: Pay only through checkout into Till 1572931. External social-media deals are not protected.",
  },
  {
    num: 2,
    kicker: "STEP 02  |  ORDER ROOM HANDOVER",
    title: "Reveal Encrypted Logins & Grab Email OTP",
    badge: "AES-256-GCM ENCRYPTED VAULT",
    badgeBg: "#064E3B",
    badgeStroke: "#34D399",
    badgeText: "#6EE7B7",
    headline1: "Your 24-hour check timer starts only",
    headline2: "after the seller submits valid logins.",
    bullets: [
      "Open Order Room & reveal credentials",
      "Start uncut phone screen recording first",
      "Request 6-digit Konami OTP in chat",
    ],
    boxStroke: "#38BDF8",
    boxTitleColor: "#7DD3FC",
    boxLabel: "PRIVATE ORDER VAULT",
    row1Bg: "#0F172A",
    row1Stroke: "#1E293B",
    row1Label: "CREDENTIAL STORAGE",
    row1Value: "AES-256-GCM Vault (Audited)",
    row1ValueColor: "#7DD3FC",
    row2Bg: "#0F172A",
    row2Stroke: "#1E293B",
    row2Label: "INSPECTION CLOCK",
    row2Value: "24h Starts Upon Delivery",
    row2ValueColor: "#F8FAFC",
    row3Bg: "#1E293B",
    row3Stroke: "#38BDF8",
    row3Value: "Keep Screen Recorder ON Before Login",
    row3ValueColor: "#BAE6FD",
    footer: "Step 2: Record Title Screen -> Data Transfer -> Link Data before touching any squad settings.",
  },
  {
    num: 3,
    kicker: "STEP 03  |  CLEAN KONAMI ID CHECK (CRITICAL!)",
    title: "Ensure Google Play & Apple Show 'Not Linked'",
    badge: "MANDATORY IN-GAME CHECK",
    badgeBg: "#7F1D1D",
    badgeStroke: "#F87171",
    badgeText: "#FECACA",
    headline1: "If Google Play or Apple ID says Linked,",
    headline2: "DO NOT confirm — tap Open Dispute!",
    bullets: [
      "Go: Extras -> Support -> Link Data",
      "Confirm ONLY Konami ID is Linked",
      "Check permanent Epics & native Coins",
    ],
    boxStroke: "#F87171",
    boxTitleColor: "#FCA5A5",
    boxLabel: "EXTRAS -> SUPPORT -> LINK DATA",
    row1Bg: "#1F1215",
    row1Stroke: "#EF4444",
    row1Label: "DANGER — RECALL RISK!",
    row1Value: "Google Play / Apple: Linked",
    row1ValueColor: "#FCA5A5",
    row2Bg: "#082F22",
    row2Stroke: "#10B981",
    row2Label: "CLEAN KONAMI ID (SAFE)",
    row2Value: "Google Play & Apple: Not Linked",
    row2ValueColor: "#6EE7B7",
    row3Bg: "#7F1D1D",
    row3Stroke: "#EF4444",
    row3Value: "If Linked -> Tap Open Dispute Immediately",
    row3ValueColor: "#FEE2E2",
    footer: "Step 3: Only Konami ID may be linked. Hidden Google Play / Game Center links allow post-sale recovery.",
  },
  {
    num: 4,
    kicker: "STEP 04  |  SECURE OWNERSHIP AT MY.KONAMI.NET",
    title: "Rebind Email, Password & 2FA Before Release",
    badge: "TRANSFER OWNERSHIP FIRST",
    badgeBg: "#064E3B",
    badgeStroke: "#34D399",
    badgeText: "#6EE7B7",
    headline1: "Move the Konami ID to your own email",
    headline2: "and lock 2FA before releasing funds.",
    bullets: [
      "Sign in at my.konami.net with Order logins",
      "Ask seller for email-change OTP in chat",
      "Change password & enable 2-Step Auth",
    ],
    boxStroke: "#10B981",
    boxTitleColor: "#34D399",
    boxLabel: "MY.KONAMI.NET REBINDING",
    row1Bg: "#0F172A",
    row1Stroke: "#1E293B",
    row1Label: "STEP A — EMAIL SWAP",
    row1Value: "Bind Your Personal Email + OTP",
    row1ValueColor: "#6EE7B7",
    row2Bg: "#0F172A",
    row2Stroke: "#1E293B",
    row2Label: "STEP B — ACCOUNT LOCK",
    row2Value: "New Password + Enable 2FA",
    row2ValueColor: "#F8FAFC",
    row3Bg: "#064E3B",
    row3Stroke: "#10B981",
    row3Value: "Save Konami Confirmation Emails",
    row3ValueColor: "#6EE7B7",
    footer: "Step 4: Complete email change and 2FA at my.konami.net before pressing Confirm & Release.",
  },
  {
    num: 5,
    kicker: "STEP 05  |  CONFIRM & 7-DAY RECOVERY HOLD",
    title: "80% Credited on Confirm · 20% Held for 7 Days",
    badge: "ANTI-RECOVERY PROTECTION",
    badgeBg: "#064E3B",
    badgeStroke: "#34D399",
    badgeText: "#6EE7B7",
    headline1: "A 20% recovery reserve stays frozen",
    headline2: "for 7 full days after you confirm.",
    bullets: [
      "Tap Confirm & Release after full rebind",
      "Seller gets 80% immediately (-5% fee)",
      "Report recovery within 7d to freeze 20%",
    ],
    boxStroke: "#10B981",
    boxTitleColor: "#34D399",
    boxLabel: "80 / 20 PAYOUT SPLIT",
    row1Bg: "#0F172A",
    row1Stroke: "#1E293B",
    row1Label: "ON CONFIRM (DAY 0)",
    row1Value: "80% Credited to Seller Balance",
    row1ValueColor: "#6EE7B7",
    row2Bg: "#1F1909",
    row2Stroke: "#F59E0B",
    row2Label: "HELD RESERVE (DAYS 1–7)",
    row2Value: "20% Frozen Until Day 7 Passes",
    row2ValueColor: "#FDE68A",
    row3Bg: "#064E3B",
    row3Stroke: "#10B981",
    row3Value: "Day 7 Clean -> Remaining 20% Releases",
    row3ValueColor: "#6EE7B7",
    footer: "Step 5: Spot a recovery inside 7 days? Tap 'Account Recovered?' in your Order Room to freeze the 20% hold.",
  },
];

async function main() {
  const frameBuffers = [];
  for (const step of STEPS) {
    const svg = buildStepSvg(step, STEPS.length);
    const png = await sharp(Buffer.from(svg))
      .resize(WIDTH, HEIGHT)
      .png()
      .toBuffer();
    frameBuffers.push(png);
  }

  const totalHeight = HEIGHT * frameBuffers.length;
  const stacked = await sharp({
    create: {
      width: WIDTH,
      height: totalHeight,
      channels: 4,
      background: { r: 7, g: 11, b: 17, alpha: 1 },
    },
  })
    .composite(
      frameBuffers.map((buf, idx) => ({
        input: buf,
        top: idx * HEIGHT,
        left: 0,
      }))
    )
    .raw()
    .toBuffer({ resolveWithObject: true });

  const webpBuffer = await sharp(stacked.data, {
    raw: {
      width: WIDTH,
      height: totalHeight,
      channels: 4,
      pageHeight: HEIGHT,
    },
  })
    .webp({
      delay: [2800, 2800, 3500, 2800, 2800],
      loop: 0,
      quality: 84,
      effort: 4,
    })
    .toBuffer();

  const outPath = path.resolve(process.cwd(), "public/videos/konami-id-escrow-guide.webp");
  fs.writeFileSync(outPath, webpBuffer);
  const meta = await sharp(webpBuffer, { animated: true }).metadata();
  console.log("Generated:", outPath, {
    bytes: webpBuffer.length,
    pages: meta.pages,
    pageHeight: meta.pageHeight,
    delay: meta.delay,
    loop: meta.loop,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const outDir = path.join(root, ".tmp-test-build");

try {
  fs.rmSync(outDir, { recursive: true, force: true });

  const tsconfig = {
    compilerOptions: {
      target: "ES2022",
      lib: ["dom", "dom.iterable", "esnext"],
      module: "CommonJS",
      moduleResolution: "Node",
      esModuleInterop: true,
      strict: true,
      skipLibCheck: true,
      resolveJsonModule: true,
      baseUrl: root,
      paths: {
        "@/*": ["src/*"],
      },
      outDir,
      rootDir: root,
    },
    include: [`${root.replace(/\\/g, "/")}/tests/**/*.ts`],
  };

  fs.mkdirSync(outDir, { recursive: true });
  const tempConfigPath = path.join(outDir, "tsconfig.test.json");
  fs.writeFileSync(tempConfigPath, JSON.stringify(tsconfig, null, 2));

  const tscEntrypoint = path.join(root, "node_modules", "typescript", "bin", "tsc");
  execFileSync(process.execPath, [tscEntrypoint, "-p", tempConfigPath], { stdio: "inherit" });

  const aliasHookPath = path.join(outDir, "alias-hook.cjs");
  fs.writeFileSync(
    aliasHookPath,
    `const Module = require("node:module");
const path = require("node:path");
const compiledSrc = ${JSON.stringify(path.join(outDir, "src"))};
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith("@/")) {
    request = path.join(compiledSrc, request.slice(2));
  }
  return origResolve.call(this, request, parent, isMain, options);
};
`
  );

  const testFiles = ["security.test.js", "safety-workflows.test.js", "fraud-lookup-route.test.js", "invitation-route.test.js", "admin-orders-route.test.js", "admin-payments-route.test.js", "admin-callback-inbox.test.js", "admin-listing-payment-history.test.js", "listing-evidence-migration.test.js", "listing-clearance-v3.test.js", "listing-clearance-v2-reopen.test.js", "recall-reserve-routes.test.js", "dispute-resolution-safety.test.js", "sitemap-integrity.test.js", "migration-integrity.test.js", "cron-safety-migration.test.js", "cron-safety-routes.test.js", "unpaid-cancel-routes.test.js", "site-copy-and-stats.test.js", "platform-settings-safety.test.js", "delivery-safety.test.js", "manual-checkout-safety.test.js", "payment-initiation-safety.test.js", "payment-retry-deadlock.test.js", "order-listing-embed.test.js", "checkout-retry-safety.test.js", "payment-status-safety.test.js", "payout-safety-routes.test.js", "tournament-payment-safety.test.js", "callback-inbox-migration.test.js", "tournament-intent-reservation.test.js", "tournament-v3-activation.test.js", "tournament-stk-v3-route.test.js", "notifications.test.js", "notifications-privacy.test.js"]
    .map((name) => path.join(outDir, "tests", name));
  const result = spawnSync(
    process.execPath,
    ["--require", aliasHookPath, "--test", ...testFiles],
    { stdio: "inherit" }
  );

  process.exitCode = result.status ?? 1;
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

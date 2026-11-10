import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

// Next/Vite can load checkout-local files even when process.env is scrubbed.
// Run the baseline in a clean checkout instead of changing the user's files.
export function assertIsolatedCheckout(root) {
  const activeFiles = readdirSync(root).filter((name) => {
    const normalized = name.toLowerCase();
    return (/^\.env(?:\.|$)/.test(normalized) && normalized !== ".env.example") || /^\.dev\.vars(?:\.|$)/.test(normalized);
  });
  if (activeFiles.length) {
    throw new Error(`Baseline requires an env-file-free checkout. Found: ${activeFiles.join(", ")}. Use a separate checkout; do not delete your configuration.`);
  }
  if (existsSync(path.join(root, ".sites-runtime/execution-profile.json"))) {
    throw new Error("Baseline requires a clean portable checkout without a local execution profile.");
  }
}

export function baselineEnvironment(source = process.env) {
  const allowed = /^(PATH|PATHEXT|SystemRoot|WINDIR|ComSpec|TEMP|TMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|PROGRAMDATA|ProgramFiles|ProgramFiles\(x86\)|SystemDrive|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|LANG|LC_ALL|TERM|CI)$/i;
  const env = Object.fromEntries(Object.entries(source).filter(([key]) => allowed.test(key)));
  return {
    ...env,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    WRANGLER_SEND_METRICS: "false",
    WRANGLER_WRITE_LOGS: "false",
    CLOUDFLARE_CF_FETCH_ENABLED: "false",
    TENCENT_SOE_POC_ENABLED: "0",
    ECLIPSAY_BASELINE_OFFLINE: "1",
  };
}

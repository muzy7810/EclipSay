import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baselineEnvironment } from "./baseline/environment.mjs";
import { terminateOwnedProcess } from "./baseline/processes.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const port = process.argv[2] ?? "3027";
assert.ok(process.argv.length <= 3 && /^[0-9]{4,5}$/.test(port) && +port >= 1024 && +port <= 65535);
const settings = JSON.parse(readFileSync(path.join(root, "artifacts/local-env/auth.json"), "utf8"));
assert.equal(settings.CLOUDBASE_ENV_ID, "fresh-bird-d9gul4kvh7a8b733f");
assert.match(settings.ECLIPSAY_AUTH_COOKIE_SECRET, /^[a-f0-9]{64}$/);
const child = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", port], {
  cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  env: { ...baselineEnvironment(), NODE_ENV: "development", CLOUDBASE_ENV_ID: settings.CLOUDBASE_ENV_ID, CLOUDBASE_PUBLISHABLE_KEY: settings.CLOUDBASE_PUBLISHABLE_KEY, ECLIPSAY_AUTH_COOKIE_SECRET: settings.ECLIPSAY_AUTH_COOKIE_SECRET, ECLIPSAY_APP_ORIGIN: `http://127.0.0.1:${port}` },
});
child.stdout.pipe(process.stdout);child.stderr.pipe(process.stderr);
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, async () => { await terminateOwnedProcess(child);process.exit(); });
child.once("exit", (code) => { process.exitCode = code ?? 1; });
console.log(`Account-only local preview: http://127.0.0.1:${port}/account`);

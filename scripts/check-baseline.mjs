import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertIsolatedCheckout, baselineEnvironment } from "./baseline/environment.mjs";
import { terminateOwnedProcess } from "./baseline/processes.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
process.chdir(root);
assertIsolatedCheckout(root);
if (process.argv.length > 2) throw new Error("Baseline takes no flags: all checks are required.");
const env = baselineEnvironment();
const git = (...args) => {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true });
  if (result.status !== 0) throw new Error("Baseline requires an available Git checkout.");
  return result.stdout.trim();
};
function sourceSnapshot() {
  const names = git("ls-files", "--cached", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean).sort();
  const files = names.map((name) => ({ path: name, sha256: createHash("sha256").update(readFileSync(name)).digest("hex") }));
  return { sha256: createHash("sha256").update(JSON.stringify(files)).digest("hex"), files };
}
const startedAt = new Date().toISOString();
const reportDirectory = path.join("artifacts", "g0", startedAt.replaceAll(/[:.]/g, "-"));
mkdirSync(reportDirectory, { recursive: true });
const source = sourceSnapshot();
const report = {
  schemaVersion: 1, startedAt, commit: git("rev-parse", "HEAD"), branch: git("branch", "--show-current"),
  dirty: Boolean(git("status", "--porcelain")), node: process.version, platform: process.platform,
  sourceDigest: source.sha256, network: "loopback only", credentials: "not inherited; env files refused",
  paidCalls: 0, steps: [],
  boundary: "Deterministic simulated-provider and local-build checks; not real microphone, production deployment or AI quality calibration.",
};
writeFileSync(path.join(reportDirectory, "source-manifest.json"), JSON.stringify(source, null, 2) + "\n");
const offlineScripts = [
  "check-baseline-isolation", "check-phase1-single-turn", "check-phase4-retry", "check-framework-library",
  "check-question-types", "check-stage2-questions", "check-scoring-validation", "check-delivery-metrics",
  "check-training-lifecycle", "check-release-adversarial", "check-soe-parallel", "check-account-controls",
];
const steps = [
  { id: "route-types", args: ["node_modules/next/dist/bin/next", "typegen"] },
  { id: "types", args: ["node_modules/typescript/bin/tsc", "--noEmit"] },
  { id: "lint", args: ["node_modules/eslint/bin/eslint.js", ".", "--ignore-pattern", "dist", "--ignore-pattern", ".next"] },
  ...offlineScripts.map((id) => ({ id, args: [`scripts/${id}.mjs`] })),
  { id: "next-build", args: ["node_modules/next/dist/bin/next", "build"] },
  { id: "local-http", args: ["scripts/check-local-http.mjs"], dependency: "next-build" },
  { id: "portable-build", args: ["scripts/run-framework.mjs", "build"] },
];
let activeChild;
let interrupted;
let cleanupError;
const signalHandlers = new Map(["SIGINT", "SIGTERM"].map((signal) => [signal, () => {
  interrupted = signal;
  if (activeChild) void terminateOwnedProcess(activeChild, { group: true }).catch((error) => { cleanupError = error.message; });
}]));
for (const [signal, handler] of signalHandlers) process.once(signal, handler);
for (const step of steps) {
  if (interrupted) break;
  if (step.dependency && !report.steps.find((item) => item.id === step.dependency)?.passed) {
    report.steps.push({ id: step.id, passed: false, skipped: true, reason: `Required step ${step.dependency} failed` });
    continue;
  }
  const started = Date.now();
  console.log(`[baseline] START ${step.id}`);
  const logFile = path.join(reportDirectory, `${step.id}.log`);
  const commandArgs = ["--import", new URL("./baseline/offline-network.mjs", import.meta.url).href, ...step.args];
  let output = "";
  const child = spawn(process.execPath, commandArgs, { cwd: root, env, windowsHide: true, detached: process.platform !== "win32" });
  activeChild = child;
  let timedOut = false;
  let cleanup;
  const timer = setTimeout(() => {
    timedOut = true;
    cleanup = terminateOwnedProcess(child, { group: true }).catch((error) => { cleanupError = error.message; });
  }, 180000);
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  const result = await new Promise((resolve) => {
    let error;
    child.on("error", (caught) => { error = caught.message; });
    child.on("close", (code, signal) => resolve({ code, signal, ...(error ? { error } : {}) }));
  });
  clearTimeout(timer);
  if (cleanup) await cleanup;
  activeChild = undefined;
  writeFileSync(logFile, output);
  const passed = result.code === 0 && !result.signal && !result.error && !timedOut && !cleanupError;
  report.steps.push({ id: step.id, passed, timedOut, durationMs: Date.now() - started, logFile, ...result });
  console.log(`[baseline] ${passed ? "PASS" : "FAIL"} ${step.id}`);
  if (!passed) console.error(output.slice(-4000));
}
report.sourceUnchanged = sourceSnapshot().sha256 === source.sha256;
for (const [signal, handler] of signalHandlers) process.removeListener(signal, handler);
report.interrupted = interrupted ?? null;
report.cleanupError = cleanupError ?? null;
report.passed = !interrupted && !cleanupError && report.sourceUnchanged && report.steps.length === steps.length && report.steps.every((step) => step.passed);
report.finishedAt = new Date().toISOString();
writeFileSync(path.join(reportDirectory, "report.json"), JSON.stringify(report, null, 2) + "\n");
writeFileSync("artifacts/g0/latest.json", JSON.stringify({ ...report, reportDirectory }, null, 2) + "\n");
console.log(JSON.stringify({ passed: report.passed, steps: report.steps.length, sourceUnchanged: report.sourceUnchanged, reportDirectory }));
process.exitCode = report.passed ? 0 : 1;

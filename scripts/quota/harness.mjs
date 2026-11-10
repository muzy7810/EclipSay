import assert from "node:assert/strict";
import { spawnSync, fork } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { root } from "../data/cloud.mjs";
import { baselineEnvironment } from "../baseline/environment.mjs";
import { terminateOwnedProcess } from "../baseline/processes.mjs";

export function sourceSnapshot() {
  const listed = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8", windowsHide: true });
  assert.equal(listed.status, 0);
  const files = listed.stdout.split("\0").filter(Boolean).sort().map(name => ({ path: name, sha256: createHash("sha256").update(readFileSync(path.join(root, name))).digest("hex") }));
  return { sha256: createHash("sha256").update(JSON.stringify(files)).digest("hex"), files };
}
export function reportBase(boundary) {
  return { generatedAt: new Date().toISOString(), commit: spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim(),
    dirty: Boolean(spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim()), passed: false, checks: [], paidProviderCalls: 0, emailsSent: 0, builds: 0, boundary };
}
export function saveReport(name, report) {
  const folder = path.join(root, "artifacts/g1-quota");mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, name + ".json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
}
export async function startWorker(runtime) {
  const child = fork(path.join(root, "scripts/quota/worker.mjs"), [], { cwd: root, env: { ...baselineEnvironment(), ...runtime, ECLIPSAY_QUOTA_TEST_WORKER: "1" }, silent: true, windowsHide: true });
  const pending = new Map();let next = 0, logs = "";
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Quota worker did not initialize")), 20000);
    child.once("error", () => { clearTimeout(timer);reject(new Error("Quota worker spawn failed")); });
    child.on("message", message => {
      if (message.ready) { clearTimeout(timer);resolve(); }
      if (pending.has(message.id)) { const entry = pending.get(message.id);pending.delete(message.id);clearTimeout(entry.timer);entry.resolve(message); }
    });
    child.once("exit", () => { clearTimeout(timer);reject(new Error("Quota worker exited"));for (const entry of pending.values()) { clearTimeout(entry.timer);entry.reject(new Error("Quota worker exited during operation")); }pending.clear(); });
  });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { logs = (logs + chunk).slice(-64000); });
  const stop = () => terminateOwnedProcess(child);
  try { await ready; } catch (error) { await stop();throw error; }
  return { child, stop, logs: () => logs, call: (operation, parameters) => new Promise((resolve, reject) => {
    const id = String(++next), timer = setTimeout(() => { pending.delete(id);reject(new Error("Quota worker timeout; write outcome unknown")); }, 30000);
    pending.set(id, { resolve, reject, timer });
    child.send({ id, operation, parameters }, error => { if (error && pending.has(id)) { pending.delete(id);clearTimeout(timer);reject(new Error("Quota worker IPC failed")); } });
  }) };
}

import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import net from "node:net";
import { existsSync, mkdirSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { baselineEnvironment, assertIsolatedCheckout } from "./baseline/environment.mjs";
import "./baseline/offline-network.mjs";
import { terminateOwnedProcess } from "./baseline/processes.mjs";

const env = baselineEnvironment({
  PATH: process.env.PATH,
  DEEPSEEK_API_KEY: "must-not-propagate",
  DATABASE_URL: "must-not-propagate",
  NODE_OPTIONS: "--require untrusted",
  HTTPS_PROXY: "must-not-propagate",
});
assert.equal(env.DEEPSEEK_API_KEY, undefined);
assert.equal(env.DATABASE_URL, undefined);
assert.equal(env.NODE_OPTIONS, undefined);
assert.equal(env.HTTPS_PROXY, undefined);
assert.equal(env.TENCENT_SOE_POC_ENABLED, "0");
assert.equal(env.PATH, process.env.PATH);

const fixture = mkdtempSync(path.join(tmpdir(), "eclipsay-baseline-"));
const activeFileNames = [".env.local", ".ENV.local", ".ENV.LOCAL", ".env.production", ".dev.vars", ".DEV.VARS"];
try {
  writeFileSync(path.join(fixture, ".env.example"), "DEEPSEEK_API_KEY=\n");
  assertIsolatedCheckout(fixture);
  for (const name of activeFileNames) {
    writeFileSync(path.join(fixture, name), "DEEPSEEK_API_KEY=test-only\n");
    assert.throws(() => assertIsolatedCheckout(fixture), /env-file-free/, name);
    unlinkSync(path.join(fixture, name));
  }
  mkdirSync(path.join(fixture, ".sites-runtime"));
  writeFileSync(path.join(fixture, ".sites-runtime/execution-profile.json"), "{}");
  assert.throws(() => assertIsolatedCheckout(fixture), /portable checkout/);
} finally {
  for (const name of [".env.example", ...activeFileNames, ".sites-runtime/execution-profile.json"]) {
    const file = path.join(fixture, name);
    if (existsSync(file)) unlinkSync(file);
  }
  if (existsSync(path.join(fixture, ".sites-runtime"))) rmdirSync(path.join(fixture, ".sites-runtime"));
  rmdirSync(fixture);
}

await assert.rejects(fetch("https://api.deepseek.com/"), { code: "ECLIPSAY_OFFLINE_NETWORK" });
const socket = new net.Socket();
try {
  assert.throws(() => socket.connect({ host: "192.0.2.1", port: 443 }), { code: "ECLIPSAY_OFFLINE_NETWORK" });
  assert.throws(() => socket.connect("443", "192.0.2.1"), { code: "ECLIPSAY_OFFLINE_NETWORK" });
  assert.throws(() => socket.connect(["443", "192.0.2.1"]), { code: "ECLIPSAY_OFFLINE_NETWORK" });
} finally {
  socket.destroy();
}
assert.throws(() => new WebSocket("wss://example.com/"), { code: "ECLIPSAY_OFFLINE_NETWORK" });

const server = createServer((_req, res) => res.end("local-only"));
try {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  assert.equal(await (await fetch(`http://127.0.0.1:${server.address().port}`)).text(), "local-only");
} finally {
  await new Promise((resolve) => server.close(resolve));
}

// Exercise the timeout-cleanup path using only this test's own process tree.
const grandchildCode = `process.on('SIGTERM',()=>{});require('node:http').createServer((q,s)=>s.end('test-only')).listen(0,'127.0.0.1',function(){console.log(this.address().port)})`;
const parentCode = `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchildCode)}], {stdio:['ignore',process.stdout,process.stderr]});setInterval(()=>{},1000)`;
const child = spawn(process.execPath, ["-e", parentCode], {
  env: baselineEnvironment(), stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  detached: process.platform !== "win32",
});
try {
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Process-cleanup fixture did not start")), 5000);
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.stdout.once("data", (data) => { clearTimeout(timer); resolve(Number(String(data).trim())); });
  });
  assert.ok(Number.isInteger(port) && port > 0);
  assert.equal((await fetch(`http://127.0.0.1:${port}`)).status, 200);
  await terminateOwnedProcess(child, { group: true });
  await assert.rejects(fetch(`http://127.0.0.1:${port}`, { signal: AbortSignal.timeout(1000) }));
} finally {
  await terminateOwnedProcess(child, { group: true });
}

// Check Linux leader-exited semantics on every host without signalling a real
// process: this child replaces process.kill before loading the helper.
const linuxSimulation = spawnSync(process.execPath, ["--input-type=module", "-e", `
  import assert from 'node:assert/strict';
  Object.defineProperty(process, 'platform', {value:'linux'});
  const calls=[];
  process.kill=(pid,signal)=>{calls.push([pid,signal]);return true;};
  const {terminateOwnedProcess}=await import(${JSON.stringify(new URL("./baseline/processes.mjs", import.meta.url).href)});
  await terminateOwnedProcess({pid:12345,exitCode:0,signalCode:null},{group:true});
  assert.deepEqual(calls,[[-12345,'SIGTERM'],[-12345,0],[-12345,'SIGKILL']]);
`], { env: baselineEnvironment(), encoding: "utf8", timeout: 5000, windowsHide: true });
assert.equal(linuxSimulation.status, 0, linuxSimulation.stderr);
console.log("[baseline isolation] PASS: secret filtering, env-file refusal, external fetch/socket/WebSocket blocking, loopback HTTP, owned-process-tree cleanup and simulated Linux leader-exited cleanup");

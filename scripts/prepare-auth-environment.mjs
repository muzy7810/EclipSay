import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, createHash, createHmac } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
assert.equal(process.argv.length, 2, "No target or SQL overrides accepted.");
const envId = "fresh-bird-d9gul4kvh7a8b733f";
const directory = path.join(root, "artifacts/local-env");
const settingsFile = path.join(directory, "auth.json");
function cli(args) {
  const r = spawnSync(process.execPath, [path.join(root, "node_modules/@cloudbase/cli/bin/tcb"), ...args, "--env-id", envId, "--region", "ap-shanghai", "--json", "--yes"], { cwd: root, env: { ...process.env, TCB_NO_BROWSER: "true", TCB_IS_INTL: "false" }, encoding: "utf8", windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
  assert.ok(!r.error && r.status === 0, "CloudBase setup request failed; raw output withheld.");
  const result = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"), r.stdout.lastIndexOf("}") + 1));
  assert.ok(result.data && !result.error && !result.data.Error);return result.data;
}
const detail = cli(["env", "detail"]);assert.equal(detail.EnvId, envId);assert.equal(detail.Region, "ap-shanghai");assert.equal(detail.EnvStatus, "NORMAL");
const billing = cli(["env", "list", "--limit", "100"]).find((entry) => entry.EnvId === envId);
assert.equal(billing.PackageId, "baas_trial");assert.equal(billing.IsAutoRenew, false);assert.equal(billing.EnableOverrun, false);
mkdirSync(directory, { recursive: true });
let settings;
if (existsSync(settingsFile)) {
  settings = JSON.parse(readFileSync(settingsFile, "utf8"));
  assert.equal(settings.CLOUDBASE_ENV_ID, envId);assert.match(settings.ECLIPSAY_AUTH_COOKIE_SECRET, /^[a-f0-9]{64}$/);
} else {
  const recoveryFile = path.join(directory, "publish-key-response.json");
  let key;
  if (existsSync(recoveryFile)) key = JSON.parse(readFileSync(recoveryFile, "utf8")).data;
  else {
    const keys = cli(["env", "apikey", "list"]).Data ?? [];
    key = keys.find((entry) => entry.Name === "eclipsay-auth-publish");
    if (!key) key = cli(["env", "apikey", "create", "eclipsay-auth-publish", "--type", "publish_key"]);
  }
  assert.ok(typeof key.ApiKey === "string", "Existing publish key could not be read; do not silently create duplicates.");
  const claims = JSON.parse(Buffer.from(key.ApiKey.split(".")[1], "base64url").toString("utf8"));
  assert.equal(claims.role, "anon", "Only a publishable anon key is permitted; never a service/admin key.");
  settings = { CLOUDBASE_ENV_ID: envId, CLOUDBASE_PUBLISHABLE_KEY: key.ApiKey, ECLIPSAY_AUTH_COOKIE_SECRET: randomBytes(32).toString("hex"), publishKeyId: key.KeyId };
  writeFileSync(settingsFile, JSON.stringify(settings, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  if (existsSync(recoveryFile)) unlinkSync(recoveryFile);
}
assert.equal(JSON.parse(Buffer.from(settings.CLOUDBASE_PUBLISHABLE_KEY.split(".")[1], "base64url").toString("utf8")).role, "anon", "Runtime configuration must use an anon publish key.");
const migration = readFileSync(path.join(root, "infra/migrations/001_auth_sessions.sql"), "utf8");
cli(["db", "execute", "--sql", migration]);
const recoveryCapability = createHmac("sha256", Buffer.from(settings.ECLIPSAY_AUTH_COOKIE_SECRET, "hex")).update("eclipsay-recovery-capability-v1").digest("hex");
const gateHash = createHash("sha256").update(recoveryCapability).digest("hex");
// Only a hash of the limited recovery capability is provisioned. Neither the
// cookie encryption key nor the capability itself is sent to the database.
cli(["db", "execute", "--sql", `INSERT INTO eclipsay_auth_private.recovery_gate(singleton,cap_hash) VALUES (true,'${gateHash}') ON CONFLICT(singleton) DO UPDATE SET cap_hash=EXCLUDED.cap_hash`]);
const response = await fetch(`https://${envId}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/eclipsay_auth_epoch`, {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.CLOUDBASE_PUBLISHABLE_KEY}` }, body: "{}", signal: AbortSignal.timeout(15000),
});
const result = await response.json();assert.ok(response.ok && Number.isSafeInteger(result.generation));
const report = { generatedAt: new Date().toISOString(), passed: true, envId, region: "ap-shanghai", publishKeyRole: "anon", publishKeyId: settings.publishKeyId, migrationSha256: createHash("sha256").update(migration).digest("hex"), epochRpcAvailable: true, privateSettings: "artifacts/local-env/auth.json", boundary: "Auth-session infrastructure only; no business data, admin runtime key, mail sending or paid package changes." };
mkdirSync(path.join(root, "artifacts/g1"), { recursive: true });writeFileSync(path.join(root, "artifacts/g1/auth-environment.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));

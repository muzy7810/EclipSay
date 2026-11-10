import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Live, read-only environment preflight. Deliberately separate from offline CI.
const root = fileURLToPath(new URL("../", import.meta.url));
const target = JSON.parse(readFileSync(path.join(root, "cloudbaserc.json"), "utf8"));
assert.equal(target.envId, "fresh-bird-d9gul4kvh7a8b733f", "Only the authorized EclipSay test environment is supported.");
assert.equal(target.region, "ap-shanghai");
assert.equal(process.argv.length, 2, "This check accepts no overrides or arbitrary SQL.");
function git(args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true, timeout: 10000 });
  assert.equal(result.status, 0, "A Git checkout is required to bind environment evidence to a revision.");
  return result.stdout.trim();
}
const report = {
  generatedAt: new Date().toISOString(),
  gitCommit: git(["rev-parse", "HEAD"]), dirty: Boolean(git(["status", "--porcelain"])),
  passed: false, envId: target.envId, region: target.region,
  checks: [], limitations: [
    "Free trial rejected CreateAuthDomain for localhost/127.0.0.1 (OperationDenied.FreePackageDenied). Use the documented server-side HTTP auth path; no browser origin spoofing or package upgrade.",
    "G0 confirms infrastructure and configuration only. Real signup/login/logout/refresh, email receipt and account recovery, user isolation and product integration must pass G1.",
    "Local PostgreSQL 16 differs from cloud PostgreSQL 17; local SQL success never substitutes for cloud migration/RLS verification.",
  ],
};
function cli(args) {
  const result = spawnSync(process.execPath, [
    path.join(root, "node_modules/@cloudbase/cli/bin/tcb"), ...args,
    "--env-id", target.envId, "--region", target.region, "--json", "--yes",
  ], {
    cwd: root, encoding: "utf8", timeout: 45000, windowsHide: true,
    env: { ...process.env, TCB_NO_BROWSER: "true", TCB_IS_INTL: "false" },
    maxBuffer: 4 * 1024 * 1024,
  });
  // Never forward raw auth/provider output or stderr: it can contain credentials.
  assert.ok(!result.error && result.status === 0, `CloudBase ${args.slice(0, 2).join(" ")} failed; check CLI authorization and the specified test environment.`);
  const stdout = result.stdout;
  let parsed;
  try { parsed = JSON.parse(stdout.slice(stdout.indexOf("{"), stdout.lastIndexOf("}") + 1)); }
  catch { throw new Error("CloudBase CLI returned an unrecognized response; raw output was withheld."); }
  assert.ok(!parsed.error && !parsed.data?.Error, "CloudBase returned an API error; raw output was withheld.");
  assert.ok(parsed.data !== undefined, "Missing CloudBase response data.");
  return parsed.data;
}
function passed(name) { report.checks.push({ name, passed: true }); }
try {
  const detail = cli(["env", "detail"]);
  assert.equal(detail.EnvId, target.envId);
  assert.equal(detail.Region, target.region);
  assert.equal(detail.EnvStatus, "NORMAL");
  assert.ok(detail.PostgreSQL?.some((db) => db.Region === target.region && db.Status === 0));
  report.environment = { status: detail.EnvStatus, postgresRegion: target.region };
  passed("Authorized Shanghai environment is running with PostgreSQL");

  const environments = cli(["env", "list", "--limit", "100"]);
  const billing = environments.find((env) => env.EnvId === target.envId);
  assert.ok(billing, "Target environment was not found; no other environment is accepted.");
  assert.equal(billing.PackageId, "baas_trial");
  assert.equal(billing.IsAutoRenew, false);
  assert.equal(billing.EnableOverrun, false);
  assert.equal(billing.UsageStatus, "normal");
  assert.ok(Date.parse(billing.ExpireTime.replace(" ", "T") + "+08:00") > Date.now());
  report.billing = {
    packageId: billing.PackageId, autoRenew: billing.IsAutoRenew,
    overrunEnabled: billing.EnableOverrun, usageStatus: billing.UsageStatus,
    expiresAtShanghai: billing.ExpireTime,
  };
  passed("Trial is active with automatic renewal and overrun disabled");

  const sql = "SELECT 1 AS probe, current_database() AS database_name, version() AS database_version, to_regnamespace('auth') AS auth_schema, to_regclass('auth.users') AS auth_users, to_regprocedure('auth.uid()') AS auth_uid";
  const result = cli(["db", "execute", "--sql", sql]);
  const row = typeof result.Rows?.[0] === "string" ? JSON.parse(result.Rows[0]) : result.Rows?.[0];
  assert.ok(Array.isArray(row) && row.length === 6);
  assert.equal(row[0], "1");
  assert.match(row[2], /^PostgreSQL 17\./);
  assert.deepEqual(row.slice(3), ["auth", "auth.users", "auth.uid()"]);
  report.database = { name: row[1], version: row[2], authSchema: true, authUsers: true, authUid: true };
  passed("Live read-only SQL and PG authentication schema are available");

  const login = cli(["env", "login", "get"]);
  assert.equal(login.EmailLogin, true);
  assert.equal(login.UserNameLogin, true);
  assert.equal(login.AnonymousLogin, false);
  assert.equal(login.PhoneNumberLogin, false);
  report.auth = {
    email: login.EmailLogin, usernamePassword: login.UserNameLogin,
    anonymous: login.AnonymousLogin, phoneSms: login.PhoneNumberLogin,
  };
  const providers = cli(["api", "tcb", "GetProviders", "--api-version", "2018-06-08", "--body", JSON.stringify({ EnvId: target.envId })]);
  const email = providers.Data?.find((provider) => provider.Id === "email" && provider.ProviderType === "EMAIL");
  assert.equal(email?.On, "TRUE");
  assert.equal(email.EmailConfig?.On, "TRUE");
  report.auth.managedEmailConfigured = true;
  passed("Email provider and managed mail configured; password login on and SMS/anonymous off");

  const domains = cli(["env", "domain", "list"]);
  report.browserAccess = {
    localDomainAllowed: domains.some((entry) => /^(localhost|127\.0\.0\.1)(:|$)/.test(entry.domain) && entry.status === "ENABLE"),
    selectedTransport: "same-origin Next API -> CloudBase HTTP API (server-to-server)",
  };
  // A fresh nonexistent username and random invalid password cannot sign in or
  // create a user. No Origin/Referer impersonation, tokens or email are involved.
  const response = await fetch(`https://${target.envId}.api.tcloudbasegateway.com/auth/v1/signin`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
    headers: { "Content-Type": "application/json", "x-device-id": randomUUID() },
    body: JSON.stringify({ username: `g0-probe-${randomUUID().slice(0, 16)}`, password: randomUUID() + "-Invalid1!" }),
  });
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.code, "INVALID_USERNAME_OR_PASSWORD");
  assert.ok(!body.access_token && !body.refresh_token);
  report.authTransport = { httpStatus: response.status, code: body.code, issuedToken: false };
  passed("Documented server-side auth endpoint is reachable and rejects invalid credentials");
  report.passed = true;
} catch (error) {
  // Assertion values may include provider internals. Only retain our fixed label.
  report.failure = { name: error?.name || "Error", message: "Environment preflight failed. Earlier checks remain listed; raw provider output was withheld to protect credentials." };
  process.exitCode = 1;
} finally {
  const directory = path.join(root, "artifacts/g0-environment");
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, "cloudbase.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
}

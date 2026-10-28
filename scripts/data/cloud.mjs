import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const root = fileURLToPath(new URL("../../", import.meta.url));
export const envId = "fresh-bird-d9gul4kvh7a8b733f";
export const region = "ap-shanghai";
function resultOf(result) {
  let parsed;
  try { parsed = JSON.parse(result.stdout.slice(result.stdout.indexOf("{"), result.stdout.lastIndexOf("}") + 1)); } catch { /* Raw output is never logged. */ }
  if (result.error || result.status !== 0 || !parsed?.data || parsed.error || parsed.data.Error) {
    const error = new Error("Authorized CloudBase management request failed; raw output withheld.");
    error.code = "CLOUD_MANAGEMENT_FAILED";
    if ((result.stdout + result.stderr).includes("ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH")) error.code = "MIGRATION_CHECKSUM_MISMATCH";
    if ((result.stdout + result.stderr).includes("ECLIPSAY_UNMANAGED_DATA_SCHEMA")) error.code = "MIGRATION_UNMANAGED_SCHEMA";
    if ((result.stdout + result.stderr).includes("ECLIPSAY_INTENTIONAL_ROLLBACK")) error.code = "MIGRATION_TEST_ROLLBACK";
    throw error;
  }
  return parsed.data;
}
export function cloudCli(args) {
  assert.ok(["env", "user"].includes(args[0]), "Use the fixed SQL stdin transport for database requests.");
  return resultOf(spawnSync(process.execPath, [path.join(root, "node_modules/@cloudbase/cli/bin/tcb"), ...args, "--env-id", envId, "--region", region, "--json", "--yes"], {
    cwd: root, encoding: "utf8", windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, TCB_NO_BROWSER: "true", TCB_IS_INTL: "false" },
  }));
}
export function cloudSql(sql) {
  assert.ok(typeof sql === "string" && Buffer.byteLength(sql) <= 262144 && !sql.includes("\0"));
  return resultOf(spawnSync(process.execPath, [fileURLToPath(new URL("./sql-cli.mjs", import.meta.url))], {
    cwd: root, input: sql, encoding: "utf8", windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, TCB_NO_BROWSER: "true", TCB_IS_INTL: "false" },
  }));
}
export function sqlRows(result) {
  assert.ok(Array.isArray(result.Rows), "Management SQL result has no rows; raw output withheld.");
  return result.Rows.map((row) => typeof row === "string" ? JSON.parse(row) : row);
}
export function scalar(sql) { return sqlRows(cloudSql(sql))[0]?.[0]; }
export function jsonScalar(sql) { const value = scalar(sql);return typeof value === "string" ? JSON.parse(value) : value; }
export function sqlLiteral(value) { assert.equal(typeof value, "string");return "'" + value.replaceAll("'", "''") + "'"; }
export function assertAuthorizedEnvironment() {
  const detail = cloudCli(["env", "detail"]);
  assert.equal(detail.EnvId, envId);assert.equal(detail.Region, region);assert.equal(detail.EnvStatus, "NORMAL");
  const entry = cloudCli(["env", "list", "--limit", "100"]).find((item) => item.EnvId === envId);
  assert.equal(entry?.PackageId, "baas_trial");assert.equal(entry.IsAutoRenew, false);assert.equal(entry.EnableOverrun, false);
  assert.equal(entry.UsageStatus, "normal");
  assert.ok(Date.parse(entry.ExpireTime.replace(" ", "T") + "+08:00") > Date.now());
  const postgresVersion = Number(scalar("SHOW server_version_num"));
  assert.ok(Number.isSafeInteger(postgresVersion) && postgresVersion >= 170000 && postgresVersion < 180000, "This migration is verified for the authorized PostgreSQL 17 target.");
  return { envId, region, packageId: entry.PackageId, autoRenew: false, overrunEnabled: false, postgresVersion };
}

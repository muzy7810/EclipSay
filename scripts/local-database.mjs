import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const directory = path.join(root, "artifacts/local-env");
const envFile = path.join(directory, "postgres.env");
const container = "eclipsay-r1-local-db";
const project = "eclipsay-r1-local";
const action = process.argv[2];
if (process.argv.length !== 3 || !["init", "up", "check", "stop"].includes(action)) {
  throw new Error("Usage: node scripts/local-database.mjs init|up|check|stop");
}
const environment = { ...process.env };
delete environment.ECLIPSAY_LOCAL_DB_PASSWORD;
function docker(args, timeout = 30000, extraEnv = {}) {
  const result = spawnSync("docker", args, {
    cwd: root, env: { ...environment, ...extraEnv }, encoding: "utf8", windowsHide: true, timeout,
  });
  if (result.error || result.status !== 0) throw new Error(`Docker ${args[0]} failed. Check Docker Desktop and this project's local service; no other containers were changed.`);
  return result.stdout.trim();
}
function assertLocalEndpoint(endpoint) {
  assert.ok(typeof endpoint === "string" && /^(unix:\/\/\/|npipe:\/\/\/\/\.\/pipe\/)/i.test(endpoint), "Local database commands require a local Docker Unix socket or Windows named pipe; remote/TCP Docker endpoints are refused.");
}
if (environment.DOCKER_HOST) assertLocalEndpoint(environment.DOCKER_HOST);
const context = docker(["context", "show"]);
assertLocalEndpoint(docker(["context", "inspect", context, "--format", "{{.Endpoints.docker.Host}}"]));
function inspectOwnedVolume() {
  const value = JSON.parse(docker(["volume", "inspect", "eclipsay-r1-local-data"]))[0];
  assert.equal(value.Labels?.["com.docker.compose.project"], project);
  assert.equal(value.Labels?.["com.docker.compose.volume"], "eclipsay-r1-local-data");
}
function initialize() {
  mkdirSync(directory, { recursive: true });
  const volume = docker(["volume", "ls", "--format", "{{.Name}}", "--filter", "name=^eclipsay-r1-local-data$"]);
  if (volume) {
    inspectOwnedVolume();
    if (!existsSync(envFile)) throw new Error("A persistent local database volume exists but its configuration is missing. Preserve the data and recover its configuration; do not generate a replacement password.");
  }
  if (!existsSync(envFile)) writeFileSync(envFile, `ECLIPSAY_LOCAL_DB_PASSWORD=${randomBytes(24).toString("hex")}\n`, { flag: "wx", mode: 0o600 });
  if (!/^ECLIPSAY_LOCAL_DB_PASSWORD=[a-f0-9]{48}\r?\n?$/.test(readFileSync(envFile, "utf8"))) {
    throw new Error("Local database settings have changed. Preserve them and investigate; do not overwrite a running database's password.");
  }
}
function inspectOwnedContainer() {
  const value = JSON.parse(docker(["inspect", container]))[0];
  assert.equal(value.Config.Labels["com.docker.compose.project"], project);
  assert.equal(value.Config.Labels["com.eclipsay.purpose"], "r1-test-only");
  return value;
}
const compose = ["compose", "--project-name", project, "--env-file", envFile, "-f", "infra/local-postgres.compose.yml"];

if (action === "init") {
  initialize();
  console.log("Local test database configuration ready; generated credentials remain in ignored artifacts/local-env/postgres.env.");
} else if (action === "up") {
  initialize();
  const names = docker(["ps", "--all", "--format", "{{.Names}}", "--filter", `name=^/${container}$`]);
  if (names) inspectOwnedContainer();
  docker([...compose, "up", "--detach", "--wait", "--wait-timeout", "120"], 150000);
  console.log("Real local PostgreSQL is running on 127.0.0.1:56322; this is not a CloudBase Auth emulator.");
} else if (action === "stop") {
  initialize();
  inspectOwnedContainer();
  docker([...compose, "stop", "db"]);
  console.log("Only the EclipSay local test database was stopped. Its volume was preserved.");
} else {
  initialize();
  const value = inspectOwnedContainer();
  assert.equal(value.State.Running, true);
  assert.equal(value.State.Health.Status, "healthy");
  const bindings = value.HostConfig.PortBindings["5432/tcp"];
  assert.equal(bindings.length, 1);
  assert.equal(bindings[0].HostIp, "127.0.0.1");
  assert.equal(bindings[0].HostPort, "56322");
  const networks = Object.values(value.NetworkSettings.Networks);
  assert.equal(networks.length, 1);
  const network = JSON.parse(docker(["network", "inspect", networks[0].NetworkID]))[0];
  assert.equal(network.Internal, true);
  assert.equal(network.Labels["com.docker.compose.project"], project);
  assert.ok(value.Mounts.some((mount) => mount.Type === "volume" && mount.Name === "eclipsay-r1-local-data" && mount.Destination === "/var/lib/postgresql/data"));
  inspectOwnedVolume();
  const password = readFileSync(envFile, "utf8").trim().split("=", 2)[1];
  const login = ["exec", "--env", "PGPASSWORD", container, "psql", "-h", networks[0].IPAddress, "-U", "postgres", "-d", "eclipsay_dev", "-v", "ON_ERROR_STOP=1", "-t", "-A"];
  const invalidLogin = spawnSync("docker", [...login, "-c", "SELECT 1"], {
    cwd: root, env: { ...environment, PGPASSWORD: `invalid-${randomBytes(12).toString("hex")}` },
    encoding: "utf8", timeout: 10000, windowsHide: true,
  });
  assert.ok(invalidLogin.status !== 0 && /password authentication failed/i.test(invalidLogin.stderr ?? ""), "The test database must reject an incorrect TCP password; local trust authentication is not sufficient.");
  const sql = "BEGIN; CREATE TEMP TABLE eclipsay_g0_probe (id integer PRIMARY KEY, note text); INSERT INTO eclipsay_g0_probe VALUES (1, 'ECLIPSAY_G0_OK'); SELECT note FROM eclipsay_g0_probe WHERE id=1; ROLLBACK; SELECT current_database(); SELECT version();";
  const result = docker([...login, "-c", sql], 30000, { PGPASSWORD: password });
  assert.match(result, /ECLIPSAY_G0_OK/);
  assert.match(result, /eclipsay_dev/);
  assert.match(result, /PostgreSQL 16\./);
  const report = {
    generatedAt: new Date().toISOString(), passed: true, service: "local-postgresql",
    container, project, host: "127.0.0.1", port: 56322,
    checks: ["local Docker endpoint", "owned isolated container", "healthy", "loopback-only binding", "project-owned internal network and persistent volume", "saved TCP password accepted and incorrect password rejected", "transactional create/insert/select/rollback"],
    boundary: "Real local database only; no cloud environment, CloudBase authentication, or application integration claimed.",
  };
  mkdirSync(path.join(root, "artifacts/g0-environment"), { recursive: true });
  writeFileSync(path.join(root, "artifacts/g0-environment/local-database.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
}

// Management-only transport: SQL is passed on stdin to avoid the Windows argv
// length limit. Authentication is still performed by the official CloudBase CLI.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
assertArguments();
function assertArguments() { if (process.argv.length !== 2) throw new Error("No SQL target overrides accepted."); }
const chunks = [];let size = 0;
for await (const chunk of process.stdin) {
  size += chunk.length;if (size > 262144) throw new Error("Management SQL exceeds the fixed bound.");chunks.push(chunk);
}
const sql = Buffer.concat(chunks).toString("utf8");
if (!sql.trim() || sql.includes("\0")) throw new Error("Invalid management SQL.");
const root = fileURLToPath(new URL("../../", import.meta.url));
const entry = path.join(root, "node_modules/@cloudbase/cli/bin/tcb");
process.argv = [process.execPath, entry, "db", "execute", "--sql", sql, "--env-id", "fresh-bird-d9gul4kvh7a8b733f", "--region", "ap-shanghai", "--json", "--yes"];
createRequire(import.meta.url)(entry);

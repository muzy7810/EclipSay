// IPC-only test harness: exercises the real request facade in a separate process.
// This file is not an HTTP route and never listens on a public interface.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { root } from "./cloud.mjs";
assert.ok(process.send && process.env.ECLIPSAY_OWNERSHIP_TEST_WORKER === "1");
const server = await createServer({ configFile: false, root, resolve: { alias: { "@": root } }, server: { middlewareMode: true, hmr: false } });
const access = await server.ssrLoadModule("/lib/server/data/access.ts");
const allowed = new Set(["getRequestOwnedResource", "listRequestOwnedResources", "listRequestOwnedRelated", "createRequestOwnedDraft", "patchRequestOwnedDraft", "deleteRequestOwnedDraft", "createRequestOwnedFragment", "deleteRequestOwnedFragment"]);
process.on("message", async (message) => {
  const { id, operation, request: input, args = [] } = message;
  try {
    assert.ok(allowed.has(operation));
    const request = new Request(input.url, { method: input.method ?? "GET", headers: input.headers, ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }) });
    const data = await access[operation](request, ...args);
    process.send({ id, status: 200, data });
  } catch (error) {
    process.send({ id, status: typeof error?.status === "number" ? error.status : 503,
      code: typeof error?.code === "string" && /^[A-Z_]+$/.test(error.code) ? error.code : "TEST_WORKER_FAILURE" });
  }
});
process.on("disconnect", async () => { try { await server.close(); } finally { process.exit(0); } });
process.send({ ready: true });

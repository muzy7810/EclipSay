// Test-only IPC transport. Never a product route or a supplier bypass switch.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { root } from "../data/cloud.mjs";
assert.ok(process.send && process.env.ECLIPSAY_QUOTA_TEST_WORKER === "1");
const server = await createServer({ configFile: false, root, cacheDir: `node_modules/.vite-quota-${process.pid}`, optimizeDeps: { noDiscovery: true, include: [] }, resolve: { alias: { "@": root } }, server: { middlewareMode: true, hmr: false } });
const core = await server.ssrLoadModule("/lib/server/quota/client.ts");
const originalFetch = globalThis.fetch;
process.on("message", async ({ id, operation, parameters: p }) => {
  try {
    let data;
    if (operation === "rpc") data = await core.quotaRpc(p.name, p.parameters);
    else if (operation === "guest") {
      const requestModule = await server.ssrLoadModule("/lib/server/quota/request.ts");
      data = await requestModule.resolveQuotaActor(new Request(process.env.ECLIPSAY_APP_ORIGIN + "/api/question", { method: "POST", headers: { Origin: process.env.ECLIPSAY_APP_ORIGIN } }));
    }
    else if (operation === "inspect") {
      let captured;
      globalThis.fetch = async (url, options) => {
        assert.match(new URL(url).pathname, /\/rpc\/eclipsay_quota_reserve$/);
        const body = JSON.parse(options.body);
        captured = Object.fromEntries(Object.entries(body).filter(([key]) => key !== "p_proof"));
        return Response.json({ status: "limited" });
      };
      try { await core.executePaid({ ...p, run: async () => { throw new Error("Inspect must never execute upstream"); } }); }
      catch { /* Expected limited result; captured parameters are the evidence. */ }
      finally { globalThis.fetch = originalFetch; }
      assert.ok(captured);data = captured;
    } else if (operation === "execute") {
      const target = new URL(p.counterUrl);assert.equal(target.hostname, "127.0.0.1");assert.equal(target.protocol, "http:");
      data = await core.executePaid({ actor: p.actor, kind: p.kind, idempotencyKey: p.idempotencyKey, request: p.request, units: p.units,
        run: async () => {
          const response = await originalFetch(target, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: p.label }), signal: AbortSignal.timeout(10000) });
          assert.equal(response.status, 200);
          if (p.failAfterCall) throw new Error("Synthetic upstream outcome unknown");
          return response.json();
        } });
    } else throw new Error("Unknown test operation");
    process.send({ id, status: 200, data });
  } catch (error) {
    process.send({ id, status: typeof error?.status === "number" ? error.status : 503, code: /^[A-Z_]+$/.test(error?.code) ? error.code : "QUOTA_TEST_FAILURE" });
  }
});
process.on("disconnect", async () => { try { await server.close(); } finally { process.exit(0); } });
process.send({ ready: true });

import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

// Only a test transport: real product reserve/start/finish and crypto execute.
// No product switch, no original fetch fallback and no real credentials.
export function quotaOffline(origin = "http://localhost") {
  const variables = {
    CLOUDBASE_ENV_ID: "fresh-bird-d9gul4kvh7a8b733f", ECLIPSAY_APP_ORIGIN: origin,
    ECLIPSAY_AUTH_COOKIE_SECRET: randomBytes(32).toString("hex"),
    CLOUDBASE_PUBLISHABLE_KEY: `offline.${Buffer.from(JSON.stringify({ role: "anon" })).toString("base64url")}.signature`,
  };
  const previous = Object.fromEntries(Object.keys(variables).map(key => [key, process.env[key]]));
  Object.assign(process.env, variables);
  const records = new Map(), byId = new Map(), trace = [];
  let limited = false;
  return {
    trace, setLimited(value) { limited = value; },
    restore() { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key];else process.env[key] = value; } },
    fetch(provider) { return async (url, options) => {
      const target = new URL(url);
      if (target.hostname !== "fresh-bird-d9gul4kvh7a8b733f.api.tcloudbasegateway.com") return provider(url, options);
      assert.match(target.pathname, /^\/v1\/rdb\/rest\/rpc\/eclipsay_quota_(reserve|start|finish|release|unknown|recover)$/);
      const op = target.pathname.split("eclipsay_quota_")[1], body = JSON.parse(options.body);
      assert.match(body.p_proof, /^[a-f0-9]{64}$/);trace.push({ op, units: body.p_units, kind: body.p_kind });
      if (op === "reserve") {
        if (limited) return Response.json({ status: "limited" });
        const key = [body.p_actor_kind, body.p_actor_hash, body.p_kind, body.p_key_hash].join(":");
        const old = records.get(key);
        if (old) {
          if (old.digest !== body.p_request_digest) return Response.json({ status: "conflict" });
          return Response.json(old.state === "succeeded" ? { status: "cached", id: old.id, sealed_result: old.result }
            : { status: old.state === "unknown" ? "unknown" : "busy" });
        }
        const row = { id: randomUUID(), digest: body.p_request_digest, state: "reserved", lease: body.p_lease_id };
        records.set(key, row);byId.set(row.id, row);return Response.json({ status: "reserved", id: row.id });
      }
      if (op === "recover") return Response.json({ status: "ok" });
      const row = byId.get(body.p_id);assert.ok(row);assert.equal(row.lease, body.p_lease_id);
      if (op === "start") { row.state = "running";return Response.json({ status: "running", id: row.id }); }
      if (op === "finish") { row.state = "succeeded";row.result = body.p_result;return Response.json({ status: "succeeded", id: row.id }); }
      if (op === "unknown") { if (row.state !== "succeeded") row.state = "unknown";return Response.json({ status: row.state }); }
      row.state = "released";return Response.json({ status: "released" });
    }; },
  };
}

export function pcmWav(seconds) {
  const wav = new Uint8Array(44 + Math.round(seconds * 32000)), view = new DataView(wav.buffer);
  const label = (offset, text) => [...text].forEach((c, index) => view.setUint8(offset + index, c.charCodeAt(0)));
  label(0, "RIFF");view.setUint32(4, wav.length - 8, true);label(8, "WAVEfmt ");view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);view.setUint16(22, 1, true);view.setUint32(24, 16000, true);view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);view.setUint16(34, 16, true);label(36, "data");view.setUint32(40, wav.length - 44, true);
  return wav;
}

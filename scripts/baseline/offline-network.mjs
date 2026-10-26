import net from "node:net";
import { syncBuiltinESMExports } from "node:module";

function requireLoopback(host = "localhost") {
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(String(host).toLowerCase())) {
    const error = new Error("External network access is disabled in baseline tests.");
    error.code = "ECLIPSAY_OFFLINE_NETWORK";
    throw error;
  }
}

const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const normalized = Array.isArray(args[0]) ? args[0] : args;
  const first = normalized[0];
  if (typeof first === "object" && first !== null) {
    // esbuild uses local IPC pipes; these never identify an Internet host.
    if (!first.path) requireLoopback(first.host);
  } else if (typeof first === "number" || (typeof first === "string" && Number(first) >= 0)) {
    requireLoopback(typeof normalized[1] === "string" ? normalized[1] : undefined);
  } else if (typeof first !== "string") {
    throw new Error("Unsupported socket arguments in offline baseline.");
  }
  return originalConnect.apply(this, args);
};
syncBuiltinESMExports();

const originalFetch = globalThis.fetch;
globalThis.fetch = async function (input, init) {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  requireLoopback(url.hostname);
  return originalFetch(input, init);
};

if (globalThis.WebSocket) {
  const OriginalWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = class OfflineWebSocket extends OriginalWebSocket {
    constructor(url, protocols) {
      requireLoopback(new URL(url).hostname);
      super(url, protocols);
    }
  };
}

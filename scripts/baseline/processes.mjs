import { spawn } from "node:child_process";

function exited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

function waitForExit(child, timeoutMs) {
  if (exited(child)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (value) => {
      clearTimeout(timer);
      child.removeListener("exit", onExit);
      resolve(value);
    };
    const onExit = () => finish(true);
    const timer = setTimeout(() => finish(false), timeoutMs);
    child.once("exit", onExit);
  });
}

// Only receives ChildProcess instances created by this test run. Never searches
// for or kills other listeners, process names, or user-owned preview sessions.
export async function terminateOwnedProcess(child, { group = false } = {}) {
  if (!child.pid) return;
  // A Linux group can outlive its leader; descendants may still hold stdout
  // open even when child.exitCode is already populated.
  if (group && process.platform !== "win32") {
    try { process.kill(-child.pid, "SIGTERM"); }
    catch (error) { if (error.code !== "ESRCH") throw error; }
    await waitForExit(child, 1500);
    try {
      process.kill(-child.pid, 0);
      process.kill(-child.pid, "SIGKILL");
    } catch (error) { if (error.code !== "ESRCH") throw error; }
    if (!await waitForExit(child, 1500)) throw new Error("Owned baseline process group did not stop within the cleanup deadline.");
    return;
  }
  if (exited(child)) return;
  if (process.platform === "win32") {
    const killer = spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], {
      stdio: "ignore", windowsHide: true, timeout: 3000,
    });
    await new Promise((resolve) => {
      killer.once("error", resolve);
      killer.once("close", resolve);
    });
  } else {
    try { process.kill(group ? -child.pid : child.pid, "SIGTERM"); }
    catch (error) { if (error.code !== "ESRCH") throw error; }
  }
  if (await waitForExit(child, 1500)) return;
  if (process.platform === "win32") child.kill("SIGKILL");
  else {
    try { process.kill(group ? -child.pid : child.pid, "SIGKILL"); }
    catch (error) { if (error.code !== "ESRCH") throw error; }
  }
  if (!await waitForExit(child, 1500)) throw new Error("Owned baseline process did not stop within the cleanup deadline.");
}

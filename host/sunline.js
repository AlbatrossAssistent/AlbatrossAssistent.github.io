"use strict";
// Owner-only PC action. The caller cannot supply a path, executable, arguments,
// address or port. Sunline manages its private Tailscale Serve listener.
const path = require("node:path");
const fs = require("node:fs");
const { execFile, spawn } = require("node:child_process");
const { promisify } = require("node:util");
const { setTimeout: sleep } = require("node:timers/promises");
const run = promisify(execFile);
const local = "http://127.0.0.1:8077";
const cli = path.join(process.env.ProgramFiles || "C:\\Program Files", "Tailscale", "tailscale.exe");
const home = path.resolve(process.env.SUNLINE_HOME || "C:\\Burrow\\Sunline2");
const unavailable = "Sunline could not start. Check the game installation on the PC.";
class LaunchError extends Error {}

async function tailscale(args) {
  try {
    return (await run(cli, args, { windowsHide: true, timeout: 12000, maxBuffer: 4194304 })).stdout;
  } catch (e) {
    throw new LaunchError(e.code === "ENOENT" ? "Install Tailscale on the PC first." :
      "Open Tailscale on the PC, sign in and try again.");
  }
}

async function connect(command = tailscale, wait = sleep) {
  const status = async () => JSON.parse(await command(["status", "--json"]));
  let state = await status();
  if (state.BackendState === "Stopped") {
    await command(["up"]);
    state = await status();
  }
  for (let i = 0; state.BackendState === "Starting" && i < 12; i++) {
    await wait(400);
    state = await status();
  }
  if (state.BackendState !== "Running") throw new LaunchError("Sign in to Tailscale on the PC first.");
  const name = String(state.Self?.DNSName || "").toLowerCase().replace(/\.$/, "");
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+\.ts\.net$/.test(name))
    throw new LaunchError("Enable MagicDNS and HTTPS for your Tailscale network.");
  return "https://" + name + ":8443";
}

function startHost() {
  const cwd = path.join(home, "Web");
  const file = path.join(cwd, "host.cjs");
  if (!fs.existsSync(file) || !fs.existsSync(path.join(home, "SunlineUE", "SunlineUE.uproject")))
    throw new LaunchError("Sunline 2 is missing on this PC. Install the game or set SUNLINE_HOME on the PC.");
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  const child = spawn(process.execPath, [file], { cwd, env, windowsHide: true, detached: true, stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
  return child;
}

async function lobby(url, request) {
  let res;
  try { res = await request(url + "/", { redirect: "error", signal: AbortSignal.timeout(2200) }); }
  catch { return false; }
  if (!res.ok || !(await res.text()).includes("<title>Sunline 2 · Drive</title>"))
    throw new LaunchError("The Sunline port is in use by another application.");
  return true;
}

async function launch({ network = connect, start = startHost, request = fetch, wait = sleep } = {}) {
  const expected = await network();
  if (!await lobby(local, request)) {
    const child = start();
    for (let i = 0; ; ++i) {
      if (i >= 42 || child.exitCode != null || child.signalCode) throw new LaunchError(unavailable);
      await wait(300);
      if (await lobby(local, request)) break;
    }
  }
  // Use Sunline's normal local pairing flow. Never forward a local cookie,
  // command output, or Tailscale status to the remote device.
  const call = (action, cookie) => request(local + action, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
    headers: { "Content-Type": "application/json", Origin: local, ...(cookie ? { Cookie: cookie } : {}) },
    body: "{}"
  });
  const joined = await call("/join");
  const cookie = (joined.headers.get("set-cookie") || "").split(";")[0];
  if (!joined.ok || !/^sunline=[0-9a-f]{64}$/.test(cookie) || !(await joined.json()).local)
    throw new LaunchError(unavailable);
  const pair = await call("/pair", cookie);
  if (!pair.ok) throw new LaunchError("Check Tailscale Serve on the PC. Sunline needs private port 8443.");
  const { url, code } = await pair.json();
  if (url !== expected || typeof code !== "string" || !/^\d{8}$/.test(code))
    throw new LaunchError("The game address does not match this PC. Restart the Sunline host.");
  for (let i = 0; i < 10; ++i) {
    if (await lobby(url, request)) return { url, code };
    await wait(450);
  }
  throw new LaunchError("The private game page did not start. Check that Tailscale Serve is enabled on the PC.");
}

let pending;
async function handle(method) {
  if (method !== "POST") return [405, { error: "Use Play Sunline." }];
  if (process.platform !== "win32") return [501, { error: "Sunline needs a Windows PC." }];
  try {
    // Don't rotate the pairing code twice on a double tap.
    pending ||= launch().finally(() => { pending = null; });
    return [200, await pending];
  } catch (e) {
    return [503, { error: e instanceof LaunchError ? e.message : unavailable }];
  }
}
module.exports = { handle, launch, connect };

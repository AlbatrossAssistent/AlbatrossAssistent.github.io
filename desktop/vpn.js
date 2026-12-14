"use strict";
// Moonbase Browser's VPN: the browser's traffic (only the browser's, not the rest of the PC) goes through another server, so sites
// see that server's address instead of yours, and your network sees only a connection to it.
//  - Tor: free, no account, the most private (three relays, none knows both you and the site); slower. Tor itself (the official
//    "Tor Expert Bundle" from torproject.org, checked against its known SHA-256) comes inside the app (desktop/prepare.js puts it
//    in resources/tor); without it, it's downloaded the first time, after asking. A country can be chosen for where you appear
//    to be, and "New Tor route" switches to new relays (a new address) at once.
//  - your VPN (WireGuard): the WireGuard file from a VPN service (Proton VPN, Mullvad, IVPN, Windscribe, your own server ...).
//    wireproxy (ISC license, github.com/windtf/wireproxy) runs it just for the browser; downloaded the first time, after asking,
//    and checked. The file holds the VPN's private key: it is kept encrypted with Windows' key for your account.
//  - a proxy server: a SOCKS5 or HTTP address.
// Both helpers listen only on 127.0.0.1. If the VPN isn't connected, pages don't load at all (rather than quietly going direct).
const path = require("path");
const fs = require("fs");
const net = require("net");
const crypto = require("crypto");
const { spawn, execFile } = require("child_process");

const TOR = {
  version: "16.0.4",
  file: "tor-expert-bundle-windows-x86_64-16.0.4.tar.gz",
  urls: ["https://dist.torproject.org/torbrowser/16.0.4/", "https://archive.torproject.org/tor-package-archive/torbrowser/16.0.4/"],
  sha256: "a604c095282582fb7a466a47c945715f0ea148cbe8bbfe71a070970c702dbbd9",
  size: "about 20 MB",
};
const WIREPROXY = {
  version: "1.1.3",
  file: "wireproxy_windows_amd64.tar.gz",
  urls: ["https://github.com/windtf/wireproxy/releases/download/v1.1.3/"],
  sha256: "bce041ea9fe0f8a3351301dcbe29cdf6a523bb25cf9c62f17ebb5699a8051d0f",
  size: "about 4 MB",
};
// where Tor lets you appear to be (its exit relays): the countries with the most of them
const COUNTRIES = { "": "Anywhere (fastest)", de: "Germany", nl: "Netherlands", us: "United States", fr: "France", ch: "Switzerland", se: "Sweden", gb: "United Kingdom", ca: "Canada", at: "Austria", fi: "Finland", ro: "Romania", jp: "Japan" };
const BLOCKED = "socks5://127.0.0.1:9";       // nothing listens there: with the VPN chosen but not connected, nothing goes out

function create({ app, dialog, safeStorage, log }) {
  const DIR = path.join(app.getPath("userData"), "Browser VPN");
  const WG_FILE = path.join(DIR, "wireguard.conf.enc");
  let proc = null, gen = 0;
  const st = { mode: "off", state: "off", ip: "", tor: false, error: "", progress: "", rules: "" };
  let onChange = () => {};
  const changed = () => { try { onChange(); } catch {} };
  const set = (o) => { Object.assign(st, o); changed(); };

  const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.once("error", rej); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
  const portOpen = (port) => new Promise((res) => { const c = net.connect(port, "127.0.0.1"); c.once("connect", () => { c.destroy(); res(true); }); c.once("error", () => res(false)); });
  function stopProc() { if (proc) { try { proc.kill(); } catch {} proc = null; } ctl = null; }
  let ctl = null;          // Tor's control port (127.0.0.1 only, with a secret cookie file): for "New Tor route"
  // the Tor that comes with the app (resources/tor), or one prepared next to this file while developing
  const bundledTor = () => findExe(app.isPackaged ? path.join(process.resourcesPath, "tor") : path.join(__dirname, "tor"), "tor.exe");

  // the helper programs: downloaded once (after asking), checked against the known SHA-256, unpacked with Windows' own tar
  async function ensure(kind, parent) {
    const spec = kind === "tor" ? TOR : WIREPROXY, dir = path.join(DIR, kind + "-" + spec.version);
    const exe = (kind === "tor" && bundledTor()) || findExe(dir, kind === "tor" ? "tor.exe" : "wireproxy.exe");
    if (exe) return exe;
    const r = await dialog.showMessageBox(parent || undefined, {
      type: "question", buttons: ["Download", "Cancel"], defaultId: 0, cancelId: 1, title: "Moonbase Browser · VPN",
      message: kind === "tor" ? `Download Tor (${spec.size}) from torproject.org?` : `Download wireproxy (${spec.size}) from GitHub?`,
      detail: kind === "tor" ? "The official Tor program runs inside Moonbase Browser for its VPN. It's downloaded once and checked before it's used." : "This small open-source program connects Moonbase Browser to your VPN with the WireGuard file. It's downloaded once and checked before it's used.",
    });
    if (r.response !== 0) throw new Error("Download cancelled");
    fs.mkdirSync(dir, { recursive: true });
    const tgz = path.join(DIR, spec.file);
    let buf = null, lastErr = null;
    for (const base of spec.urls) {
      try {
        set({ progress: "Downloading…" });
        const res = await fetch(base + spec.file, { signal: AbortSignal.timeout(180000) });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const total = Number(res.headers.get("content-length")) || 0, parts = []; let got = 0;
        for await (const c of res.body) { parts.push(c); got += c.length; if (total) set({ progress: `Downloading… ${Math.round(got / total * 100)}%` }); }
        buf = Buffer.concat(parts.map((p) => Buffer.from(p)));
        break;
      } catch (e) { lastErr = e; }
    }
    if (!buf) throw new Error("The download failed: " + (lastErr && lastErr.message));
    const sum = crypto.createHash("sha256").update(buf).digest("hex");
    if (sum !== spec.sha256) throw new Error("The download didn't match the known file, so it wasn't used.");
    fs.writeFileSync(tgz, buf);
    set({ progress: "Unpacking…" });
    await new Promise((res, rej) => execFile(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"), ["-xzf", tgz, "-C", dir], { windowsHide: true }, (e) => (e ? rej(e) : res())));
    try { fs.unlinkSync(tgz); } catch {}
    const found = findExe(dir, kind === "tor" ? "tor.exe" : "wireproxy.exe");
    if (!found) throw new Error("The download had no program in it.");
    return found;
  }
  function findExe(dir, name) {
    if (!fs.existsSync(dir)) return "";
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isFile() && e.name.toLowerCase() === name) return p;
      if (e.isDirectory()) { const f = findExe(p, name); if (f) return f; }
    }
    return "";
  }

  async function startTor(country, parent, my) {
    const exe = await ensure("tor", parent);
    if (my !== gen) return "";
    const port = await freePort(), cport = await freePort(), data = path.join(DIR, "tor-data"), root = path.dirname(path.dirname(exe));
    fs.mkdirSync(data, { recursive: true });
    const cookie = path.join(data, "control_auth_cookie");
    const args = ["--SocksPort", "127.0.0.1:" + port, "--DataDirectory", data, "--ClientOnly", "1", "--AvoidDiskWrites", "1", "--ControlPort", "127.0.0.1:" + cport, "--CookieAuthentication", "1", "--CookieAuthFile", cookie, "--Log", "notice stdout"];
    for (const [k, f] of [["--GeoIPFile", "geoip"], ["--GeoIPv6File", "geoip6"]]) { const g = path.join(root, "data", f); if (fs.existsSync(g)) args.push(k, g); }
    if (country) args.push("--ExitNodes", "{" + country + "}", "--StrictNodes", "1");
    set({ progress: "Connecting to Tor…" });
    const p = proc = spawn(exe, args, { windowsHide: true, cwd: path.dirname(exe) });
    await new Promise((res, rej) => {
      const tm = setTimeout(() => rej(new Error("Tor took too long to connect")), 120000);
      let tail = "";
      p.stdout.on("data", (d) => {
        tail = (tail + d).slice(-4000);
        const m = /Bootstrapped (\d+)%/g; let x, last = null; while ((x = m.exec(tail))) last = x[1];
        if (last && my === gen) set({ progress: `Connecting to Tor… ${last}%` });
        if (/Bootstrapped 100%/.test(tail)) { clearTimeout(tm); res(); }
      });
      p.once("exit", (code) => { clearTimeout(tm); rej(new Error("Tor stopped (" + code + "): " + (tail.split("\n").filter((l) => /\[(warn|err)\]/.test(l)).pop() || "").replace(/^.*\] /, ""))); });
    });
    ctl = { port: cport, cookie };
    return "socks5://127.0.0.1:" + port;
  }
  // "New Tor route": Tor picks new relays for everything from now on (sites see a new address)
  function newRoute() {
    if (!ctl || st.mode !== "tor" || st.state !== "on") return Promise.resolve(false);
    const { port, cookie } = ctl;
    return new Promise((res) => {
      let hex = ""; try { hex = fs.readFileSync(cookie).toString("hex"); } catch { return res(false); }
      const c = net.connect(port, "127.0.0.1"); let out = "", step = 0;
      const done = (ok) => { try { c.end("QUIT\r\n"); } catch {} res(ok); };
      c.setTimeout(8000, () => done(false)); c.once("error", () => res(false));
      c.on("connect", () => c.write("AUTHENTICATE " + hex + "\r\n"));
      c.on("data", (d) => {
        out += d; if (!/\r\n$/.test(out)) return;
        const ok = /^250 /m.test(out); out = "";
        if (!ok) return done(false);
        if (step++ === 0) c.write("SIGNAL NEWNYM\r\n"); else { set({ ip: "", tor: false }); done(true); }
      });
    });
  }
  async function startWireguard(parent, my) {
    const conf = readWg();
    if (!conf) throw new Error("Choose your VPN's WireGuard file first.");
    const exe = await ensure("wireproxy", parent);
    if (my !== gen) return "";
    const port = await freePort(), run = path.join(DIR, "run");
    fs.mkdirSync(run, { recursive: true });
    // the key is on disk only for the moment wireproxy reads it
    const wg = path.join(run, "wg-" + process.pid + ".conf"), cfg = path.join(run, "wireproxy-" + process.pid + ".conf");
    fs.writeFileSync(wg, conf, { mode: 0o600 });
    fs.writeFileSync(cfg, `WGConfig = ${wg.replace(/\\/g, "/")}\n\n[Socks5]\nBindAddress = 127.0.0.1:${port}\n`, { mode: 0o600 });
    set({ progress: "Connecting to your VPN…" });
    const p = proc = spawn(exe, ["-c", cfg], { windowsHide: true, cwd: path.dirname(exe) });
    let out = ""; p.stdout.on("data", (d) => (out = (out + d).slice(-2000))); p.stderr.on("data", (d) => (out = (out + d).slice(-2000)));
    let dead = null; p.once("exit", (c) => (dead = c));
    try {
      for (let i = 0; i < 50 && dead === null && !(await portOpen(port)); i++) await new Promise((r) => setTimeout(r, 200));
    } finally { setTimeout(() => { for (const f of [wg, cfg]) { try { fs.unlinkSync(f); } catch {} } }, 1500); }
    if (dead !== null || !(await portOpen(port))) throw new Error("Your VPN file didn't work: " + (out.trim().split("\n").pop() || "wireproxy stopped"));
    return "socks5://127.0.0.1:" + port;
  }
  function proxyRules(addr) {
    const s = String(addr || "").trim();
    const m = /^(socks5|socks|http|https):\/\/([\w.-]+|\[[0-9a-f:]+\]):(\d{1,5})\/?$/i.exec(s);
    if (!m) throw new Error("Give the proxy as socks5://host:port or http://host:port");
    return `${m[1].toLowerCase() === "socks" ? "socks5" : m[1].toLowerCase()}://${m[2]}:${m[3]}`;
  }

  // the WireGuard file, encrypted for this Windows account
  function readWg() {
    try { const b = fs.readFileSync(WG_FILE); return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : ""; } catch { return ""; }
  }
  function saveWg(text) {
    if (!/\[Interface\]/i.test(text) || !/\[Peer\]/i.test(text) || !/PrivateKey\s*=/i.test(text) || !/Endpoint\s*=/i.test(text)) throw new Error("That isn't a WireGuard file (it needs [Interface] with a PrivateKey and a [Peer] with an Endpoint).");
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows can't encrypt the file right now.");
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(WG_FILE, safeStorage.encryptString(text));
    const ep = (/Endpoint\s*=\s*(\S+)/i.exec(text) || [])[1] || "";
    return ep.replace(/:\d+$/, "");
  }

  // switch to a mode: the browser is blocked from the network until the new route is up (applyRules is called with every change)
  async function start(cfg, parent, applyRules) {
    const my = ++gen;
    stopProc();
    if (!cfg || cfg.mode === "off") { set({ mode: "off", state: "off", ip: "", tor: false, error: "", progress: "", rules: "" }); await applyRules(""); return; }
    set({ mode: cfg.mode, state: "connecting", ip: "", tor: false, error: "", progress: "", rules: BLOCKED });
    await applyRules(BLOCKED);
    try {
      const rules = cfg.mode === "tor" ? await startTor(cfg.country || "", parent, my) : cfg.mode === "wireguard" ? await startWireguard(parent, my) : proxyRules(cfg.proxy);
      if (my !== gen) return;
      set({ rules }); await applyRules(rules);
      if (proc) { const p = proc; p.once("exit", () => { if (proc === p && my === gen) { proc = null; set({ state: "error", error: "The VPN stopped. Pages won't load until it's back: choose it again, or switch it off.", rules: BLOCKED }); applyRules(BLOCKED); } }); }
      set({ state: "on", progress: "" });
    } catch (e) {
      if (my !== gen) return;
      stopProc();
      set({ state: "error", progress: "", error: e.message + (cfg.mode === "off" ? "" : " · Pages won't load until the VPN connects or you switch it off."), rules: BLOCKED });
      await applyRules(BLOCKED);
    }
  }
  // what sites see now: asks the Tor Project's address check, through the browser's own route
  async function check(ses) {
    try {
      const r = await ses.fetch("https://check.torproject.org/api/ip", { signal: AbortSignal.timeout(20000) });
      const j = await r.json();
      set({ ip: String(j.IP || ""), tor: !!j.IsTor });
      return { ip: st.ip, tor: st.tor };
    } catch (e) { return { error: e.message }; }
  }
  return {
    COUNTRIES, start, check, saveWg, newRoute, hasWg: () => fs.existsSync(WG_FILE),
    status: () => ({ ...st, torBuiltIn: !!bundledTor() }),
    onChange: (fn) => { onChange = fn; },
    stop() { gen++; stopProc(); },
  };
}
module.exports = { create, COUNTRIES, TOR };

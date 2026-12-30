// Copies what the app needs to run on its own into desktop/bundle (packed into the installer as resources/albatross):
// the host (the part that talks to Ollama, files, mail, the browser ...), the website it shows, the Chrome extension, and the
// two packages the host uses. Run by "npm run dist" before building the installer.
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(__dirname, "bundle");
fs.rmSync(OUT, { recursive: true, force: true });
const skip = /(^|[\\/])(host-code\.json|schedule\.json|shortcuts\.json|tasks\.json|phone-notes\.json|pclog\.jsonl(\.old)?|notify\.json|notify-guests\.json|holidays-.*\.json|.*\.log(\.old)?|comfyui\.log|node_modules|my-tools)$/i;     // my-tools: the user's own tools (may hold API keys), never in the installer
const copy = (from, to) => fs.cpSync(path.join(ROOT, from), path.join(OUT, to), { recursive: true, filter: (f) => !skip.test(path.relative(ROOT, f)) || f === path.join(ROOT, from) });
copy("host", "host");
if (process.platform === "win32") {
  require("node:child_process").execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
    path.join(__dirname, "build-whatsapp.ps1"), "-Destination", path.join(OUT, "host", "native")], {windowsHide:true,stdio:"inherit"});
  require("node:child_process").execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
    path.join(__dirname, "build-signin.ps1"), "-Destination", path.join(OUT, "host", "native")], {windowsHide:true,stdio:"inherit"});
}
copy("public", "public");
copy("extension", "extension");
for (const dep of ["ws", "pdfjs-dist", "@napi-rs"]) fs.cpSync(path.join(ROOT, "node_modules", dep), path.join(OUT, "node_modules", dep), { recursive: true });
fs.writeFileSync(path.join(OUT, "package.json"), JSON.stringify({ name: "albatross-files", private: true }, null, 2));
// which version this is: Update host (host/hostupdate.js) compares it with the newest release
fs.writeFileSync(path.join(OUT, "version.json"), JSON.stringify({ version: require("./package.json").version, built: new Date().toISOString() }, null, 2));
console.log("bundle ready:", OUT);

// Tor for Moonbase Browser's VPN, inside the installer (resources/tor), so it works without a download. The official Tor Expert
// Bundle from torproject.org, checked against its known SHA-256 (desktop/vpn.js holds the version and the sum). Only tor.exe, the
// country lists (for "Appear in") and the licenses are kept.
(async () => {
  const { TOR } = require("./vpn");
  const dir = path.join(__dirname, "tor"), tgz = path.join(__dirname, TOR.file);
  if (fs.existsSync(path.join(dir, "tor", "tor.exe")) && fs.readFileSync(path.join(dir, "version.txt"), "utf8").trim() === TOR.version) return console.log("tor ready:", dir);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  let buf = null;
  for (const base of TOR.urls) { try { const r = await fetch(base + TOR.file); if (r.ok) { buf = Buffer.from(await r.arrayBuffer()); break; } } catch {} }
  if (!buf) throw new Error("Couldn't download Tor");
  const sum = require("crypto").createHash("sha256").update(buf).digest("hex");
  if (sum !== TOR.sha256) throw new Error("The Tor download didn't match its known SHA-256: " + sum);
  fs.writeFileSync(tgz, buf);
  const tar = process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
  require("node:child_process").execFileSync(tar, ["-xzf", tgz, "-C", dir, "tor/tor.exe", "data/geoip", "data/geoip6", "data/torrc-defaults", "docs"], { stdio: "inherit" });
  fs.unlinkSync(tgz);
  fs.writeFileSync(path.join(dir, "version.txt"), TOR.version);
  console.log("tor ready:", dir);
})().catch((e) => { console.error(e.message); process.exit(1); });

// Your phone as the PC's speaker and microphone, for every app (not only Jarvis).
// Speaker: what Windows plays is recorded (WASAPI loopback, no driver) and streamed to the phone, which plays it.
// Microphone: what the phone hears is played into VB-CABLE's "CABLE Input"; any app that picks "CABLE Output" as its microphone
// (Teams, Discord, Zoom, the browser, games…) hears the phone. VB-CABLE (VB-Audio, free, donationware) is a Windows audio driver:
// installing it needs administrator rights, so Windows asks once. The camera is left to Windows itself (Phone Link's connected
// camera): /camera opens that page of Settings.
// One click in Settings → Input & Output installs it into its own folder (<LocalAppData>\Albatross\phonelink): uv's Python 3.12
// with soundcard and numpy (about 40 MB), and VB-CABLE. host/phonelink.py does the audio.
//   /agent/phonelink/status  /get  /camera
//   /agent/phonelink/exchange {speaker: bool, mic: bool, pcm: base64 16 kHz mono (the phone's microphone), after: position}
//     -> {pos, rate: 24000, pcm: base64 (PC sound since "after")}; called about four times a second while on. Nothing is
//        recorded or played when the phone isn't calling: both stop 3 seconds after the last call.
const fs = require("fs"), path = require("path"), os = require("os");
const { spawn, execFile } = require("child_process");
const TAR = (() => { const t = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"); return fs.existsSync(t) ? t : "tar"; })();

const DIR = process.env.ALB_PHONELINK_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Albatross", "phonelink");
const VPY = path.join(DIR, "venv", "Scripts", "python.exe");
const CABLE_ZIP = "https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack45.zip";
const OUT_RATE = 24000, KEEP = OUT_RATE * 2 * 3;       // three seconds of PC sound kept for a phone that falls behind
const inst = { running: false, step: "", error: "" };
let check = null, checkedAt = 0;

const run = (cmd, args, env, ms = 30 * 60e3) => new Promise((ok, fail) => execFile(cmd, args, { windowsHide: true, maxBuffer: 16e6, timeout: ms, env: { ...process.env, ...env } },
  (e, out, err) => e ? fail(new Error((String(err || "").trim().split(/\r?\n/).filter((l) => !/^\s*(warning|hint)/i.test(l)).pop() || e.message).slice(0, 300))) : ok(String(out))));
const uvEnv = () => ({ UV_CACHE_DIR: path.join(DIR, "cache"), UV_PYTHON_INSTALL_DIR: path.join(DIR, "python"), UV_LINK_MODE: "copy" });
const pyReady = () => fs.existsSync(VPY) && fs.existsSync(path.join(DIR, "ready"));

// soundcard's own look at the PC: loopback works, VB-CABLE is there (cached a few seconds: the page asks often)
async function look(force) {
  if (!pyReady()) return { loopback: false, cable: false };
  if (!force && check && Date.now() - checkedAt < 8000) return check;
  try { check = JSON.parse((await run(VPY, [path.join(__dirname, "phonelink.py"), "check"], {}, 30000)).trim().split(/\r?\n/).pop()); }
  catch (e) { check = { loopback: false, cable: false, error: e.message }; }
  checkedAt = Date.now(); return check;
}

async function findUv() {
  for (const c of [process.env.ALBATROSS_UV, path.join(os.homedir(), ".local", "bin", "uv.exe"), path.join(DIR, "..", "voiceclone", "uv", "uv.exe")].filter(Boolean)) if (fs.existsSync(c)) return c;
  try { await run("uv", ["--version"]); return "uv"; } catch {}
  throw new Error("uv (the Python installer) isn't on this PC: install Your own voice first, or uv from astral.sh");
}

async function install(note) {
  if (inst.running) return;
  Object.assign(inst, { running: true, step: "Starting…", error: "" });
  try {
    fs.mkdirSync(DIR, { recursive: true });
    if (!pyReady()) {
      const uv = await findUv(), env = uvEnv();
      inst.step = "Making its own Python folder…";
      if (!fs.existsSync(VPY)) await run(uv, ["venv", "--python", "3.12", path.join(DIR, "venv")], env);
      inst.step = "Installing the sound helpers (about 40 MB)…";
      await run(uv, ["pip", "install", "--python", VPY, "soundcard==0.4.5", "numpy<3"], env);
      fs.writeFileSync(path.join(DIR, "ready"), new Date().toISOString());
    }
    if (!(await look(true)).cable) {
      inst.step = "Downloading VB-CABLE (1.3 MB)…";
      const zip = path.join(DIR, "vbcable.zip"), out = path.join(DIR, "vbcable");
      const r = await fetch(CABLE_ZIP, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error("VB-CABLE's download answered " + r.status);
      fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
      fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out);
      await run(TAR, ["-xf", zip, "-C", out]);
      const setup = path.join(out, "VBCABLE_Setup_x64.exe");
      if (!fs.existsSync(setup)) throw new Error("VB-CABLE's setup isn't in the download");
      // a driver needs administrator rights: Windows asks on the PC's screen; -i -h installs without its own window
      inst.step = "Installing VB-CABLE: confirm Windows' question on the PC's screen…";
      const ps = `$p = Start-Process -FilePath '${setup.replace(/'/g, "''")}' -ArgumentList '-i','-h' -Verb RunAs -Wait -PassThru; exit $p.ExitCode`;
      await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], {}, 10 * 60e3).catch((e) => { throw new Error(/cancel|abgebrochen/i.test(e.message) ? "Windows' question was declined, so VB-CABLE wasn't installed" : "VB-CABLE didn't install: " + e.message); });
      inst.step = "Checking…";
      for (let i = 0; i < 10 && !(await look(true)).cable; i++) await new Promise((r2) => setTimeout(r2, 2000));
      if (!check.cable) throw new Error("VB-CABLE was installed, but Windows doesn't show it yet: restart the PC, then it's there");
    }
    note && note("Phone link: speaker and microphone set up");
  } catch (e) { inst.error = e.message; }
  finally { inst.running = false; inst.step = ""; }
}

// ---------- the two streams ----------
const sp = { proc: null, buf: Buffer.alloc(0), end: 0, err: "" };   // end: how many bytes of PC sound came out so far
const mc = { proc: null, err: "" };
let lastCall = 0, idle = null;
function startSpeaker() {
  if (sp.proc) return;
  sp.buf = Buffer.alloc(0); sp.err = "";
  const p = spawn(VPY, ["-u", path.join(__dirname, "phonelink.py"), "speaker"], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  sp.proc = p;
  p.stdout.on("data", (d) => { sp.buf = Buffer.concat([sp.buf, d]); sp.end += d.length; if (sp.buf.length > KEEP) sp.buf = sp.buf.subarray(sp.buf.length - KEEP); });
  p.stderr.on("data", (d) => { const l = String(d).trim(); if (l && !/^speaker:/.test(l)) sp.err = l.split(/\r?\n/).pop().slice(0, 200); });
  p.on("exit", () => { if (sp.proc === p) sp.proc = null; });
}
function startMic() {
  if (mc.proc) return;
  mc.err = "";
  const p = spawn(VPY, ["-u", path.join(__dirname, "phonelink.py"), "mic"], { windowsHide: true, stdio: ["pipe", "ignore", "pipe"] });
  mc.proc = p;
  p.stdin.on("error", () => {});
  p.stderr.on("data", (d) => { const l = String(d).trim(); if (l) mc.err = l.split(/\r?\n/).pop().slice(0, 200); });
  p.on("exit", () => { if (mc.proc === p) mc.proc = null; });
}
function stopSpeaker() { if (sp.proc) { try { sp.proc.kill(); } catch {} sp.proc = null; } }
function stopMic() { if (mc.proc) { try { mc.proc.stdin.end(); mc.proc.kill(); } catch {} mc.proc = null; } }
function stopAll() { stopSpeaker(); stopMic(); }

function exchange(j) {
  if (!pyReady()) throw new Error("Set it up first (Settings → Input & Output on the PC's page)");
  lastCall = Date.now();
  clearTimeout(idle); idle = setTimeout(() => { if (Date.now() - lastCall >= 3000) stopAll(); }, 3200);
  const res = { rate: OUT_RATE, pos: sp.end, pcm: "" };
  if (j.speaker) startSpeaker(); else stopSpeaker();
  if (j.mic) {
    startMic();
    if (typeof j.pcm === "string" && j.pcm && mc.proc) { try { mc.proc.stdin.write(Buffer.from(j.pcm, "base64").subarray(0, 16000 * 2 * 2)); } catch {} }
  } else stopMic();
  if (j.speaker && sp.proc !== null) {
    const start = sp.end - sp.buf.length;
    let after = Number.isFinite(j.after) && j.after > 0 ? j.after : sp.end;
    if (after < start || sp.end - after > OUT_RATE * 2 * 1.2) after = Math.max(start, sp.end - OUT_RATE * 2 * 0.3);   // fell behind: jump close to now
    after -= after % 2;
    res.pcm = sp.buf.subarray(after - start).toString("base64"); res.pos = sp.end;
  }
  if (sp.err) res.speakerError = sp.err;
  if (mc.err) res.micError = mc.err;
  return res;
}

async function handle(method, p, body, note) {
  let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
  try {
    if (p === "/agent/phonelink/status") {
      const c = await look(!!j.fresh);
      return [200, { python: pyReady(), loopback: !!c.loopback, cable: !!c.cable, speaker: c.speaker || "", ready: pyReady() && !!c.loopback, install: { ...inst }, on: { speaker: !!sp.proc, mic: !!mc.proc } }];
    }
    if (p === "/agent/phonelink/get") { install(note); return [200, { started: true }]; }
    if (p === "/agent/phonelink/exchange") return [200, exchange(j)];
    if (p === "/agent/phonelink/stop") { stopAll(); return [200, { stopped: true }]; }
    if (p === "/agent/phonelink/camera") {
      // Windows' own phone camera (Phone Link): Settings → Bluetooth & devices → Mobile devices
      spawn("cmd", ["/c", "start", "", "ms-settings:mobile-devices"], { windowsHide: true, detached: true, stdio: "ignore" }).unref();
      return [200, { opened: true }];
    }
  } catch (e) { return [400, { error: e.message }]; }
  return [404, { error: "Unknown phone link request" }];
}

module.exports = { handle, stopAll };

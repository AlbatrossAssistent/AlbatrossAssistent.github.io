// The sign-in screen service (desktop/SigninScreen.cs) and the host's side of it (host/signin.js), for real through its pipe. The test
// build says "locked" (or what a file says) and never presses a key or moves the mouse.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), net = require("node:net");
const { spawn, execFileSync } = require("node:child_process");
const windows = process.platform === "win32";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "signin-")), name = "MoonbaseSigninTest" + process.pid, modeFile = path.join(dir, "mode");
process.env.MOONBASE_SIGNIN_PIPE = "\\\\.\\pipe\\" + name;
const signin = require("../host/signin"), desk = require("../host/remotedesk");
let service, exe;
const mode = (m) => fs.writeFileSync(modeFile, m);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const raw = (lines) => new Promise((ok, no) => {
  const s = net.connect(process.env.MOONBASE_SIGNIN_PIPE); let b = "";
  s.on("error", no); s.on("data", (d) => { b += d; if (b.split("\n").length > lines.length) { s.destroy(); ok(b.trim().split("\n")); } });
  s.on("close", () => ok(b.trim().split("\n"))); s.write(lines.map((l) => l + "\n").join(""));
});

before(async () => {
  if (!windows) return;
  execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "../desktop/build-signin.ps1"), "-Destination", dir, "-Test"], { windowsHide: true });
  exe = path.join(dir, "MoonbaseSignin.exe");
  const sid = /S-1-[\d-]+/.exec(execFileSync(path.join(process.env.SystemRoot, "System32", "whoami.exe"), ["/user"], { windowsHide: true, encoding: "utf8" }))[0];
  mode("locked");
  service = spawn(exe, ["--test", sid, name], { windowsHide: true, env: { ...process.env, SIGNIN_TEST_MODE: modeFile } });
  for (let i = 0; i < 50 && !fs.readdirSync("\\\\.\\pipe\\").includes(name); i++) await wait(100);
});
after(async () => { signin.close(); service?.kill(); await wait(300); fs.rmSync(dir, { recursive: true, force: true }); });

test("a signed-in, unlocked session counts as in use", { skip: !windows }, () => {
  const out = execFileSync(exe, ["--mode"], { encoding: "utf8", windowsHide: true }).trim().split(" ");
  if (process.env.CI) return;                                  // a build machine's session can be anything
  assert.equal(out[1].toLowerCase(), os.userInfo().username.slice(0, 20).toLowerCase());
  assert.ok(["open", "locked"].includes(out[0]));
});
test("the lock screen comes as pictures and an unchanged one isn't sent again", { skip: !windows }, async () => {
  assert.deepEqual(await signin.state(), { mode: "locked" });
  const got = [], ctrl = new AbortController();
  const run = desk.stream({ signin: true, max: 640, q: 50, fps: 8 }, (l) => got.push(JSON.parse(l)), ctrl.signal, null, null);
  for (let i = 0; i < 60 && !got.some((o) => o.img); i++) await wait(100);
  ctrl.abort(); await run;
  const pic = got.find((o) => o.img);
  assert.ok(got[0].screens?.[0].primary, JSON.stringify(got).slice(0, 200));
  assert.equal(pic.w, 640); assert.equal(Buffer.from(pic.img, "base64").subarray(0, 2).toString("hex"), "ffd8");
  await wait(100);
});
test("every kind of input is accepted, anything else refused", { skip: !windows }, async () => {
  for (const e of [{ t: "move", x: 0.5, y: 0.5 }, { t: "click", x: 0, y: 1, count: 2 }, { t: "down", button: "right" }, { t: "up", button: "right" }, { t: "wheel", dy: -120 }, { t: "key", code: "Enter", down: true },
    { t: "key", code: "KeyZ", scan: true, down: true }, { t: "combo", combo: "ctrl+a" }, { t: "text", text: "Pä$$ wörd €" }, { t: "sas" }])
    assert.equal((await desk.handle("POST", JSON.stringify({ ...e, signin: true })))[0], 200, e.t);
  assert.equal((await desk.handle("POST", JSON.stringify({ t: "batch", events: [{ t: "move", x: 0, y: 0, signin: true }, { t: "text", text: "a", signin: true }] })))[0], 200);
  signin.close(); await wait(300);
  const out = await raw(["run calc.exe", "move 1", "move 1 2 3", "button 1 a", "shot 640 50 ../x", "text a;b", "", "state"]);
  assert.deepEqual(out, ["no command", "no command", "no command", "no command", "no command", "no command", "no command", "ok 1 locked"]);
  await wait(300);
});
test("in use, or with an admin prompt open: no picture and no input", { skip: !windows }, async () => {
  for (const m of ["open", "busy", "none"]) {
    mode(m);
    assert.deepEqual(await raw(["shot 640 50 -", "vk 13 1", "text YQ==", "button 0 1", "sas"]), Array(5).fill("no " + m));
    await wait(300);
  }
  mode("open"); const got = [];
  await desk.stream({ signin: true }, (l) => got.push(JSON.parse(l)), null, null, null);
  assert.deepEqual(got, [{ signinOver: true }]);
  mode("locked");
});
test("a second service can't take the pipe's name", { skip: !windows }, async () => {
  const p = spawn(exe, ["--test", "S-1-1-0", name], { windowsHide: true });
  assert.equal(await Promise.race([new Promise((r) => p.on("exit", r)), wait(4000)]), 3); p.kill();
});
test("without the service nothing is there", async () => {
  signin.close(); service?.kill(); await wait(1200);
  assert.equal(await signin.state(), null);
});

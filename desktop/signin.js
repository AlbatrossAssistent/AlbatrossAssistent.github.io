// The tray menu's switch for Remote desktop at the Windows sign-in and lock screen: installs or removes the small Windows service that
// shows it (SigninScreen.cs). Windows asks for an administrator's approval each time; off until switched on.
const fs = require("fs"), path = require("path");
const { execFile } = require("child_process");
const { dialog } = require("electron");
const SYS = path.join(process.env.SystemRoot || "C:\\Windows", "System32");
const run = (file, args, timeout) => new Promise((r) => execFile(file, args, { windowsHide: true, timeout }, (e, out) => r({ code: e ? (typeof e.code === "number" ? e.code : -1) : 0, out: String(out || "") })));

function create({ exe, changed = () => {}, log = () => {} }) {
  let on = false, busy = false;
  const check = async () => { const was = on; on = (await run(path.join(SYS, "sc.exe"), ["query", "MoonbaseSignin"], 8000)).code === 0; if (was !== on) changed(); return on; };
  async function set(want) {
    if (busy) return; busy = true;
    try {
      if (!fs.existsSync(exe)) throw new Error("This part is missing from the app. Install Moonbase again.");
      if (want) {
        const { response } = await dialog.showMessageBox({ type: "question", buttons: ["Switch on", "Cancel"], defaultId: 0, cancelId: 1, noLink: true, title: "Sign-in screen in Remote desktop",
          message: "Show the Windows sign-in screen in Remote desktop?",
          detail: "You can then sign in to this PC from another device, also right after a restart or when it is locked. You type your PIN or password yourself; Moonbase doesn't keep it.\n\n"
            + "This installs a small Windows service with full rights on this PC. It only works while nobody is signed in or the PC is locked. Anyone who has your Moonbase code can then reach the sign-in screen, "
            + "but still needs your Windows PIN or password, so use a good one.\n\nWindows asks for an administrator's approval next (it says the publisher is unknown)." });
        if (response !== 0) return;
      }
      const sid = /S-1-[\d-]+/.exec((await run(path.join(SYS, "whoami.exe"), ["/user", "/fo", "csv", "/nh"], 8000)).out)?.[0];
      if (!sid) throw new Error("Windows didn't say which account this is.");
      const q = (s) => "'" + s.replace(/'/g, "''") + "'";
      const r = await run(path.join(SYS, "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command",
        `try { $p = Start-Process -FilePath ${q(exe)} -ArgumentList ${want ? `'--install','${sid}'` : "'--uninstall'"} -Verb RunAs -WindowStyle Hidden -Wait -PassThru; exit $p.ExitCode } catch { exit 1223 }`], 180000);
      log("sign-in screen service: " + (want ? "install " : "remove ") + r.code);
      if (r.code === 1223) return;                        // not approved
      if (r.code !== 0 || (await check()) !== want) throw new Error("Windows couldn't " + (want ? "install" : "remove") + " the service. The Event Viewer (Windows logs, Application) says why.");
      await dialog.showMessageBox({ type: "info", title: "Sign-in screen in Remote desktop", message: want ? "Switched on." : "Switched off.",
        detail: want ? "Try it: lock this PC (Win+L), then open Remote desktop on your other device." : "Remote desktop works again only while you are signed in and the PC is unlocked." });
    } catch (e) { dialog.showErrorBox("Sign-in screen in Remote desktop", e.message); }
    finally { busy = false; await check(); changed(); }
  }
  check();
  return { on: () => on, set, check };
}
module.exports = { create };

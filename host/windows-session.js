const os = require("node:os");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);
const terminal = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server";
const options = { windowsHide: true, timeout: 4000 };
let sessionId;

async function isSessionLocked() {
  if (!sessionId) {
    const { stdout } = await run("tasklist.exe", ["/FI", "PID eq " + process.pid, "/FO", "CSV", "/NH"], options);
    sessionId = /^"[^"]+","\d+","[^"]*","(\d+)"/m.exec(stdout.trim())?.[1];
    if (!sessionId) throw Error("Windows session is unavailable.");
  }
  const { stdout } = await run("tasklist.exe", ["/FI", "SESSION eq " + sessionId, "/FI", "IMAGENAME eq LogonUI.exe", "/FO", "CSV", "/NH"], options);
  return /^"LogonUI\.exe",/im.test(stdout.trim());
}

async function regNumber(path, name) {
  const { stdout } = await run("reg.exe", ["query", path, "/v", name], options);
  const value = /REG_DWORD\s+(0x[0-9a-f]+)/i.exec(stdout);
  return value ? Number(value[1]) : null;
}

let connection, checkedAt = 0;
async function rdpAddress() {
  if (Date.now() - checkedAt < 60000) return connection;
  try {
    const [disabled, port] = await Promise.all([regNumber(terminal, "fDenyTSConnections"), regNumber(terminal + "\\WinStations\\RDP-Tcp", "PortNumber")]);
    connection = disabled === 0 && port >= 1 && port <= 65535 ? os.hostname() + ":" + port : null;
  } catch { connection = null; }
  checkedAt = Date.now();
  return connection;
}
module.exports = { isSessionLocked, rdpAddress };

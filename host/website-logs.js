const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { scrubConsoleText } = require("../extension/console-log");
const run = promisify(execFile);
const repo = "AlbatrossAssistent/AlbatrossAssistent.github.io";
async function websiteLogs(source) {
  if (source === "deployment") {
    const result = await fetch("https://api.github.com/repos/" + repo + "/actions/workflows/pages.yml/runs?branch=main&per_page=1", { signal: AbortSignal.timeout(8000) });
    if (!result.ok) throw Error("GitHub deployment lookup returned HTTP " + result.status);
    const [build] = (await result.json()).workflow_runs || [];
    if (!build) return { status: "No website deployments found.", entries: [] };
    const status = build.conclusion || build.status;
    const info = { status, url: build.html_url, entries: [] };
    if (build.status !== "completed") return { ...info, detail: "The build log is available after this run finishes." };
    try {
      const { stdout } = await run("gh", ["run", "view", String(build.id), "-R", repo, status === "failure" ? "--log-failed" : "--log"], { windowsHide: true, timeout: 15000, maxBuffer: 8e6 });
      info.entries = stdout.trim().split(/\r?\n/).filter(Boolean).slice(-40).map(s => scrubConsoleText(s).slice(0, 800));
    } catch { info.detail = "Open the GitHub run for its log, or sign in with GitHub CLI on the host PC."; }
    return info;
  }
  if (source !== "backend") throw Error("Choose deployment or backend.");
  const { RENDER_API_KEY: key, RENDER_OWNER_ID: owner, RENDER_SERVICE_ID: service } = process.env;
  if (!key || !owner || !service) throw Error("Set RENDER_API_KEY, RENDER_OWNER_ID and RENDER_SERVICE_ID on the host PC, then restart the Albatross host to read Render logs.");
  const query = new URLSearchParams({ ownerId: owner, resource: service, limit: "40", direction: "backward", type: "app" });
  const result = await fetch("https://api.render.com/v1/logs?" + query, { headers: { Authorization: "Bearer " + key }, redirect: "error", signal: AbortSignal.timeout(12000) });
  if (!result.ok) throw Error("Render log lookup returned HTTP " + result.status);
  const { logs } = await result.json();
  if (!Array.isArray(logs)) throw Error("Render did not return a log list.");
  return { entries: logs.slice(0, 40).reverse().map(l => {
    const msg = String(l.message ?? "").replace(/(\[relay\] device (?:online|offline)):.*$/i, "$1");
    return String(l.timestamp || "") + " " + scrubConsoleText(msg).slice(0, 800);
  }) };
}
module.exports = { websiteLogs };

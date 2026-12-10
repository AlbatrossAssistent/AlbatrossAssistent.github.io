// Read the main document's DevTools replay without evaluating page code or expanding objects.
async function readTabConsole(send, subscribe) {
  const frame = async () => (await send("Page.getFrameTree", {})).frameTree.frame;
  const first = await frame();
  const url = new URL(first.url);
  if (!["http:", "https:"].includes(url.protocol) || url.hostname === "web.whatsapp.com") throw Error("Select a regular website tab to read its console.");
  const entries = [];
  let context;
  function record(method, p) {
    if (method === "Runtime.executionContextsCleared" || (method === "Runtime.executionContextDestroyed" && p.executionContextId === context)) {
      context = undefined; entries.length = 0;
    } else if (method === "Runtime.executionContextCreated" && p.context.auxData?.isDefault && p.context.auxData.frameId === first.id) {
      context = p.context.id;
    } else if (context !== undefined) {
      let level, message;
      if (method === "Runtime.consoleAPICalled" && p.executionContextId === context) {
        if (p.type === "clear") { entries.length = 0; return; }
        level = p.type;
        message = p.args.slice(0, 12).map(a => a.type === "object" ? (a.subtype === "null" ? "null" : "[" + (a.className || "Object") + "]") : String(a.value ?? a.unserializableValue ?? a.type).slice(0, 800)).join(" ");
      } else if (method === "Runtime.exceptionThrown" && p.exceptionDetails.executionContextId === context) {
        level = "error";
        const d = p.exceptionDetails;
        message = String(d.exception?.description || d.text).split("\n")[0] + " (line " + (d.lineNumber + 1) + ")";
      } else return;
      entries.push({ level, message: scrubConsoleText(message).slice(0, 800) });
      if (entries.length > 40) entries.shift();
    }
  }
  const unsubscribe = subscribe(record);
  try {
    await send("Runtime.enable", {});
    const last = await frame();
    if (last.loaderId !== first.loaderId || last.url !== first.url) throw Error("The page changed. Read the console again.");
    return { site: url.origin, entries };
  } finally {
    unsubscribe();
    await send("Runtime.disable", {}).catch(() => {});
  }
}
function scrubConsoleText(text) {
  return String(text).replace(/(https?:\/\/)[^\s/@]+@/gi, "$1[redacted]@")
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/gi, "$1")
    .replace(/\b((?:set-cookie|cookie|authorization|proxy-authorization)\s*:)\s*[^\r\n]*/gi, "$1 [redacted]")
    .replace(/\b(Bearer|Basic)\s+\S+/gi, "$1 [redacted]")
    .replace(/(["']?(?:authorization|password|access[_-]?token|refresh[_-]?token|api[_-]?key|secret|cookie)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, "$1[redacted]")
    .replace(/\b(?:gh[pousr]_[\w]+|github_pat_[\w]+|rnd_[\w-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/g, "[redacted]")
    .replace(/\b[A-Z0-9]{4}(?:-[A-Z0-9]{4}){1,3}\b/g, "[redacted]");
}
if (typeof module !== "undefined") module.exports = { readTabConsole, scrubConsoleText };

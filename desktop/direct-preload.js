// direct.html's link to this app (direct.js): pass requests from the channel to the host, and the host's answers back
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("directApp", {
  request: (id, body) => ipcRenderer.send("direct-req", String(id), String(body)),
  abort: (id) => ipcRenderer.send("direct-abort", String(id)),
  pressure: (high) => ipcRenderer.send("direct-pressure", !!high),
  log: (s) => ipcRenderer.send("direct-log", String(s)),
  onOut: (fn) => ipcRenderer.on("direct-out", (_e, ...a) => fn(...a)),
});

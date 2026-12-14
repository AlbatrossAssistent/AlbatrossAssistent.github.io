// Moonbase Browser's tab strip and toolbar (browser.html): only these calls to the app, and the extensions' toolbar buttons
// (<browser-action-list>, from electron-chrome-extensions). Not sandboxed, so it can load that element; the page is a local file.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("mb", {
  call: (cmd, arg) => ipcRenderer.invoke("mbb", cmd, arg || {}),
  onState: (fn) => ipcRenderer.on("mbb-state", (_e, s) => fn(s)),
  onKey: (fn) => ipcRenderer.on("mbb-key", (_e, k) => fn(k)),
  onPop: (fn) => ipcRenderer.on("mbb-pop", (_e, m) => fn(m)),      // browser-pop.html: what to draw
});
try { require("electron-chrome-extensions/browser-action").injectBrowserAction(); }
catch (e) { console.error("extension buttons:", e); }

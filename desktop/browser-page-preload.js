// Moonbase Browser's own pages (moonbase://settings ...) talk to the browser through this. It runs in every page of the browser's
// profiles, but gives the bridge only to moonbase:// pages, and desktop/browser.js checks the sender's address again.
const { contextBridge, ipcRenderer } = require("electron");
if (location.protocol === "moonbase:") {
  contextBridge.exposeInMainWorld("mbp", {
    call: (cmd, arg) => ipcRenderer.invoke("mbb-page", cmd, arg || {}),
    onState: (fn) => ipcRenderer.on("mbb-page-state", (_e, s) => fn(s)),
  });
}

// The capture window can request a changed frame of its session's display and report connection state and input.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("rtcApp", {
  state: (s) => ipcRenderer.send("rtc-state", String(s)),
  captureFrame: (since) => ipcRenderer.invoke("rtc-capture-frame", since),
  input: (s) => { if (typeof s === "string" && s.length <= 16384) ipcRenderer.send("rtc-input", s); },
});

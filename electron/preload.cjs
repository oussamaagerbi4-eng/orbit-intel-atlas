const { contextBridge, ipcRenderer } = require("electron");

// Minimal bridge: the renderer can only ask the main process to save a file.
// No Node/Electron APIs are exposed beyond this.
contextBridge.exposeInMainWorld("electronAPI", {
  isElectron: true,
  platform: process.platform,
  saveFile: (filename, base64) => ipcRenderer.invoke("tiu:save-file", filename, base64),
});

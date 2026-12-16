const { contextBridge, ipcRenderer } = require("electron");

// Minimal bridge: the renderer can only ask the main process to save a file
// or open an exported temp copy externally. No Node/Electron APIs are exposed
// beyond this.
contextBridge.exposeInMainWorld("electronAPI", {
  isElectron: true,
  platform: process.platform,
  saveFile: (filename, base64) => ipcRenderer.invoke("tiu:save-file", filename, base64),
  openExternalFile: (filename, base64) =>
    ipcRenderer.invoke("tiu:open-external-file", filename, base64),
});

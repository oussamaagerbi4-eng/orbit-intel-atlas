const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

// Keep the app name stable: userData (%APPDATA%/TIU) is derived from it, so
// replacing the portable .exe with a newer build keeps all local data.
app.setName("TIU");

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  let mainWindow = null;

  async function createWindow() {
    mainWindow = new BrowserWindow({
      width: 1280,
      height: 800,
      minWidth: 360,
      minHeight: 540,
      backgroundColor: "#0f172a",
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        devTools: false,
      },
    });

    // No remote content in the WebView: external http(s) links go to the
    // system browser, everything else non-local is denied.
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
    mainWindow.webContents.on("will-navigate", (event, url) => {
      if (url.startsWith("file://")) return;
      event.preventDefault();
      if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    });

    // Anchor downloads (web fallback paths) land in Downloads automatically.
    mainWindow.webContents.session.on("will-download", (_event, item) => {
      item.setSavePath(path.join(app.getPath("downloads"), item.getFilename()));
    });

    await mainWindow.loadFile(path.join(__dirname, "../.output/public/index.html"));
  }

  // Renderer save requests (backup export, map report PNG/PDF): ask where to
  // save via the native dialog (defaults to Downloads), then write the file.
  ipcMain.handle("tiu:save-file", async (_event, filename, base64) => {
    const safeName = path.basename(String(filename || "download"));
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: path.join(app.getPath("downloads"), safeName),
    });
    if (canceled || !filePath) return false;
    await fs.promises.writeFile(filePath, Buffer.from(String(base64), "base64"));
    return true;
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    void createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) void createWindow();
    });
  });

  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on("window-all-closed", () => {
    app.quit();
  });
}

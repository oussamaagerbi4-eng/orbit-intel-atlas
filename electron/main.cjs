const { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const {
  EXPORT_DIR_NAME,
  STALE_EXPORT_MS,
  cleanupStaleExports,
  openExternalFile,
} = require("./externalOpen.cjs");

// Keep the app name stable: userData (%APPDATA%/TIU) is derived from it, so
// replacing the portable .exe with a newer build keeps all local data.
app.setName("TIU");

// Serve the bundled static build over a standard/secure custom scheme
// (app://tiu/). Loading via file:// breaks the app's absolute /assets/
// paths; app:// has a stable origin, so IndexedDB/localStorage persist
// in userData across upgrades exactly like a normal web origin.
const APP_SCHEME = "app";
const APP_ORIGIN = "app://tiu";
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const PUBLIC_ROOT = path.join(__dirname, "../.output/public");

function resolveAppFile(requestUrl) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(requestUrl).pathname);
  } catch {
    return null;
  }
  const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const full = path.resolve(PUBLIC_ROOT, rel);
  // Path traversal protection: the resolved file must stay inside the
  // bundled public root.
  if (full !== PUBLIC_ROOT && !full.startsWith(PUBLIC_ROOT + path.sep)) return null;
  return full;
}

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405 });
    }
    const full = resolveAppFile(request.url);
    if (!full) return new Response("Forbidden", { status: 403 });
    try {
      const stat = await fs.promises.stat(full);
      if (stat.isFile()) return net.fetch(pathToFileURL(full).toString());
    } catch {
      // fall through to the SPA fallback below
    }
    // SPA fallback: extensionless navigations serve the app shell.
    if (!path.extname(full)) {
      return net.fetch(pathToFileURL(path.join(PUBLIC_ROOT, "index.html")).toString());
    }
    return new Response("Not Found", { status: 404 });
  });
}

/**
 * CI smoke test (TIU_SMOKE_TEST=1): once the page loads, poll until the app
 * actually rendered visible content on the app:// origin, then exit with a
 * status code the workflow step can assert on.
 */
function armSmokeTest(win) {
  if (!process.env.TIU_SMOKE_TEST) return;
  const deadline = Date.now() + 45_000;
  win.webContents.once("did-finish-load", async () => {
    while (Date.now() < deadline) {
      try {
        const ok = await win.webContents.executeJavaScript(
          `location.protocol === "app:" && document.body && document.body.innerText.trim().length > 20`,
          true,
        );
        if (ok) {
          app.exit(0);
          return;
        }
      } catch {
        // navigation/frame not ready yet — keep polling
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    app.exit(1);
  });
  setTimeout(() => app.exit(1), 60_000).unref?.();
}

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
      if (url.startsWith(`${APP_ORIGIN}/`) || url === APP_ORIGIN) return;
      event.preventDefault();
      if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    });

    // Anchor downloads (web fallback paths) land in Downloads automatically.
    mainWindow.webContents.session.on("will-download", (_event, item) => {
      item.setSavePath(path.join(app.getPath("downloads"), item.getFilename()));
    });

    armSmokeTest(mainWindow);
    await mainWindow.loadURL(`${APP_ORIGIN}/`);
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

  // Open a stored file externally: export a private temp copy and let the OS
  // launch its default application. Only the app's own window may call this.
  ipcMain.handle("tiu:open-external-file", async (event, filename, base64) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      return { status: "failed" };
    }
    return openExternalFile({
      tempRoot: app.getPath("temp"),
      filename,
      base64,
      openPath: (filePath) => shell.openPath(filePath),
    });
  });

  // Expired external-open copies: clean up at startup (covers an app that
  // was closed before its copies expired) and then on a schedule. Copies are
  // only removed once older than STALE_EXPORT_MS, never immediately on
  // close, because an external application may still be using the file.
  const cleanupExpiredExports = () => {
    void cleanupStaleExports(path.join(app.getPath("temp"), EXPORT_DIR_NAME));
  };

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    registerAppProtocol();
    cleanupExpiredExports();
    const cleanupTimer = setInterval(cleanupExpiredExports, STALE_EXPORT_MS);
    cleanupTimer.unref?.();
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

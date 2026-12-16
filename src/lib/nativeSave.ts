import { Capacitor } from "@capacitor/core";

/**
 * File saving that works on web and inside the Capacitor Android WebView.
 * On native, the blob is written via the Filesystem plugin and handed to
 * the Android share sheet (so the user can keep it in Downloads/Drive/…);
 * an <a download> click alone does not save anything in a WebView. On web
 * the behaviour is the classic anchor download. Native plugins are loaded
 * dynamically so the web bundle stays lean and unaffected.
 */

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Saves via Capacitor when running natively. Returns true when handled
 * natively (caller must not fall back to an anchor download), false on web.
 */
declare global {
  interface Window {
    electronAPI?: {
      isElectron?: boolean;
      saveFile?: (filename: string, base64: string) => Promise<boolean>;
      openExternalFile?: (
        filename: string,
        base64: string,
      ) => Promise<{ status?: string } | undefined>;
    };
  }
}

export async function saveBlobNative(blob: Blob, filename: string): Promise<boolean> {
  // Electron (Windows portable): save through the main-process dialog.
  const electronAPI = typeof window !== "undefined" ? window.electronAPI : undefined;
  if (electronAPI?.isElectron && electronAPI.saveFile) {
    const dataUrl = await blobToDataUrl(blob);
    await electronAPI.saveFile(filename, dataUrl.split(",")[1] ?? "");
    return true;
  }
  if (!Capacitor.isNativePlatform()) return false;
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import("@capacitor/filesystem"),
    import("@capacitor/share"),
  ]);
  const dataUrl = await blobToDataUrl(blob);
  const base64 = dataUrl.split(",")[1] ?? "";
  const written = await Filesystem.writeFile({
    path: filename,
    directory: Directory.Cache,
    data: base64,
  });
  await Share.share({ title: filename, url: written.uri });
  return true;
}

function anchorDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking synchronously can cancel the download in some browsers,
  // especially for large files — defer it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Downloads/saves a blob on web (anchor) and Android (Filesystem + Share). */
export async function downloadBlob(blob: Blob, filename: string): Promise<void> {
  try {
    if (await saveBlobNative(blob, filename)) return;
  } catch {
    // Native save unavailable/failed: fall back to the browser download so
    // existing module downloads keep working instead of rejecting.
  }
  anchorDownload(blob, filename);
}

import { Capacitor } from "@capacitor/core";
import { extOf, mimeFor, retrieveFileBlob, type StoredFile } from "./fileService";
import { downloadBlob } from "./nativeSave";

export type ExternalOpenStatus =
  | "opened"
  | "shared"
  | "downloaded"
  | "cancelled"
  | "no-app"
  | "missing"
  | "unsupported"
  | "failed";

export interface ExternalOpenResult {
  status: ExternalOpenStatus;
}

// Never hand executable/script payloads to the OS or a share target: opening
// a temp copy of one would run it instead of viewing it. Documents, images,
// archives and PDFs are unaffected.
const BLOCKED_EXTERNAL_EXTENSIONS = new Set([
  // Macro-enabled Office formats are refused at every layer (Android and
  // Electron already block these); only the macro-free variants may open.
  "docm",
  "xlsm",
  "pptm",
  "apk",
  "app",
  "bat",
  "cmd",
  "com",
  "cpl",
  "deb",
  "dmg",
  "exe",
  "hta",
  "jar",
  "js",
  "jse",
  "lnk",
  "msi",
  "pkg",
  "ps1",
  "reg",
  "rpm",
  "scr",
  "sh",
  "vbe",
  "vbs",
  "wsf",
  "wsh",
]);

export function isExternalOpenBlocked(filename: string): boolean {
  return BLOCKED_EXTERNAL_EXTENSIONS.has(extOf(filename));
}

// Microsoft Office packages on Android. Word/Excel/PowerPoint are preferred
// only when the matching app is installed; otherwise the plugin reports no-app
// and the UI offers an explicit download instead of pretending it opened.
const ANDROID_PREFERRED_PACKAGE: Record<string, string> = {
  doc: "com.microsoft.office.word",
  docx: "com.microsoft.office.word",
  rtf: "com.microsoft.office.word",
  xls: "com.microsoft.office.excel",
  xlsx: "com.microsoft.office.excel",
  csv: "com.microsoft.office.excel",
  ppt: "com.microsoft.office.powerpoint",
  pptx: "com.microsoft.office.powerpoint",
};

export function preferredAndroidPackageFor(filename: string): string | undefined {
  return ANDROID_PREFERRED_PACKAGE[extOf(filename)];
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Best MIME type for external apps: extension mapping first (stored names are
 * authoritative for imports), then stored/blob type, then generic binary.
 */
export function mimeForExternalOpen(file: Pick<StoredFile, "name" | "type">, blob?: Blob): string {
  const byName = mimeFor(file.name);
  if (byName && byName !== "application/octet-stream") return byName;
  const stored = (file.type || "").trim();
  if (stored && stored !== "application/octet-stream") return stored;
  const blobType = (blob?.type || "").trim();
  if (blobType && blobType !== "application/octet-stream") return blobType;
  return "application/octet-stream";
}

async function openOnWeb(
  blob: Blob,
  filename: string,
  mimeType: string,
): Promise<ExternalOpenResult> {
  const nav =
    typeof navigator !== "undefined"
      ? (navigator as Navigator & {
          canShare?: (data?: ShareData) => boolean;
          share?: (data?: ShareData) => Promise<void>;
        })
      : undefined;

  let fileObj: File | null = null;
  try {
    if (typeof File !== "undefined") {
      fileObj = new File([blob], filename, { type: mimeType });
    }
  } catch {
    fileObj = null;
  }

  if (fileObj && typeof nav?.share === "function") {
    let canShare = true;
    if (typeof nav.canShare === "function") {
      try {
        canShare = nav.canShare({ files: [fileObj] });
      } catch {
        canShare = false;
      }
    }
    if (canShare) {
      try {
        await nav.share({ files: [fileObj], title: filename });
        return { status: "shared" };
      } catch (err) {
        if (err && typeof err === "object" && (err as { name?: string }).name === "AbortError") {
          return { status: "cancelled" };
        }
        // Unsupported/blocked/failed share: fall back to download below.
      }
    }
  }

  try {
    await downloadBlob(blob, filename);
    return { status: "downloaded" };
  } catch {
    return { status: "failed" };
  }
}

/**
 * Opens a stored file with the platform's external application workflow.
 * Never mutates stored content/metadata; the renderer only reads the blob.
 */
export async function openFileExternally(file: StoredFile): Promise<ExternalOpenResult> {
  if (file.markerOwned) return { status: "failed" };
  if (isExternalOpenBlocked(file.name)) return { status: "unsupported" };
  let blob: Blob | null;
  try {
    blob = await retrieveFileBlob(file.id);
  } catch {
    return { status: "failed" };
  }
  if (!blob) return { status: "missing" };
  const mimeType = mimeForExternalOpen(file, blob);

  const electronAPI = typeof window !== "undefined" ? window.electronAPI : undefined;
  if (electronAPI?.isElectron) {
    if (typeof electronAPI.openExternalFile !== "function") {
      return { status: "failed" };
    }
    try {
      const base64 = await blobToBase64(blob);
      const result = await electronAPI.openExternalFile(file.name, base64);
      if (
        result?.status === "opened" ||
        result?.status === "no-app" ||
        result?.status === "unsupported"
      ) {
        return { status: result.status };
      }
      return { status: "failed" };
    } catch {
      return { status: "failed" };
    }
  }

  if (Capacitor.isNativePlatform()) {
    try {
      const base64 = await blobToBase64(blob);
      const { openFileOnAndroid } = await import("./androidExternalOpen");
      const preferredPackage = preferredAndroidPackageFor(file.name);
      const result = await openFileOnAndroid({
        filename: file.name,
        data: base64,
        mimeType,
        ...(preferredPackage ? { preferredPackage } : {}),
      });
      if (
        result?.status === "opened" ||
        result?.status === "no-app" ||
        result?.status === "unsupported"
      ) {
        return { status: result.status };
      }
      return { status: "failed" };
    } catch {
      return { status: "failed" };
    }
  }

  return openOnWeb(blob, file.name, mimeType);
}

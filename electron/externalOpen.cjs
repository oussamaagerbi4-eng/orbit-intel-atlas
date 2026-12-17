const fs = require("node:fs");
const path = require("node:path");

const EXPORT_DIR_NAME = "tiu-external-open";
// Temporary exported copies are only needed while the external app reads
// them. They expire after 15 minutes; they are never deleted immediately on
// close because the external application may still be using the file.
const STALE_EXPORT_MS = 15 * 60 * 1000;
// Allowlist of safe types that may be handed to an external application.
// Everything else (including executables, archives and extensionless files)
// is refused. Macro-enabled Office formats, HTML and SVG are blocked
// explicitly as defense in depth, even though the allowlist excludes them.
const ALLOWED_EXTENSIONS = new Set([
  "pdf",
  "doc",
  "docx",
  "rtf",
  "odt",
  "xls",
  "xlsx",
  "csv",
  "ppt",
  "pptx",
  "txt",
  "md",
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "kml",
  "kmz",
]);
const BLOCKED_EXTENSIONS = new Set(["docm", "xlsm", "pptm", "htm", "html", "svg"]);

function isBlockedExportName(filename) {
  const base = safeExportName(filename);
  const dot = base.lastIndexOf(".");
  if (dot < 0 || dot === base.length - 1) return true;
  const ext = base.slice(dot + 1).toLowerCase();
  return BLOCKED_EXTENSIONS.has(ext) || !ALLOWED_EXTENSIONS.has(ext);
}

/**
 * Safe basename for a temporary export: no traversal, no separators, no
 * characters Windows cannot store, and the original extension is kept so
 * the OS can choose the right default application.
 */
function safeExportName(filename) {
  let name = String(filename == null ? "" : filename).trim();
  name = name.replace(/\\/g, "/").split("/").pop() || "";
  name = name.replace(/[<>:"|?*\u0000-\u001f\u007f]/g, "_").trim();
  name = name.replace(/[. ]+$/g, "");
  if (!name || name === "." || name === "..") return "file";
  const base = name.split(".")[0].toUpperCase();
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/.test(base)) {
    name = `_${name}`;
  }
  if (name.length > 180) {
    const dot = name.lastIndexOf(".");
    if (dot > 0 && name.length - dot <= 20) {
      const ext = name.slice(dot);
      name = name.slice(0, Math.min(dot, 180 - ext.length)) + ext;
    } else {
      name = name.slice(0, 180);
    }
  }
  return name;
}

async function cleanupStaleExports(root, now = Date.now()) {
  let entries;
  try {
    entries = await fs.promises.readdir(root, { withFileTypes: true });
  } catch {
    return;
  }
  const resolvedRoot = path.resolve(root);
  await Promise.all(
    entries.map(async (entry) => {
      const full = path.resolve(resolvedRoot, entry.name);
      if (!full.startsWith(resolvedRoot + path.sep)) return;
      try {
        const stat = await fs.promises.stat(full);
        if (now - stat.mtimeMs > STALE_EXPORT_MS) {
          await fs.promises.rm(full, { recursive: true, force: true });
        }
      } catch {
        // Best-effort cleanup only; never touch anything outside this dir.
      }
    }),
  );
}

/**
 * Writes a base64 payload into a fresh directory under
 * `<tempRoot>/tiu-external-open/` and asks the OS to open it with the
 * default application. Returns { status: "opened" | "no-app" | "failed" }.
 */
async function openExternalFile({ tempRoot, filename, base64, openPath, now = Date.now() }) {
  if (
    typeof tempRoot !== "string" ||
    !tempRoot ||
    typeof base64 !== "string" ||
    !base64 ||
    typeof openPath !== "function"
  ) {
    return { status: "failed" };
  }
  if (isBlockedExportName(filename)) {
    return { status: "unsupported" };
  }
  const baseDir = path.join(tempRoot, EXPORT_DIR_NAME);
  let exportDir = null;
  try {
    await fs.promises.mkdir(baseDir, { recursive: true });
    await cleanupStaleExports(baseDir, now);
    exportDir = await fs.promises.mkdtemp(path.join(baseDir, "open-"));
    const filePath = path.join(exportDir, safeExportName(filename));
    await fs.promises.writeFile(filePath, Buffer.from(base64, "base64"), {
      flag: "wx",
      mode: 0o600,
    });
    const openError = await openPath(filePath);
    if (openError) {
      await fs.promises.rm(exportDir, { recursive: true, force: true }).catch(() => {});
      return { status: "no-app" };
    }
    return { status: "opened" };
  } catch {
    if (exportDir) {
      await fs.promises.rm(exportDir, { recursive: true, force: true }).catch(() => {});
    }
    return { status: "failed" };
  }
}

module.exports = {
  ALLOWED_EXTENSIONS,
  BLOCKED_EXTENSIONS,
  EXPORT_DIR_NAME,
  STALE_EXPORT_MS,
  cleanupStaleExports,
  isBlockedExportName,
  openExternalFile,
  safeExportName,
};

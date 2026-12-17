import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const {
  ALLOWED_EXTENSIONS,
  BLOCKED_EXTENSIONS,
  EXPORT_DIR_NAME,
  STALE_EXPORT_MS,
  cleanupStaleExports,
  isBlockedExportName,
  openExternalFile,
  safeExportName,
} = require("../../electron/externalOpen.cjs") as {
  ALLOWED_EXTENSIONS: Set<string>;
  BLOCKED_EXTENSIONS: Set<string>;
  EXPORT_DIR_NAME: string;
  STALE_EXPORT_MS: number;
  cleanupStaleExports: (root: string, now?: number) => Promise<void>;
  isBlockedExportName: (filename: string) => boolean;
  openExternalFile: (options: {
    tempRoot: string;
    filename: string;
    base64: string;
    openPath: (filePath: string) => Promise<string> | string;
    now?: number;
  }) => Promise<{ status: string }>;
  safeExportName: (filename: string) => string;
};

let tempRoot = "";

beforeEach(async () => {
  tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), "tiu-ext-test-"));
});

afterEach(async () => {
  if (tempRoot) {
    await fs.promises.rm(tempRoot, { recursive: true, force: true });
  }
});

describe("Electron external open temp export", () => {
  it("sanitizes dangerous names while keeping the extension", () => {
    expect(safeExportName("../../evil.docx")).toBe("evil.docx");
    expect(safeExportName("..\\..\\evil.xlsx")).toBe("evil.xlsx");
    expect(safeExportName('bad<>:"|?*.pdf')).toBe("bad_______.pdf");
    expect(safeExportName("CON.txt")).toBe("_CON.txt");
    expect(safeExportName("..")).toBe("file");
    expect(safeExportName("")).toBe("file");
  });

  it("writes decoded bytes into a private temp dir and opens it via OS callback", async () => {
    const unrelated = path.join(tempRoot, "user-file.txt");
    await fs.promises.writeFile(unrelated, "keep");
    const openPath = vi.fn(async (_filePath: string) => "");
    const result = await openExternalFile({
      tempRoot,
      filename: "../../report.docx",
      base64: Buffer.from("edited-bytes").toString("base64"),
      openPath,
    });

    expect(result).toEqual({ status: "opened" });
    expect(openPath).toHaveBeenCalledTimes(1);
    const target = String(openPath.mock.calls[0]?.[0] ?? "");
    expect(target.length).toBeGreaterThan(0);
    expect(target.startsWith(path.join(tempRoot, EXPORT_DIR_NAME) + path.sep)).toBe(true);
    expect(path.basename(target)).toBe("report.docx");
    expect(await fs.promises.readFile(target, "utf8")).toBe("edited-bytes");
    // Never touches unrelated user files in temp.
    expect(await fs.promises.readFile(unrelated, "utf8")).toBe("keep");
  });

  it("refuses executable/script names even if the renderer asks directly", async () => {
    const openPath = vi.fn(async () => "");
    const result = await openExternalFile({
      tempRoot,
      filename: "invoice.pdf.exe",
      base64: Buffer.from("MZ").toString("base64"),
      openPath,
    });
    expect(result).toEqual({ status: "unsupported" });
    expect(openPath).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(tempRoot, EXPORT_DIR_NAME))).toBe(false);
  });

  it("cleans the temp export and reports no-app when the OS cannot open it", async () => {
    const result = await openExternalFile({
      tempRoot,
      filename: "report.pdf",
      base64: Buffer.from("pdf").toString("base64"),
      openPath: async () => "No application associated",
    });
    expect(result).toEqual({ status: "no-app" });
    const exportRoot = path.join(tempRoot, EXPORT_DIR_NAME);
    const remaining = await fs.promises.readdir(exportRoot);
    expect(remaining).toEqual([]);
  });

  it("cleans the temp export and fails safely on write/open throw", async () => {
    const result = await openExternalFile({
      tempRoot,
      filename: "report.pdf",
      base64: Buffer.from("pdf").toString("base64"),
      openPath: async () => {
        throw new Error("openPath crashed");
      },
    });
    expect(result).toEqual({ status: "failed" });
    expect(await fs.promises.readdir(path.join(tempRoot, EXPORT_DIR_NAME))).toEqual([]);
    await expect(
      openExternalFile({
        tempRoot,
        filename: "report.pdf",
        base64: "",
        openPath: async () => "",
      }),
    ).resolves.toEqual({ status: "failed" });
  });

  it("allowlist: every safe type opens, everything else is refused before export", async () => {
    const allowed = [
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
    ];
    expect([...ALLOWED_EXTENSIONS].sort()).toEqual([...allowed].sort());

    for (const ext of allowed) {
      const openPath = vi.fn(async () => "");
      const result = await openExternalFile({
        tempRoot,
        filename: `file.${ext}`,
        base64: Buffer.from("bytes").toString("base64"),
        openPath,
      });
      expect(result, ext).toEqual({ status: "opened" });
      expect(openPath, ext).toHaveBeenCalledTimes(1);
      expect(isBlockedExportName(`file.${ext.toUpperCase()}`), ext).toBe(false);
    }

    const blocked = ["docm", "xlsm", "pptm", "html", "htm", "svg", "exe", "apk", "zip", "js", "sh"];
    expect([...BLOCKED_EXTENSIONS].sort()).toEqual(
      ["docm", "htm", "html", "pptm", "svg", "xlsm"].sort(),
    );
    for (const ext of blocked) {
      const openPath = vi.fn(async () => "");
      const result = await openExternalFile({
        tempRoot,
        filename: `file.${ext}`,
        base64: Buffer.from("bytes").toString("base64"),
        openPath,
      });
      expect(result, ext).toEqual({ status: "unsupported" });
      expect(openPath, ext).not.toHaveBeenCalled();
      expect(isBlockedExportName(`file.${ext}`), ext).toBe(true);
    }

    // No extension / dangling dot / double extension tricks are refused too.
    expect(isBlockedExportName("file")).toBe(true);
    expect(isBlockedExportName("file.")).toBe(true);
    expect(isBlockedExportName("file.pdf.exe")).toBe(true);
    expect(isBlockedExportName("file.exe.pdf")).toBe(false);
  });

  it("retention is 15 minutes: expired copies are cleaned, fresh ones kept", async () => {
    expect(STALE_EXPORT_MS).toBe(15 * 60 * 1000);

    const exportRoot = path.join(tempRoot, EXPORT_DIR_NAME);
    const expired = path.join(exportRoot, "open-expired");
    const fresh = path.join(exportRoot, "open-fresh");
    await fs.promises.mkdir(expired, { recursive: true });
    await fs.promises.mkdir(fresh, { recursive: true });
    await fs.promises.writeFile(path.join(expired, "old.pdf"), "old");
    await fs.promises.writeFile(path.join(fresh, "new.pdf"), "new");
    // 16 minutes ago: expired under the 15-minute retention.
    const expiredAt = new Date(Date.now() - 16 * 60 * 1000);
    await fs.promises.utimes(path.join(expired, "old.pdf"), expiredAt, expiredAt);
    await fs.promises.utimes(expired, expiredAt, expiredAt);
    // 10 minutes ago: still inside retention (an external app may be using it).
    const freshAt = new Date(Date.now() - 10 * 60 * 1000);
    await fs.promises.utimes(path.join(fresh, "new.pdf"), freshAt, freshAt);
    await fs.promises.utimes(fresh, freshAt, freshAt);

    await cleanupStaleExports(exportRoot, Date.now());

    expect(fs.existsSync(expired)).toBe(false);
    expect(fs.existsSync(fresh)).toBe(true);
  });

  it("cleans only stale exports inside its dedicated folder", async () => {
    const exportRoot = path.join(tempRoot, EXPORT_DIR_NAME);
    const stale = path.join(exportRoot, "open-stale");
    const fresh = path.join(exportRoot, "open-fresh");
    const unrelated = path.join(tempRoot, "keep-me");
    await fs.promises.mkdir(stale, { recursive: true });
    await fs.promises.mkdir(fresh, { recursive: true });
    await fs.promises.writeFile(path.join(stale, "old.pdf"), "old");
    await fs.promises.writeFile(path.join(fresh, "new.pdf"), "new");
    await fs.promises.writeFile(unrelated, "user");
    const oldTime = new Date(Date.now() - 48 * 60 * 60 * 1000);
    await fs.promises.utimes(path.join(stale, "old.pdf"), oldTime, oldTime);
    await fs.promises.utimes(stale, oldTime, oldTime);

    await cleanupStaleExports(exportRoot, Date.now());

    expect(fs.existsSync(stale)).toBe(false);
    expect(fs.existsSync(fresh)).toBe(true);
    expect(await fs.promises.readFile(unrelated, "utf8")).toBe("user");
  });
});

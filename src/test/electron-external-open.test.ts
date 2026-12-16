import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { EXPORT_DIR_NAME, cleanupStaleExports, openExternalFile, safeExportName } =
  require("../../electron/externalOpen.cjs") as {
    EXPORT_DIR_NAME: string;
    cleanupStaleExports: (root: string, now?: number) => Promise<void>;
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

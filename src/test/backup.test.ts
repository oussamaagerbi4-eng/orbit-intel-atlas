import { Blob as NodeBlob } from "node:buffer";
import { beforeEach, describe, expect, it, vi } from "vitest";

// jsdom's Blob lacks arrayBuffer() in this environment; Node's native Blob
// works with crypto.subtle. The FileReader shim only serves the export
// base64 step in tests (real-browser FileReader behavior is untested here).
Object.defineProperty(globalThis, "Blob", { value: NodeBlob, writable: true, configurable: true });
class TestFileReader {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  result: string | null = null;
  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((buf) => {
      const bin = Array.from(new Uint8Array(buf), (b) => String.fromCharCode(b)).join("");
      this.result = `data:${blob.type || "application/octet-stream"};base64,${btoa(bin)}`;
      this.onload?.();
    });
  }
}
Object.defineProperty(globalThis, "FileReader", {
  value: TestFileReader,
  writable: true,
  configurable: true,
});

const mocks = vi.hoisted(() => ({
  getAllData: vi.fn(),
  getFileBlob: vi.fn(),
  listFileBlobIds: vi.fn(),
  estimateStorageUsage: vi.fn(),
  putFilesAndDataBulk: vi.fn(),
  listFileBlobRecords: vi.fn(),
}));

vi.mock("@/lib/fileStore", () => ({
  getAllData: mocks.getAllData,
  getFileBlob: mocks.getFileBlob,
  listFileBlobIds: mocks.listFileBlobIds,
  estimateStorageUsage: mocks.estimateStorageUsage,
  putFilesAndDataBulk: mocks.putFilesAndDataBulk,
  listFileBlobRecords: mocks.listFileBlobRecords,
}));

import {
  BackupExportError,
  BackupStorageError,
  applyRestore,
  exportBackup,
  importBackup,
  prepareRestore,
  sha256Hex,
} from "@/lib/backup";
import { BackupIntegrityError } from "@/lib/backup";

const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
const base64 = btoa(String.fromCharCode(...bytes));

async function backup(overrides: { base64?: string; withNewFields?: boolean } = {}) {
  const hash = await sha256Hex(bytes);
  return JSON.stringify({
    version: 1,
    exportedAt: 1,
    data: [
      {
        id: "storedFiles",
        value: [{ id: "f_1", name: "photo.png", size: bytes.length, type: "image/png", hash }],
      },
    ],
    files: [
      {
        id: "f_1",
        name: overrides.withNewFields ? "photo.png" : "f_1",
        base64: overrides.base64 ?? base64,
        ...(overrides.withNewFields ? { type: "image/png", sha256: hash } : {}),
      },
    ],
  });
}

const meta = { id: "f_1", name: "photo.png", size: bytes.length, type: "image/png", hash: "" };

function mockExportState(opts: {
  metas?: Array<typeof meta>;
  blobIds?: string[];
  blob?: unknown;
}) {
  const metas = opts.metas ?? [meta];
  mocks.getAllData.mockResolvedValue([{ id: "storedFiles", value: metas }]);
  mocks.listFileBlobIds.mockResolvedValue(opts.blobIds ?? []);
  mocks.getFileBlob.mockResolvedValue(opts.blob ?? null);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.estimateStorageUsage.mockResolvedValue({ usage: 0, quota: 0 });
  mocks.putFilesAndDataBulk.mockResolvedValue(undefined);
  mocks.listFileBlobRecords.mockResolvedValue([]);
});

describe("backup restore", () => {
  it("accepts an intact backup and keeps the file's bytes", async () => {
    const { files } = await prepareRestore(await backup({ withNewFields: true }));
    expect(files).toHaveLength(1);
    expect(Array.from(files[0]?.bytes ?? [])).toEqual(Array.from(bytes));
  });

  it("gives files from older backups their real type and name", async () => {
    const { files } = await prepareRestore(await backup());
    expect(files[0]?.type).toBe("image/png");
    expect(files[0]?.name).toBe("photo.png");
  });

  it("refuses a backup whose file content was altered", async () => {
    const altered = btoa(String.fromCharCode(137, 80, 78, 71, 1, 2, 3, 5));
    await expect(prepareRestore(await backup({ base64: altered }))).rejects.toBeInstanceOf(
      BackupIntegrityError,
    );
  });

  it("refuses a backup that lists a document without its content", async () => {
    const pkg = JSON.parse(await backup());
    pkg.files = [];
    await expect(prepareRestore(JSON.stringify(pkg))).rejects.toBeInstanceOf(BackupIntegrityError);
  });

  it("refuses a file that is not a TIU backup", async () => {
    await expect(prepareRestore('{"hello":1}')).rejects.toThrow("invalid backup file");
  });
});

describe("backup export integrity", () => {
  it("exports an intact library (version 1 format preserved)", async () => {
    const hash = await sha256Hex(bytes);
    mockExportState({
      metas: [{ ...meta, hash }],
      blobIds: ["f_1"],
      blob: new Blob([bytes], { type: "image/png" }),
    });
    const blob = await exportBackup();
    const pkg = JSON.parse(await blob.text());
    expect(pkg.version).toBe(1);
    expect(pkg.files).toHaveLength(1);
    expect(pkg.files[0].sha256).toBe(hash);
    expect(pkg.files[0].base64).toBe(base64);
  });

  it("aborts when a listed file's blob is missing", async () => {
    mockExportState({ blobIds: [] });
    await expect(exportBackup()).rejects.toMatchObject({
      name: "BackupExportError",
      problem: "missing",
      fileName: "photo.png",
    });
  });

  it("aborts when a blob disappears mid-export (null read)", async () => {
    mockExportState({ blobIds: ["f_1"], blob: null });
    await expect(exportBackup()).rejects.toBeInstanceOf(BackupExportError);
  });

  it("aborts when a stored blob belongs to no listed file (orphan)", async () => {
    mockExportState({ metas: [], blobIds: ["f_orphan"] });
    await expect(exportBackup()).rejects.toMatchObject({
      name: "BackupExportError",
      problem: "orphan",
      fileName: "f_orphan",
    });
  });

  it("aborts when a blob's size differs from its metadata", async () => {
    mockExportState({
      blobIds: ["f_1"],
      blob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
    });
    await expect(exportBackup()).rejects.toMatchObject({ problem: "size-mismatch" });
  });

  it("aborts with the file name when a blob cannot be read", async () => {
    const broken = {
      type: "image/png",
      arrayBuffer: async () => {
        throw new Error("read failure");
      },
    };
    mockExportState({ blobIds: ["f_1"], blob: broken });
    await expect(exportBackup()).rejects.toMatchObject({
      problem: "unreadable",
      fileName: "photo.png",
    });
  });
});

describe("restore modes and safety", () => {
  it("defaults to merge (back-compatible) and writes in one bulk transaction", async () => {
    await importBackup(await backup({ withNewFields: true }));
    expect(mocks.putFilesAndDataBulk).toHaveBeenCalledTimes(1);
    expect(mocks.putFilesAndDataBulk.mock.calls[0]?.[2]).toEqual({ deleteMissing: false });
  });

  it("full mode requests deleteMissing in the same transaction", async () => {
    const prepared = await prepareRestore(await backup({ withNewFields: true }));
    await applyRestore(prepared, "full");
    expect(mocks.putFilesAndDataBulk.mock.calls[0]?.[2]).toEqual({ deleteMissing: true });
  });

  it("aborts before writing when the safety snapshot fails", async () => {
    const prepared = await prepareRestore(await backup({ withNewFields: true }));
    await expect(
      applyRestore(prepared, "full", {
        beforeApply: async () => {
          throw new BackupExportError("photo.png", "missing");
        },
      }),
    ).rejects.toBeInstanceOf(BackupExportError);
    expect(mocks.putFilesAndDataBulk).not.toHaveBeenCalled();
  });

  it("refuses to restore when free space cannot hold the backup", async () => {
    mocks.estimateStorageUsage.mockResolvedValue({ usage: 10_000, quota: 10_004 });
    const prepared = await prepareRestore(await backup({ withNewFields: true }));
    await expect(applyRestore(prepared)).rejects.toBeInstanceOf(BackupStorageError);
    expect(mocks.putFilesAndDataBulk).not.toHaveBeenCalled();
  });

  it("proceeds when the browser reports no quota (0)", async () => {
    mocks.estimateStorageUsage.mockResolvedValue({ usage: 0, quota: 0 });
    const prepared = await prepareRestore(await backup({ withNewFields: true }));
    await expect(applyRestore(prepared)).resolves.toEqual({ filesRestored: 1 });
    expect(mocks.putFilesAndDataBulk).toHaveBeenCalledTimes(1);
  });

  it("maps a transaction QuotaExceededError to BackupStorageError", async () => {
    mocks.putFilesAndDataBulk.mockRejectedValue(
      new DOMException("quota exceeded", "QuotaExceededError"),
    );
    const prepared = await prepareRestore(await backup({ withNewFields: true }));
    await expect(applyRestore(prepared)).rejects.toBeInstanceOf(BackupStorageError);
  });
});


describe("backup package validation", () => {
  it("refuses duplicate file ids in the backup", async () => {
    const pkg = JSON.parse(await backup({ withNewFields: true }));
    pkg.files.push({ ...pkg.files[0] });
    await expect(prepareRestore(JSON.stringify(pkg))).rejects.toBeInstanceOf(
      BackupIntegrityError,
    );
  });

  it("refuses duplicate data record ids in the backup", async () => {
    const pkg = JSON.parse(await backup({ withNewFields: true }));
    pkg.data.push({ id: "appData", value: {} }, { id: "appData", value: {} });
    await expect(prepareRestore(JSON.stringify(pkg))).rejects.toBeInstanceOf(
      BackupIntegrityError,
    );
  });

  it("refuses data records without a string id", async () => {
    const pkg = JSON.parse(await backup({ withNewFields: true }));
    pkg.data.push({ value: {} });
    await expect(prepareRestore(JSON.stringify(pkg))).rejects.toThrow("invalid backup file");
  });

  it("refuses a backup whose files field is not a list", async () => {
    const pkg = JSON.parse(await backup({ withNewFields: true }));
    pkg.files = "not-a-list";
    await expect(prepareRestore(JSON.stringify(pkg))).rejects.toThrow("invalid backup file");
  });

  it("refuses a file entry with non-string base64 content", async () => {
    const pkg = JSON.parse(await backup({ withNewFields: true }));
    pkg.files[0].base64 = 42;
    await expect(prepareRestore(JSON.stringify(pkg))).rejects.toBeInstanceOf(
      BackupIntegrityError,
    );
  });
});

describe("net storage preflight", () => {
  it("merge overwriting a same-size blob needs no extra space", async () => {
    mocks.listFileBlobRecords.mockResolvedValue([
      { id: "f_1", name: "photo.png", createdAt: 1, size: bytes.length },
    ]);
    mocks.estimateStorageUsage.mockResolvedValue({ usage: 10_000, quota: 10_004 });
    const prepared = await prepareRestore(await backup({ withNewFields: true }));
    await expect(applyRestore(prepared, "merge")).resolves.toEqual({ filesRestored: 1 });
    expect(mocks.putFilesAndDataBulk).toHaveBeenCalledTimes(1);
  });

  it("full restore frees space from blobs removed by the same transaction", async () => {
    mocks.listFileBlobRecords.mockResolvedValue([
      { id: "f_1", name: "photo.png", createdAt: 1, size: bytes.length },
      { id: "f_extra", name: "extra.bin", createdAt: 1, size: 500 },
    ]);
    mocks.estimateStorageUsage.mockResolvedValue({ usage: 10_000, quota: 10_004 });
    const prepared = await prepareRestore(await backup({ withNewFields: true }));
    await expect(applyRestore(prepared, "full")).resolves.toEqual({ filesRestored: 1 });
  });
});

describe("presentation pictures", () => {
  it("finds a slide's picture inside the file", async () => {
    const { resolveSlideTarget } = await import("@/lib/pptxParser");
    expect(resolveSlideTarget("../media/image1.png")).toBe("ppt/media/image1.png");
    expect(resolveSlideTarget("/ppt/media/image2.jpg")).toBe("ppt/media/image2.jpg");
  });
});

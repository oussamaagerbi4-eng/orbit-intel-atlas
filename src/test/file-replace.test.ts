import "fake-indexeddb/auto";
import { Blob as NodeBlob } from "node:buffer";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { exportBackup } from "@/lib/backup";
import { getDB, getFileBlob, putData, putFileBlob } from "@/lib/fileStore";
import {
  hashBlob,
  listStoredFiles,
  replaceStoredFileContent,
  type StoredFile,
} from "@/lib/fileService";

const OriginalBlob = globalThis.Blob;
const OriginalFileReader = globalThis.FileReader;
Object.defineProperty(globalThis, "Blob", {
  value: NodeBlob,
  writable: true,
  configurable: true,
});
// jsdom's FileReader cannot read Node's Blob; test-file only reader for backups.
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
afterAll(() => {
  Object.defineProperty(globalThis, "Blob", {
    value: OriginalBlob,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, "FileReader", {
    value: OriginalFileReader,
    writable: true,
    configurable: true,
  });
});

const KEY = "storedFiles";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function resetDb() {
  const db = await getDB();
  await db.clear("files");
  await db.clear("data");
}

async function seed() {
  await resetDb();
  const oldTarget = new NodeBlob([bytes("old-target")], { type: DOCX_MIME });
  const other = new NodeBlob([bytes("other-content")], { type: "application/pdf" });
  const target: StoredFile = {
    id: "f_target",
    name: "report.docx",
    size: oldTarget.size,
    type: DOCX_MIME,
    hash: await hashBlob(oldTarget as unknown as Blob),
    moduleId: "report",
    folderId: "wf1",
    centerFolderId: "cf1",
    centerOnly: true,
    createdAt: 10,
    updatedAt: 20,
    favorite: true,
    notes: "keep notes",
    archived: true,
  };
  const otherMeta: StoredFile = {
    id: "f_other",
    name: "other.pdf",
    size: other.size,
    type: "application/pdf",
    hash: await hashBlob(other as unknown as Blob),
    moduleId: "workspace",
    folderId: null,
    createdAt: 1,
    updatedAt: 2,
    favorite: false,
    notes: "",
  };
  await putData(KEY, [target, otherMeta]);
  await putFileBlob("f_target", oldTarget as unknown as Blob, "report.docx");
  await putFileBlob("f_other", other as unknown as Blob, "other.pdf");
  return { target, otherMeta, oldTarget, other };
}

beforeEach(async () => {
  await resetDb();
});

describe("explicit external-edit replacement", () => {
  it("replaces blob/hash/size atomically while preserving identity and metadata", async () => {
    const { target, otherMeta, oldTarget, other } = await seed();
    const edited = new NodeBlob([bytes("edited-target-content")], {
      type: DOCX_MIME,
    });

    const result = await replaceStoredFileContent(
      "f_target",
      edited as unknown as Blob,
      "report.docx",
      { expectedHash: target.hash },
    );

    expect(result.ok).toBe(true);
    expect(result.unchanged).toBeUndefined();
    expect(result.file).toMatchObject({
      id: target.id,
      name: target.name,
      type: target.type,
      moduleId: target.moduleId,
      folderId: target.folderId,
      centerFolderId: target.centerFolderId,
      centerOnly: target.centerOnly,
      favorite: target.favorite,
      notes: target.notes,
      createdAt: target.createdAt,
      archived: target.archived,
      size: edited.size,
    });
    expect(result.file?.hash).not.toBe(target.hash);
    expect(result.file?.hash).toBe(await hashBlob(edited as unknown as Blob));
    expect(result.file?.updatedAt).toBeGreaterThan(target.updatedAt);

    const files = await listStoredFiles();
    expect(files.find((f) => f.id === "f_target")).toEqual(result.file);
    expect(files.find((f) => f.id === "f_other")).toEqual(otherMeta);

    const stored = await getFileBlob("f_target");
    expect(Array.from(new Uint8Array(await stored!.arrayBuffer()))).toEqual(
      Array.from(bytes("edited-target-content")),
    );
    const storedOther = await getFileBlob("f_other");
    expect(Array.from(new Uint8Array(await storedOther!.arrayBuffer()))).toEqual(
      Array.from(new Uint8Array(await other.arrayBuffer())),
    );
    expect(Array.from(new Uint8Array(await oldTarget.arrayBuffer()))).toEqual(
      Array.from(bytes("old-target")),
    );
  });

  it("reports unchanged content without rewriting metadata or blob", async () => {
    const { target } = await seed();
    const same = new NodeBlob([bytes("old-target")], { type: DOCX_MIME });
    const result = await replaceStoredFileContent(
      "f_target",
      same as unknown as Blob,
      "report.docx",
      { expectedHash: target.hash },
    );
    expect(result.ok).toBe(true);
    expect(result.unchanged).toBe(true);
    expect(await listStoredFiles()).toContainEqual(target);
  });

  it("rejects empty files, changed extensions, stale targets and missing records", async () => {
    const { target, otherMeta } = await seed();
    const before = await listStoredFiles();

    await expect(
      replaceStoredFileContent("f_target", new NodeBlob([]) as unknown as Blob, "report.docx"),
    ).resolves.toEqual({ ok: false, error: "empty" });

    await expect(
      replaceStoredFileContent(
        "f_target",
        new NodeBlob([bytes("new")], { type: "application/pdf" }) as unknown as Blob,
        "report.pdf",
      ),
    ).resolves.toEqual({ ok: false, error: "extension" });

    await expect(
      replaceStoredFileContent(
        "f_target",
        new NodeBlob([bytes("new")], { type: DOCX_MIME }) as unknown as Blob,
        "report.docx",
        { expectedHash: "stale-hash" },
      ),
    ).resolves.toEqual({ ok: false, error: "changed" });

    await expect(
      replaceStoredFileContent(
        "f_missing",
        new NodeBlob([bytes("new")], { type: DOCX_MIME }) as unknown as Blob,
        "report.docx",
      ),
    ).resolves.toEqual({ ok: false, error: "missing" });

    expect(await listStoredFiles()).toEqual(before);
    expect(await listStoredFiles()).toContainEqual(target);
    expect(await listStoredFiles()).toContainEqual(otherMeta);
  });

  it("refuses markerOwned internal files", async () => {
    const { target } = await seed();
    const marker: StoredFile = { ...target, id: "f_marker", name: "marker.jpg", markerOwned: true };
    await putData(KEY, [marker]);
    await expect(
      replaceStoredFileContent(
        "f_marker",
        new NodeBlob([bytes("new")], { type: "image/jpeg" }) as unknown as Blob,
        "marker.jpg",
      ),
    ).resolves.toEqual({ ok: false, error: "protected" });
  });

  it("keeps previous record and blob if the atomic write aborts", async () => {
    const { target } = await seed();
    const beforeFiles = await listStoredFiles();
    const edited = new NodeBlob([bytes("partial-write")], { type: DOCX_MIME });
    const originalPut = IDBObjectStore.prototype.put;
    let failedOnce = false;
    IDBObjectStore.prototype.put = function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      if (!failedOnce && this.name === "data") {
        failedOnce = true;
        throw new Error("simulated quota failure");
      }
      return originalPut.call(this, value, key);
    } as typeof IDBObjectStore.prototype.put;
    try {
      const result = await replaceStoredFileContent(
        "f_target",
        edited as unknown as Blob,
        "report.docx",
        { expectedHash: target.hash },
      );
      expect(result).toEqual({ ok: false, error: "failed" });
    } finally {
      IDBObjectStore.prototype.put = originalPut;
    }
    expect(failedOnce).toBe(true);
    expect(await listStoredFiles()).toEqual(beforeFiles);
    const stored = await getFileBlob("f_target");
    expect(Buffer.from(await stored!.arrayBuffer()).toString("utf8")).toBe("old-target");
  });

  it("keeps backup export valid with the updated hash and content", async () => {
    const { target } = await seed();
    const edited = new NodeBlob([bytes("backup-valid-edited")], {
      type: DOCX_MIME,
    });
    const result = await replaceStoredFileContent(
      "f_target",
      edited as unknown as Blob,
      "report.docx",
      { expectedHash: target.hash },
    );
    expect(result.ok).toBe(true);

    const pkg = JSON.parse(await (await exportBackup()).text()) as {
      files: Array<{ id: string; name: string; base64: string; sha256?: string }>;
    };
    const entry = pkg.files.find((f) => f.id === "f_target");
    expect(entry?.name).toBe("report.docx");
    expect(entry?.sha256).toBe(result.file?.hash);
    expect(Buffer.from(entry?.base64 ?? "", "base64").toString("utf8")).toBe("backup-valid-edited");
  });
});

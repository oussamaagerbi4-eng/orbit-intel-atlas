import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  deleteStoredFile,
  deleteStoredFilesBulk,
  importFile,
  moveStoredFilesBulk,
  retrieveFileBlob,
  updateStoredFile,
} from "@/lib/fileService";

// jsdom's Blob lacks arrayBuffer() and its window.crypto lacks subtle;
// Node's native Blob/File/crypto work with the real import path. Test-file only.
Object.defineProperty(globalThis, "Blob", { value: NodeBlob, writable: true, configurable: true });
if (!window.crypto?.subtle) {
  Object.defineProperty(window, "crypto", { value: globalThis.crypto, configurable: true });
}

// In-memory fake of the fileStore boundary: data records + blobs, with an
// atomic putFilesAndDataBulk (applies everything or, when failBulk is set,
// nothing — mirroring the real transaction contract).
const fake = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  files: new Map<string, { blob: Blob; name: string }>(),
  estimate: { usage: 0, quota: 0 },
  estimateFail: false,
  failPutData: false,
  failBulk: false,
  verifyNull: false,
  bulkCalls: 0,
}));

vi.mock("@/lib/fileStore", () => ({
  getData: async (key: string) =>
    fake.data.has(key) ? structuredClone(fake.data.get(key)) : null,
  putData: async (key: string, value: unknown) => {
    if (fake.failPutData) throw new Error("quota exceeded");
    fake.data.set(key, structuredClone(value));
  },
  getFileBlob: async (id: string) =>
    fake.verifyNull ? null : (fake.files.get(id)?.blob ?? null),
  deleteFileBlob: async (id: string) => {
    fake.files.delete(id);
  },
  putFileBlob: async () => {
    throw new Error("putFileBlob must not be used by importFile");
  },
  putFilesAndDataBulk: async (
    files: Array<{ id: string; blob: Blob; name: string }>,
    data: Array<{ id: string; value: unknown }>,
  ) => {
    fake.bulkCalls += 1;
    if (fake.failBulk) throw new Error("QuotaExceededError");
    for (const f of files) fake.files.set(f.id, { blob: f.blob, name: f.name });
    for (const d of data) fake.data.set(d.id, structuredClone(d.value));
  },
  deleteFilesAndDataBulk: async (
    fileIds: string[],
    data: Array<{ id: string; value: unknown }>,
  ) => {
    fake.bulkCalls += 1;
    if (fake.failBulk) throw new Error("QuotaExceededError");
    for (const id of fileIds) fake.files.delete(id);
    for (const d of data) fake.data.set(d.id, structuredClone(d.value));
  },
  listFileBlobRecords: async () =>
    [...fake.files.entries()].map(([id, r]) => ({
      id,
      name: r.name,
      createdAt: 0,
      size: r.blob.size,
    })),
  estimateStorageUsage: async () => {
    if (fake.estimateFail) throw new Error("estimate unavailable");
    return { ...fake.estimate };
  },
}));

function makeFile(name: string, content: string): File {
  return new NodeFile([content], name, { type: "text/plain" }) as unknown as File;
}

function storedList(): Array<{ id: string; name: string }> {
  return (fake.data.get("storedFiles") as Array<{ id: string; name: string }> | undefined) ?? [];
}

beforeEach(() => {
  vi.clearAllMocks();
  fake.data.clear();
  fake.files.clear();
  fake.estimate = { usage: 0, quota: 0 };
  fake.estimateFail = false;
  fake.failPutData = false;
  fake.failBulk = false;
  fake.verifyNull = false;
  fake.bulkCalls = 0;
  fake.data.set("storedFiles", []);
});

describe("importFile protection (R6 Phase 1)", () => {
  it("rejects on insufficient free space BEFORE hashing or writing anything", async () => {
    const file = makeFile("big.txt", "x".repeat(10_000));
    fake.estimate = { usage: 9_999_999, quota: 10_000_000 }; // ~0 free
    const res = await importFile(file, "workspace", null);
    expect(res.ok).toBe(false);
    expect(res.error).toContain("storage");
    expect(fake.bulkCalls).toBe(0);
    expect(fake.files.size).toBe(0);
    expect(storedList()).toHaveLength(0);
  });

  it("proceeds when the quota is unknown (0)", async () => {
    fake.estimate = { usage: 0, quota: 0 };
    const res = await importFile(makeFile("a.txt", "hello"), "workspace", null);
    expect(res.ok).toBe(true);
    expect(storedList().map((f) => f.name)).toEqual(["a.txt"]);
  });

  it("atomic transaction failure leaves previous records and blobs intact, with no orphan", async () => {
    const first = await importFile(makeFile("old.txt", "old content"), "workspace", null);
    expect(first.ok).toBe(true);
    const oldId = first.file!.id;

    fake.failBulk = true;
    const res = await importFile(makeFile("new.txt", "new content"), "workspace", null);
    expect(res.ok).toBe(false);
    // Previous data intact, nothing new persisted, no orphan blob.
    expect(storedList().map((f) => f.id)).toEqual([oldId]);
    expect([...fake.files.keys()]).toEqual([oldId]);
    expect((await fake.files.get(oldId)?.blob.text()) ?? "").toBe("old content");
  });

  it("post-write verification failure cleans up the new blob and restores the old list", async () => {
    const first = await importFile(makeFile("old.txt", "old content"), "workspace", null);
    expect(first.ok).toBe(true);
    const oldId = first.file!.id;

    fake.verifyNull = true;
    const res = await importFile(makeFile("new.txt", "new content"), "workspace", null);
    expect(res.ok).toBe(false);
    expect(storedList().map((f) => f.id)).toEqual([oldId]);
    expect([...fake.files.keys()]).toEqual([oldId]);
  });

  it("a failing storage estimate is treated as unknown quota and the import proceeds", async () => {
    fake.estimateFail = true;
    const res = await importFile(makeFile("a.txt", "hello"), "workspace", null);
    expect(res.ok).toBe(true);
    expect(storedList().map((f) => f.name)).toEqual(["a.txt"]);
  });

  it("failed metadata restore during verification cleanup keeps the new blob (recoverable orphan path)", async () => {
    const first = await importFile(makeFile("old.txt", "old content"), "workspace", null);
    expect(first.ok).toBe(true);
    const oldId = first.file!.id;

    // Verification read fails AND restoring the old metadata fails:
    // the cleanup must NOT delete the new blob (no record may point at
    // missing content); the pair stays consistent and recoverable.
    fake.verifyNull = true;
    fake.failPutData = true;
    const res = await importFile(makeFile("new.txt", "new content"), "workspace", null);
    expect(res.ok).toBe(false);
    expect(fake.files.size).toBe(2); // old blob + retained new blob
    expect([...fake.files.keys()]).toContain(oldId);
    expect(storedList().map((f) => f.name).sort()).toEqual(["new.txt", "old.txt"]);
  });

  it("concurrent imports in the same tab are serialized and lose no record", async () => {
    const [r1, r2] = await Promise.all([
      importFile(makeFile("one.txt", "content-one"), "workspace", null),
      importFile(makeFile("two.txt", "content-two"), "workspace", null),
    ]);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(storedList().map((f) => f.name).sort()).toEqual(["one.txt", "two.txt"]);
    expect(fake.files.size).toBe(2);
  });

  it("preserves duplicate detection by content hash", async () => {
    const first = await importFile(makeFile("a.txt", "same-bytes"), "workspace", null);
    expect(first.ok && !first.duplicate).toBe(true);
    const callsAfterFirst = fake.bulkCalls;

    const again = await importFile(makeFile("a-copy.txt", "same-bytes"), "workspace", null);
    expect(again.ok).toBe(true);
    expect(again.duplicate).toBe(true);
    expect(again.file?.id).toBe(first.file?.id);
    expect(fake.bulkCalls).toBe(callsAfterFirst); // nothing rewritten
    expect(storedList()).toHaveLength(1);
  });

  it("allowDuplicate creates an independent copy with its own blob (explicit user duplicate)", async () => {
    const first = await importFile(makeFile("deck.pptx", "same-bytes"), "presentation", null);
    expect(first.ok && !first.duplicate).toBe(true);

    const copy = await importFile(
      makeFile("deck (copy).pptx", "same-bytes"),
      "presentation",
      null,
      undefined,
      undefined,
      {
        allowDuplicate: true,
      },
    );
    expect(copy.ok).toBe(true);
    expect(copy.duplicate).toBeUndefined();
    expect(copy.file?.id).not.toBe(first.file?.id);
    expect(copy.file?.hash).toBe(first.file?.hash);
    expect(storedList()).toHaveLength(2);
    expect(fake.files.size).toBe(2);
    const copiedBlob = fake.files.get(copy.file!.id)?.blob;
    expect(copiedBlob).toBeTruthy();
    expect(await copiedBlob!.text()).toBe("same-bytes");
  });

  it("duplicate copy is independent: editing/deleting it leaves the original intact with no orphan blobs", async () => {
    const first = await importFile(makeFile("deck.pptx", "pptx-bytes"), "presentation", null);
    const copy = await importFile(
      makeFile("deck (copy).pptx", "pptx-bytes"),
      "presentation",
      null,
      undefined,
      undefined,
      { allowDuplicate: true },
    );
    expect(first.ok && copy.ok).toBe(true);
    expect(copy.file!.id).not.toBe(first.file!.id);

    await updateStoredFile(copy.file!.id, { name: "deck-edited.pptx", notes: "copy only" });
    const afterEdit = storedList() as unknown as Array<{ id: string; name: string; notes: string }>;
    const original = afterEdit.find((f) => f.id === first.file!.id)!;
    expect(original.name).toBe("deck.pptx");
    expect(original.notes).toBe("");
    expect(await (await retrieveFileBlob(copy.file!.id))!.text()).toBe("pptx-bytes");

    await deleteStoredFile(copy.file!.id);
    expect(storedList().map((f) => f.id)).toEqual([first.file!.id]);
    expect(await (await retrieveFileBlob(first.file!.id))!.text()).toBe("pptx-bytes");
    // No orphan blobs: stored blobs exactly match the surviving records.
    expect([...fake.files.keys()].sort()).toEqual(
      storedList()
        .map((f) => f.id)
        .sort(),
    );
  });

  it("allowDuplicate preserves centerFolderId/centerOnly on the independent copy", async () => {
    const first = await importFile(
      makeFile("deck.pptx", "center-bytes"),
      "workspace",
      null,
      "cf1",
      true,
    );
    expect(first.ok).toBe(true);
    const copy = await importFile(
      makeFile("deck (copy).pptx", "center-bytes"),
      "workspace",
      null,
      "cf1",
      true,
      { allowDuplicate: true },
    );
    expect(copy.ok && !copy.duplicate).toBe(true);
    expect(copy.file!.id).not.toBe(first.file!.id);
    expect(copy.file!.centerFolderId).toBe("cf1");
    expect(copy.file!.centerOnly).toBe(true);
    expect(await (await retrieveFileBlob(copy.file!.id))!.text()).toBe("center-bytes");
    expect(await (await retrieveFileBlob(first.file!.id))!.text()).toBe("center-bytes");
  });

  it("bulk delete is atomic: success removes records+blobs, failure removes nothing", async () => {
    const a = await importFile(makeFile("a.pptx", "aaa"), "presentation", null);
    const b = await importFile(makeFile("b.pptx", "bbb"), "presentation", null);
    const keep = await importFile(makeFile("keep.pptx", "keep"), "presentation", null);
    expect(a.ok && b.ok && keep.ok).toBe(true);

    fake.failBulk = true;
    await expect(deleteStoredFilesBulk([a.file!.id, b.file!.id])).rejects.toThrow(/QuotaExceeded/);
    expect(storedList()).toHaveLength(3);
    expect(fake.files.size).toBe(3);

    fake.failBulk = false;
    await deleteStoredFilesBulk([a.file!.id, b.file!.id]);
    expect(storedList().map((f) => f.id)).toEqual([keep.file!.id]);
    expect([...fake.files.keys()]).toEqual([keep.file!.id]);
    expect(await (await retrieveFileBlob(keep.file!.id))!.text()).toBe("keep");

    // Missing ids are validated before any deletion starts.
    await expect(deleteStoredFilesBulk([keep.file!.id, "missing-id"])).rejects.toThrow(/missing/i);
    expect(storedList().map((f) => f.id)).toEqual([keep.file!.id]);
    expect(fake.files.size).toBe(1);
  });

  it("bulk move updates all folders in one write; failure leaves every folder unchanged", async () => {
    const a = await importFile(makeFile("a.pptx", "aaa"), "presentation", "pf1");
    const b = await importFile(makeFile("b.pptx", "bbb"), "presentation", "pf1");
    expect(a.ok && b.ok).toBe(true);

    fake.failPutData = true;
    await expect(moveStoredFilesBulk([a.file!.id, b.file!.id], "pf2")).rejects.toThrow();
    const afterFail = storedList() as unknown as Array<{ id: string; folderId: string | null }>;
    expect(afterFail.find((f) => f.id === a.file!.id)?.folderId).toBe("pf1");
    expect(afterFail.find((f) => f.id === b.file!.id)?.folderId).toBe("pf1");

    fake.failPutData = false;
    const next = await moveStoredFilesBulk([a.file!.id, b.file!.id], "pf2");
    expect(next.find((f) => f.id === a.file!.id)?.folderId).toBe("pf2");
    expect(next.find((f) => f.id === b.file!.id)?.folderId).toBe("pf2");
    expect(await (await retrieveFileBlob(a.file!.id))!.text()).toBe("aaa");

    await expect(moveStoredFilesBulk(["missing-id"], null)).rejects.toThrow(/missing/i);
  });
});

import "fake-indexeddb/auto";
import { Blob as NodeBlob } from "node:buffer";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { exportBackup, importBackup } from "@/lib/backup";
import { loadAppData, type MapBookmark } from "@/lib/dataStore";
import { getDB, getFileBlob, putData } from "@/lib/fileStore";
import { importFile, listStoredFiles, retrieveFileBlob } from "@/lib/fileService";
import {
  MAX_MARKER_ATTACHMENT_BYTES,
  MAX_MARKER_PHOTO_BYTES,
  cleanupUnusedOwnedFiles,
  cleanupUnusedPhoto,
  photoUsedElsewhere,
  releaseMarkerPhotoUrl,
  resolveMarkerPhotoUrl,
  storeMarkerAttachment,
  storeMarkerPhoto,
  validateMarkerAttachmentFile,
  validateMarkerPhotoFile,
} from "@/lib/markerPhotos";

// jsdom's Blob does not survive fake-indexeddb's structured clone; Node's does.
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

const jpegBytes = new TextEncoder().encode("fake-jpeg-bytes");

function jpegFile(size = jpegBytes.byteLength): File {
  const bytes = size === jpegBytes.byteLength ? jpegBytes : new Uint8Array(size).fill(7);
  // jsdom's File lacks arrayBuffer() here; a Node Blob with a name carries
  // everything importFile/hashBlob need (size, type, name, arrayBuffer).
  const blob = new NodeBlob([bytes], { type: "image/jpeg" });
  Object.defineProperty(blob, "name", { value: "photo.jpg" });
  return blob as unknown as File;
}

async function resetDb() {
  const db = await getDB();
  await db.clear("files");
  await db.clear("data");
}

beforeEach(async () => {
  await resetDb();
  vi.restoreAllMocks();
});

describe("validateMarkerPhotoFile", () => {
  it("accepts a normal JPEG within the cap", () => {
    expect(validateMarkerPhotoFile(jpegFile())).toBeUndefined();
  });

  it("rejects files over 8MB", () => {
    expect(validateMarkerPhotoFile(jpegFile(MAX_MARKER_PHOTO_BYTES + 1))).toBe("too-large");
  });

  it("rejects unsupported MIME types", () => {
    expect(validateMarkerPhotoFile(new File(["x"], "notes.txt", { type: "text/plain" }))).toBe(
      "unsupported-type",
    );
    expect(validateMarkerPhotoFile(new File(["x"], "image.svg", { type: "image/svg+xml" }))).toBe(
      "unsupported-type",
    );
  });
});

describe("store + resolve + cache", () => {
  it("stores the blob locally, resolves a cached object URL, and revokes on release", async () => {
    let counter = 0;
    const createObjectURL = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation(() => `blob:fake-${++counter}`);
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    const stored = await storeMarkerPhoto(jpegFile());
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;

    const url1 = await resolveMarkerPhotoUrl(stored.photoId);
    const url2 = await resolveMarkerPhotoUrl(stored.photoId);
    expect(url1).toBe("blob:fake-1");
    expect(url2).toBe("blob:fake-1");
    expect(createObjectURL).toHaveBeenCalledTimes(1);

    releaseMarkerPhotoUrl(stored.photoId);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:fake-1");

    const url3 = await resolveMarkerPhotoUrl(stored.photoId);
    expect(url3).toBe("blob:fake-2");
  });

  it("resolves a missing blob to null (glyph fallback, never a broken image)", async () => {
    expect(await resolveMarkerPhotoUrl("f_missing")).toBeNull();
  });

  it("refuses oversized and unsupported files without storing anything", async () => {
    expect(await storeMarkerPhoto(jpegFile(MAX_MARKER_PHOTO_BYTES + 1))).toEqual({
      ok: false,
      reason: "too-large",
    });
    expect(await storeMarkerPhoto(new File(["x"], "a.txt", { type: "text/plain" }))).toEqual({
      ok: false,
      reason: "unsupported-type",
    });
    expect(await listStoredFiles()).toEqual([]);
  });
});

describe("shared photo cleanup", () => {
  it("keeps the blob while another marker uses it, deletes it when unused", async () => {
    const stored = await storeMarkerPhoto(jpegFile());
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;
    const pid = stored.photoId;
    const bookmarks: Array<Pick<MapBookmark, "id" | "photoId">> = [
      { id: "a", photoId: pid },
      { id: "b", photoId: pid },
    ];

    expect(photoUsedElsewhere(bookmarks, pid, "a")).toBe(true);
    // Removing marker A keeps the blob: marker B still references it.
    await cleanupUnusedPhoto(pid, bookmarks, "a");
    expect(await retrieveFileBlob(pid)).not.toBeNull();

    // Once no bookmark references it, the blob is deleted.
    await cleanupUnusedPhoto(pid, [], undefined);
    expect(await retrieveFileBlob(pid)).toBeNull();
    expect(await listStoredFiles()).toEqual([]);
  });
});

function namedBlob(content: string | Uint8Array, name: string, type: string): File {
  const blob = new NodeBlob([content], { type });
  Object.defineProperty(blob, "name", { value: name });
  return blob as unknown as File;
}

function namedJpeg(name: string): File {
  const blob = new NodeBlob([jpegBytes], { type: "image/jpeg" });
  Object.defineProperty(blob, "name", { value: name });
  return blob as unknown as File;
}

describe("user-file ownership (data-loss regression)", () => {
  it("storing a photo identical to a user's existing file never shares or deletes it", async () => {
    // A pre-existing user file with the same bytes as the marker photo.
    const userFile = namedJpeg("my-photo.jpg");
    const userImport = await importFile(userFile, "workspace", null);
    expect(userImport.ok).toBe(true);
    const userFileId = userImport.file!.id;

    // Marker photo store must NOT dedupe onto the user's file.
    const stored = await storeMarkerPhoto(jpegFile());
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;
    expect(stored.photoId).not.toBe(userFileId);

    // Cleaning up the marker photo leaves the user's file fully intact.
    await cleanupUnusedPhoto(stored.photoId, [], undefined);
    expect(await retrieveFileBlob(stored.photoId)).toBeNull();
    const surviving = await retrieveFileBlob(userFileId);
    expect(surviving).not.toBeNull();
    expect(Array.from(new Uint8Array(await surviving!.arrayBuffer()))).toEqual(
      Array.from(jpegBytes),
    );
    expect((await listStoredFiles()).map((f) => f.id)).toContain(userFileId);
  });

  it("cleanup never deletes legacy/unowned files even when markers stop referencing them", async () => {
    const userFile = namedJpeg("legacy.jpg");
    const userImport = await importFile(userFile, "workspace", null);
    expect(userImport.ok).toBe(true);
    const legacyId = userImport.file!.id;

    // Simulate an older marker that was linked to that user file (pre-fix dedupe).
    await cleanupUnusedPhoto(legacyId, [], undefined);
    expect(await retrieveFileBlob(legacyId)).not.toBeNull();
  });
});

describe("marker attachments (owned files)", () => {
  it("validates size cap and MIME types", () => {
    expect(
      validateMarkerAttachmentFile(new File(["x"], "big.pdf", { type: "application/pdf" })),
    ).toBeUndefined();
    expect(
      validateMarkerAttachmentFile({
        size: MAX_MARKER_ATTACHMENT_BYTES + 1,
        type: "application/pdf",
        name: "big.pdf",
      }),
    ).toBe("too-large");
    expect(
      validateMarkerAttachmentFile(
        new File(["x"], "setup.exe", { type: "application/x-msdownload" }),
      ),
    ).toBe("unsupported-type");
  });

  it("stores a unique owned copy even when identical bytes already exist as a user file", async () => {
    const userFile = namedJpeg("user-copy.jpg");
    const userImport = await importFile(userFile, "workspace", null);
    expect(userImport.ok).toBe(true);

    const stored = await storeMarkerAttachment(
      namedBlob("%PDF-fake", "doc.pdf", "application/pdf"),
    );
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;
    expect(stored.photoId).not.toBe(userImport.file!.id);
    const meta = (await listStoredFiles()).find((f) => f.id === stored.photoId);
    expect(meta?.markerOwned).toBe(true);

    await cleanupUnusedOwnedFiles([stored.photoId], [], undefined);
    expect(await retrieveFileBlob(stored.photoId)).toBeNull();
    expect(await retrieveFileBlob(userImport.file!.id)).not.toBeNull();
  });

  it("cleanupUnusedOwnedFiles respects photoIds/attachmentIds references from other markers", async () => {
    const stored = await storeMarkerAttachment(
      namedBlob("%PDF-fake", "shared.pdf", "application/pdf"),
    );
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;
    const bookmarks = [
      { id: "a", attachmentIds: [stored.photoId] },
      { id: "b", photoIds: [stored.photoId] },
    ];
    await cleanupUnusedOwnedFiles([stored.photoId], bookmarks, "a");
    expect(await retrieveFileBlob(stored.photoId)).not.toBeNull();
    await cleanupUnusedOwnedFiles([stored.photoId], [], undefined);
    expect(await retrieveFileBlob(stored.photoId)).toBeNull();
  });
});

describe("backup round-trip with marker photos (real IndexedDB)", () => {
  it("export → wipe → restore re-links photoId to the same bytes; old backups still load", async () => {
    const stored = await storeMarkerPhoto(jpegFile());
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;
    const photoId = stored.photoId;
    const extraPhoto = await storeMarkerPhoto(jpegFile());
    expect(extraPhoto.ok).toBe(true);
    if (!extraPhoto.ok) return;
    const attachment = await storeMarkerAttachment(
      namedBlob("%PDF-fake", "doc.pdf", "application/pdf"),
    );
    expect(attachment.ok).toBe(true);
    if (!attachment.ok) return;

    await putData("appData", {
      language: "ar",
      theme: "dark",
      bookmarks: [
        {
          id: "bm_photo",
          name: "With photo",
          lat: 36.8,
          lng: 10.18,
          zoom: 12,
          note: "",
          createdAt: 1,
          updatedAt: 1,
          photoId,
          photoIds: [extraPhoto.photoId],
          attachmentIds: [attachment.photoId],
          eventDate: "2026-12-20",
        },
        {
          id: "bm_plain",
          name: "Plain",
          lat: 36.81,
          lng: 10.19,
          zoom: 12,
          note: "",
          createdAt: 2,
          updatedAt: 2,
        },
      ],
    });

    const json = await (await exportBackup()).text();
    expect(JSON.parse(json).version).toBe(1);

    await resetDb();
    expect(await getFileBlob(photoId)).toBeNull();

    await importBackup(json, "full");
    const restored = await loadAppData();
    const restoredBm = restored.bookmarks.find((b) => b.id === "bm_photo");
    expect(restoredBm?.photoId).toBe(photoId);
    expect(restoredBm?.photoIds).toEqual([extraPhoto.photoId]);
    expect(restoredBm?.attachmentIds).toEqual([attachment.photoId]);
    expect(restoredBm?.eventDate).toBe("2026-12-20");
    expect(restored.bookmarks.find((b) => b.id === "bm_plain")?.photoId).toBeUndefined();
    const restoredAttachment = await retrieveFileBlob(attachment.photoId);
    expect(restoredAttachment).not.toBeNull();
    expect(new TextDecoder().decode(await restoredAttachment!.arrayBuffer())).toBe("%PDF-fake");

    const blob = await retrieveFileBlob(photoId);
    expect(blob).not.toBeNull();
    expect(Array.from(new Uint8Array(await blob!.arrayBuffer()))).toEqual(Array.from(jpegBytes));
  });
});

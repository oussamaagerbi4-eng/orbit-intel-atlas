import "fake-indexeddb/auto";
import { Blob as NodeBlob } from "node:buffer";
import { beforeEach, describe, expect, it } from "vitest";

import {
  exportBackup,
  importBackup,
  sha256Hex,
  BackupExportError,
} from "@/lib/backup";
import {
  getData,
  getDB,
  getFileBlob,
  listFileBlobIds,
  putData,
  putFileBlob,
} from "@/lib/fileStore";
import { loadAppData, type Folder } from "@/lib/dataStore";
import {
  getFileIntegrityReport,
  listStoredFiles,
  recoverOrphanFiles,
  removeMissingFileRecords,
  type StoredFile,
} from "@/lib/fileService";

// jsdom's Blob does not survive fake-indexeddb's structured clone and lacks
// arrayBuffer() here; Node's native Blob works with both. Test-file only.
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

const fileBytes = new TextEncoder().encode("report-body-123");

async function metaFor(id: string, name: string, bytes: Uint8Array): Promise<StoredFile> {
  return {
    id,
    name,
    size: bytes.byteLength,
    type: "text/plain",
    hash: await sha256Hex(bytes as Uint8Array<ArrayBuffer>),
    moduleId: "workspace",
    folderId: null,
    createdAt: 1,
    updatedAt: 1,
    favorite: false,
    notes: "",
  };
}

async function resetDb() {
  const db = await getDB();
  await db.clear("files");
  await db.clear("data");
}

async function seedLibrary() {
  await resetDb();
  const meta = await metaFor("f_1", "report.txt", fileBytes);
  await putData("appData", { language: "ar", theme: "dark", projects: [{ id: "p1" }] });
  await putData("storedFiles", [meta]);
  await putFileBlob(
    "f_1",
    new Blob([fileBytes], { type: "text/plain" }),
    "report.txt",
  );
  return meta;
}

beforeEach(async () => {
  await resetDb();
});

describe("backup round-trip against a real IndexedDB (fake-indexeddb)", () => {
  it("merge: export then wipe then import restores data and file bytes", async () => {
    await seedLibrary();
    const exported = await exportBackup();
    const json = await exported.text();
    expect(JSON.parse(json).version).toBe(1);

    await resetDb();
    expect(await getData("appData")).toBeNull();

    await expect(importBackup(json)).resolves.toEqual({ filesRestored: 1 });
    expect(await getData("appData")).toEqual({
      language: "ar",
      theme: "dark",
      projects: [{ id: "p1" }],
    });
    const restored = await getFileBlob("f_1");
    expect(restored).not.toBeNull();
    expect(Array.from(new Uint8Array(await restored!.arrayBuffer()))).toEqual(Array.from(fileBytes));
    expect((await listStoredFiles()).map((f) => f.name)).toEqual(["report.txt"]);
  });

  it("full: import removes local files/data absent from the backup", async () => {
    await seedLibrary();
    const json = await (await exportBackup()).text();

    await putData("extraKey", { stale: true });
    await putFileBlob("f_extra", new Blob(["x"]), "extra.bin");

    await importBackup(json, "full");
    expect(await getData("extraKey")).toBeNull();
    expect(await listFileBlobIds()).toEqual(["f_1"]);
  });

  it("export refuses a library with a missing blob, and the record can be removed explicitly", async () => {
    const meta = await metaFor("f_ghost", "ghost.txt", fileBytes);
    await putData("storedFiles", [meta]);

    await expect(exportBackup()).rejects.toMatchObject({
      name: "BackupExportError",
      problem: "missing",
    });

    const report = await getFileIntegrityReport();
    expect(report.missing.map((f) => f.id)).toEqual(["f_ghost"]);
    expect(report.orphans).toEqual([]);

    await expect(removeMissingFileRecords()).resolves.toBe(1);
    expect(await listStoredFiles()).toEqual([]);
    // Export now succeeds (empty library) instead of failing forever.
    const pkg = JSON.parse(await (await exportBackup()).text());
    expect(pkg.files).toEqual([]);
  });

  it("orphan blob: export refuses, recovery recreates its record, export then includes it", async () => {
    await putFileBlob(
      "f_orphan",
      new Blob([fileBytes], { type: "text/plain" }),
      "lost.pdf",
    );

    await expect(exportBackup()).rejects.toBeInstanceOf(BackupExportError);
    const before = await getFileIntegrityReport();
    expect(before.orphans.map((o) => [o.id, o.name])).toEqual([["f_orphan", "lost.pdf"]]);
    expect(before.missing).toEqual([]);

    await expect(recoverOrphanFiles()).resolves.toBe(1);
    const after = await getFileIntegrityReport();
    expect(after).toEqual({ missing: [], orphans: [] });

    const recovered = (await listStoredFiles())[0];
    expect(recovered?.name).toBe("lost.pdf");
    expect(recovered?.size).toBe(fileBytes.byteLength);
    expect(recovered?.type).toBe("application/pdf");

    const pkg = JSON.parse(await (await exportBackup()).text());
    expect(pkg.files.map((f: { name: string }) => f.name)).toEqual(["lost.pdf"]);
  });

  it("clean library reports no integrity issues", async () => {
    await seedLibrary();
    await expect(getFileIntegrityReport()).resolves.toEqual({ missing: [], orphans: [] });
  });

  it("File Center metadata, center-scope folders and marker-owned files survive backup round-trip", async () => {
    await resetDb();
    const bytesA = new TextEncoder().encode("center-doc");
    const bytesB = new TextEncoder().encode("marker-photo");
    const centerMeta: StoredFile = {
      ...(await metaFor("f_center", "center.docx", bytesA)),
      centerFolderId: "cf_1",
      centerOnly: true,
      moduleId: "workspace",
    };
    const markerMeta: StoredFile = {
      ...(await metaFor("f_marker", "marker.jpg", bytesB)),
      markerOwned: true,
      type: "image/jpeg",
    };
    const folder: Folder = {
      id: "cf_1",
      name: "Archive",
      parentId: null,
      scope: "center",
      createdAt: 10,
    };
    await putData("appData", { folders: [folder], language: "ar", theme: "dark" });
    await putData("storedFiles", [centerMeta, markerMeta]);
    await putFileBlob("f_center", new Blob([bytesA], { type: centerMeta.type }), "center.docx");
    await putFileBlob("f_marker", new Blob([bytesB], { type: "image/jpeg" }), "marker.jpg");

    const json = await (await exportBackup()).text();
    await resetDb();
    await expect(importBackup(json)).resolves.toEqual({ filesRestored: 2 });

    const restored = await listStoredFiles();
    expect(restored.find((f) => f.id === "f_center")).toMatchObject({
      centerFolderId: "cf_1",
      centerOnly: true,
      hash: centerMeta.hash,
      size: bytesA.byteLength,
    });
    expect(restored.find((f) => f.id === "f_marker")?.markerOwned).toBe(true);
    const restoredData = await loadAppData();
    expect(restoredData.folders).toContainEqual(folder);
    const blob = await getFileBlob("f_center");
    expect(Array.from(new Uint8Array(await blob!.arrayBuffer()))).toEqual(Array.from(bytesA));
  });

  it("older backups without File Center fields load at root while preserving module folders", async () => {
    await resetDb();
    const bytes = new TextEncoder().encode("legacy-doc");
    const legacyMeta = {
      ...(await metaFor("f_legacy", "legacy.docx", bytes)),
    };
    expect("centerFolderId" in legacyMeta).toBe(false);
    const legacyFolder: Folder = {
      id: "wf_1",
      name: "Workspace",
      parentId: null,
      scope: "workspace",
      createdAt: 1,
    };
    await putData("appData", { folders: [legacyFolder], language: "fr", theme: "light" });
    await putData("storedFiles", [legacyMeta]);
    await putFileBlob("f_legacy", new Blob([bytes], { type: legacyMeta.type }), "legacy.docx");

    const json = await (await exportBackup()).text();
    await resetDb();
    await expect(importBackup(json)).resolves.toEqual({ filesRestored: 1 });

    const [restored] = await listStoredFiles();
    expect(restored?.centerFolderId).toBeUndefined();
    const restoredData = await loadAppData();
    expect(restoredData.folders).toEqual([legacyFolder]);
  });
});

describe("saved Geo3D camera loading", () => {
  it("preserves a valid camera from stored app data", async () => {
    await putData("appData", {
      geoSettings: {
        baseLayer: "aerial",
        visibility: { markers: true, routes: true, polygons: true, tunisiaOverlay: true, customMaps: true },
        camera: { center: [10.5, 36.8], zoom: 9.25, pitch: 40, bearing: 15 },
      },
    });
    const data = await loadAppData();
    expect(data.geoSettings.camera).toEqual({
      center: [10.5, 36.8],
      zoom: 9.25,
      pitch: 40,
      bearing: 15,
    });
  });

  it("drops malformed camera values instead of breaking map startup", async () => {
    await putData("appData", {
      geoSettings: { camera: { center: [999, 999], zoom: 99, pitch: 500 } },
    });
    const data = await loadAppData();
    expect(data.geoSettings.camera).toBeUndefined();
  });

  it("older records without a camera still load with defaults", async () => {
    await putData("appData", { language: "fr", theme: "light" });
    const data = await loadAppData();
    expect(data.language).toBe("fr");
    expect(data.geoSettings.camera).toBeUndefined();
    expect(data.geoSettings.baseLayer).toBe("standard");
  });
});

describe("saved measurement unit preferences loading", () => {
  it("preserves valid distance/area preferences", async () => {
    await putData("appData", {
      geoSettings: { distanceUnit: "km", areaUnit: "ha" },
    });
    const data = await loadAppData();
    expect(data.geoSettings.distanceUnit).toBe("km");
    expect(data.geoSettings.areaUnit).toBe("ha");
  });

  it("records without unit fields (old installs/backups) default to auto", async () => {
    await putData("appData", { language: "fr", theme: "light" });
    const data = await loadAppData();
    expect(data.geoSettings.distanceUnit).toBe("auto");
    expect(data.geoSettings.areaUnit).toBe("auto");
  });

  it("invalid preference values safely default to auto (independently per field)", async () => {
    await putData("appData", {
      geoSettings: { distanceUnit: "yards", areaUnit: "km2" },
    });
    const data = await loadAppData();
    expect(data.geoSettings.distanceUnit).toBe("auto");
    expect(data.geoSettings.areaUnit).toBe("km2");

    await putData("appData", {
      geoSettings: { distanceUnit: "m", areaUnit: 42 },
    });
    const data2 = await loadAppData();
    expect(data2.geoSettings.distanceUnit).toBe("m");
    expect(data2.geoSettings.areaUnit).toBe("auto");

    await putData("appData", {
      geoSettings: { distanceUnit: null, areaUnit: "KM2" },
    });
    const data3 = await loadAppData();
    expect(data3.geoSettings.distanceUnit).toBe("auto");
    expect(data3.geoSettings.areaUnit).toBe("auto");
  });
});

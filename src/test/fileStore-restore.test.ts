import "fake-indexeddb/auto";
import { Blob as NodeBlob } from "node:buffer";
import { beforeEach, describe, expect, it } from "vitest";

// jsdom's Blob does not survive fake-indexeddb's structured clone; Node's
// native Blob does. Test-file only — production code keeps the global Blob.
Object.defineProperty(globalThis, "Blob", { value: NodeBlob, writable: true, configurable: true });

import {
  getData,
  getDB,
  getFileBlob,
  listFileBlobIds,
  putData,
  putFileBlob,
  putFilesAndDataBulk,
} from "@/lib/fileStore";

async function reset() {
  const db = await getDB();
  await db.clear("files");
  await db.clear("data");
}

async function seed() {
  await reset();
  await putData("appData", { marker: "original" });
  await putData("extraKey", { keep: true });
  await putFileBlob("f_keep", new Blob(["keep"], { type: "text/plain" }), "keep.txt");
  await putFileBlob("f_old", new Blob(["old"], { type: "text/plain" }), "old.txt");
}

beforeEach(async () => {
  await reset();
});

describe("putFilesAndDataBulk (atomic restore write)", () => {
  it("merge: writes blobs and data, keeps unlisted records", async () => {
    await seed();

    await putFilesAndDataBulk(
      [{ id: "f_new", blob: new Blob(["new"], { type: "text/plain" }), name: "new.txt" }],
      [{ id: "appData", value: { marker: "restored" } }],
    );

    expect(await getData("appData")).toEqual({ marker: "restored" });
    expect(await getData("extraKey")).toEqual({ keep: true });
    expect((await getFileBlob("f_new"))?.size).toBe(3);
    expect((await getFileBlob("f_keep"))?.size).toBe(4);
    expect((await listFileBlobIds()).sort()).toEqual(["f_keep", "f_new", "f_old"]);
  });

  it("full: deletes blobs and data keys absent from the backup, in the same transaction", async () => {
    await seed();

    await putFilesAndDataBulk(
      [{ id: "f_only", blob: new Blob(["only"], { type: "text/plain" }), name: "only.txt" }],
      [{ id: "appData", value: { marker: "restored" } }],
      { deleteMissing: true },
    );

    expect(await getData("appData")).toEqual({ marker: "restored" });
    expect(await getData("extraKey")).toBeNull();
    expect(await listFileBlobIds()).toEqual(["f_only"]);
    expect(await getFileBlob("f_keep")).toBeNull();
  });

  it("rolls back every write when one entry fails (no partial restore)", async () => {
    await seed();

    // A function value cannot be structured-cloned into IndexedDB: the data
    // put fails synchronously in the middle of the transaction.
    await expect(
      putFilesAndDataBulk(
        [
          { id: "f_keep", blob: new Blob(["OVERWRITTEN"], { type: "text/plain" }), name: "keep.txt" },
          { id: "f_new", blob: new Blob(["new"], { type: "text/plain" }), name: "new.txt" },
        ],
        [
          { id: "appData", value: { marker: "restored" } },
          { id: "broken", value: { fn: () => 1 } as unknown },
        ],
        { deleteMissing: true },
      ),
    ).rejects.toThrow();

    // Nothing from the failed transaction may be visible:
    expect(await getData("appData")).toEqual({ marker: "original" });
    expect(await getData("extraKey")).toEqual({ keep: true });
    expect((await getFileBlob("f_keep"))?.size).toBe(4);
    expect(await getFileBlob("f_new")).toBeNull();
    expect((await listFileBlobIds()).sort()).toEqual(["f_keep", "f_old"]);
  });
});

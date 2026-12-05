import { describe, expect, it } from "vitest";

import { BackupIntegrityError, prepareRestore, sha256Hex } from "@/lib/backup";
import { resolveSlideTarget } from "@/lib/pptxParser";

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

describe("presentation pictures", () => {
  it("finds a slide's picture inside the file", () => {
    expect(resolveSlideTarget("../media/image1.png")).toBe("ppt/media/image1.png");
    expect(resolveSlideTarget("/ppt/media/image2.jpg")).toBe("ppt/media/image2.jpg");
  });
});

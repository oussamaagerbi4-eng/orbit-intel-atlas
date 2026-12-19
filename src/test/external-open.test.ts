import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isNativePlatform: vi.fn(() => false),
  openFileOnAndroid: vi.fn(),
  retrieveFileBlob: vi.fn(),
  downloadBlob: vi.fn(async () => {}),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: mocks.isNativePlatform },
}));

vi.mock("@/lib/androidExternalOpen", () => ({
  openFileOnAndroid: mocks.openFileOnAndroid,
}));

vi.mock("@/lib/fileService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/fileService")>();
  return { ...actual, retrieveFileBlob: mocks.retrieveFileBlob };
});

vi.mock("@/lib/nativeSave", () => ({
  downloadBlob: mocks.downloadBlob,
}));

import {
  mimeForExternalOpen,
  openFileExternally,
  preferredAndroidPackageFor,
} from "@/lib/externalOpen";
import type { StoredFile } from "@/lib/fileService";

function makeFile(patch: Partial<StoredFile> = {}): StoredFile {
  return {
    id: "f_doc",
    name: "report.docx",
    size: 5,
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    hash: "hash-f_doc",
    moduleId: "workspace",
    folderId: null,
    createdAt: 1,
    updatedAt: 1,
    favorite: false,
    notes: "",
    ...patch,
  };
}

function setWebShare(
  share?: (data?: ShareData) => Promise<void>,
  canShare?: (data?: ShareData) => boolean,
) {
  Object.defineProperty(navigator, "share", {
    configurable: true,
    writable: true,
    value: share,
  });
  Object.defineProperty(navigator, "canShare", {
    configurable: true,
    writable: true,
    value: canShare,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isNativePlatform.mockReturnValue(false);
  mocks.downloadBlob.mockResolvedValue(undefined);
  mocks.retrieveFileBlob.mockResolvedValue(
    new Blob(["hello"], { type: "application/octet-stream" }),
  );
  mocks.openFileOnAndroid.mockResolvedValue({ status: "opened" });
  setWebShare(undefined, undefined);
  delete window.electronAPI;
});

afterEach(() => {
  setWebShare(undefined, undefined);
  delete window.electronAPI;
});

describe("external open MIME mapping", () => {
  it("maps supported Office, PDF, image and other types", () => {
    const cases: Array<[string, string]> = [
      ["letter.doc", "application/msword"],
      ["letter.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
      ["letter.rtf", "application/rtf"],
      ["letter.odt", "application/vnd.oasis.opendocument.text"],
      ["sheet.xls", "application/vnd.ms-excel"],
      ["sheet.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
      ["sheet.csv", "text/csv"],
      ["slides.ppt", "application/vnd.ms-powerpoint"],
      ["slides.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
      ["doc.pdf", "application/pdf"],
      ["photo.jpg", "image/jpeg"],
      ["photo.png", "image/png"],
      ["photo.webp", "image/webp"],
      ["photo.gif", "image/gif"],
      ["archive.zip", "application/zip"],
      ["notes.txt", "text/plain"],
    ];
    for (const [name, expected] of cases) {
      expect(mimeForExternalOpen({ name, type: "application/octet-stream" })).toBe(expected);
    }
  });

  it("falls back to stored/blob MIME for unknown extensions", () => {
    expect(mimeForExternalOpen({ name: "scan.tiff", type: "image/tiff" })).toBe("image/tiff");
    expect(
      mimeForExternalOpen(
        { name: "unknown.bin", type: "application/octet-stream" },
        new Blob([], { type: "application/x-custom" }),
      ),
    ).toBe("application/x-custom");
  });
});

describe("Android external open", () => {
  it("maps Office files to their Microsoft Android packages", () => {
    expect(preferredAndroidPackageFor("letter.docx")).toBe("com.microsoft.office.word");
    expect(preferredAndroidPackageFor("sheet.xlsx")).toBe("com.microsoft.office.excel");
    expect(preferredAndroidPackageFor("slides.pptx")).toBe("com.microsoft.office.powerpoint");
    expect(preferredAndroidPackageFor("scan.pdf")).toBeUndefined();
    expect(preferredAndroidPackageFor("photo.png")).toBeUndefined();
  });

  it("calls the native plugin with filename, base64 and MIME", async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    const result = await openFileExternally(makeFile());
    expect(result).toEqual({ status: "opened" });
    expect(mocks.openFileOnAndroid).toHaveBeenCalledWith({
      filename: "report.docx",
      data: "aGVsbG8=",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      preferredPackage: "com.microsoft.office.word",
    });
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
  });

  it("does not request an Office package for PDFs and images", async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    await openFileExternally(makeFile({ name: "scan.pdf", type: "application/pdf" }));
    expect(mocks.openFileOnAndroid).toHaveBeenLastCalledWith({
      filename: "scan.pdf",
      data: "aGVsbG8=",
      mimeType: "application/pdf",
    });
  });

  it("reports no compatible app gracefully", async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.openFileOnAndroid.mockResolvedValue({ status: "no-app" });
    await expect(openFileExternally(makeFile())).resolves.toEqual({
      status: "no-app",
    });
  });

  it("reports native plugin failure without pretending it opened", async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.openFileOnAndroid.mockRejectedValue(new Error("bridge failure"));
    await expect(openFileExternally(makeFile())).resolves.toEqual({
      status: "failed",
    });
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
  });

  it("refuses executable/script payloads before reading or opening them", async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    await expect(
      openFileExternally(makeFile({ name: "setup.exe", type: "application/octet-stream" })),
    ).resolves.toEqual({ status: "unsupported" });
    expect(mocks.retrieveFileBlob).not.toHaveBeenCalled();
    expect(mocks.openFileOnAndroid).not.toHaveBeenCalled();
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
  });

  it("refuses macro-enabled Office formats (pptm/docm/xlsm) before reading or opening them", async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    for (const name of ["deck.pptm", "doc.docm", "sheet.xlsm"]) {
      await expect(
        openFileExternally(makeFile({ name, type: "application/octet-stream" })),
      ).resolves.toEqual({ status: "unsupported" });
    }
    expect(mocks.retrieveFileBlob).not.toHaveBeenCalled();
    expect(mocks.openFileOnAndroid).not.toHaveBeenCalled();
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
  });

  it("reports missing blob and never opens or exposes markerOwned files", async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.retrieveFileBlob.mockResolvedValueOnce(null);
    await expect(openFileExternally(makeFile())).resolves.toEqual({
      status: "missing",
    });

    mocks.retrieveFileBlob.mockClear();
    await expect(openFileExternally(makeFile({ markerOwned: true }))).resolves.toEqual({
      status: "failed",
    });
    expect(mocks.retrieveFileBlob).not.toHaveBeenCalled();
    expect(mocks.openFileOnAndroid).not.toHaveBeenCalled();
  });
});

describe("Windows / Electron external open", () => {
  it("uses the secure preload bridge with filename and base64", async () => {
    const openExternalFile = vi.fn(async () => ({ status: "opened" }));
    window.electronAPI = { isElectron: true, openExternalFile };
    await expect(openFileExternally(makeFile())).resolves.toEqual({
      status: "opened",
    });
    expect(openExternalFile).toHaveBeenCalledWith("report.docx", "aGVsbG8=");
    expect(mocks.openFileOnAndroid).not.toHaveBeenCalled();
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
  });

  it("propagates no-app and failure states from the main process", async () => {
    const openExternalFile = vi
      .fn()
      .mockResolvedValueOnce({ status: "no-app" })
      .mockRejectedValueOnce(new Error("ipc failed"));
    window.electronAPI = { isElectron: true, openExternalFile };
    await expect(openFileExternally(makeFile())).resolves.toEqual({
      status: "no-app",
    });
    await expect(openFileExternally(makeFile())).resolves.toEqual({
      status: "failed",
    });
  });

  it("fails safely when the prefixed bridge is missing", async () => {
    window.electronAPI = { isElectron: true };
    await expect(openFileExternally(makeFile())).resolves.toEqual({
      status: "failed",
    });
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
  });
});

describe("Web external open", () => {
  it("uses Web Share with files when supported and never claims opened", async () => {
    const share = vi.fn(async (_data?: ShareData) => {});
    setWebShare(share, () => true);
    const result = await openFileExternally(makeFile());
    expect(result).toEqual({ status: "shared" });
    expect(share).toHaveBeenCalledTimes(1);
    const arg = share.mock.calls[0]?.[0];
    expect(arg?.files).toHaveLength(1);
    expect(arg?.files?.[0]).toBeInstanceOf(File);
    expect(arg?.files?.[0]?.name).toBe("report.docx");
    expect(arg?.files?.[0]?.type).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
  });

  it("downloads with explanation fallback when Web Share cannot share files", async () => {
    const share = vi.fn(async (_data?: ShareData) => {});
    setWebShare(share, () => false);
    await expect(openFileExternally(makeFile())).resolves.toEqual({
      status: "downloaded",
    });
    expect(share).not.toHaveBeenCalled();
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
  });

  it("downloads when navigator.share is unavailable", async () => {
    setWebShare(undefined, undefined);
    await expect(openFileExternally(makeFile())).resolves.toEqual({
      status: "downloaded",
    });
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
  });

  it("does not download when the user cancels Web Share", async () => {
    const abort = Object.assign(new Error("cancelled"), { name: "AbortError" });
    setWebShare(
      vi.fn(async (_data?: ShareData) => {
        throw abort;
      }),
      () => true,
    );
    await expect(openFileExternally(makeFile())).resolves.toEqual({
      status: "cancelled",
    });
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
  });

  it("falls back to download if Web Share rejects for another reason", async () => {
    setWebShare(
      vi.fn(async (_data?: ShareData) => {
        throw new Error("NotAllowedError");
      }),
      () => true,
    );
    await expect(openFileExternally(makeFile())).resolves.toEqual({
      status: "downloaded",
    });
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
  });

  it("reports download failure gracefully", async () => {
    mocks.downloadBlob.mockRejectedValueOnce(new Error("no DOM"));
    await expect(openFileExternally(makeFile())).resolves.toEqual({
      status: "failed",
    });
  });
});

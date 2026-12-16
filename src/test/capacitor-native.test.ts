import { beforeEach, describe, expect, it, vi } from "vitest";

import { handleBackButton, initCapacitorBackButton } from "@/lib/capacitorBack";
import { downloadBlob, saveBlobNative } from "@/lib/nativeSave";

const mocks = vi.hoisted(() => ({
  isNativePlatform: vi.fn(() => false),
  writeFile: vi.fn(async () => ({ uri: "file:///cache/report.png" })),
  share: vi.fn(async () => ({})),
  addListener: vi.fn(async () => ({ remove: async () => {} })),
  exitApp: vi.fn(async () => {}),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: mocks.isNativePlatform },
}));

vi.mock("@capacitor/filesystem", () => ({
  Filesystem: { writeFile: mocks.writeFile },
  Directory: { Cache: "CACHE" },
}));

vi.mock("@capacitor/share", () => ({
  Share: { share: mocks.share },
}));

vi.mock("@capacitor/app", () => ({
  App: { addListener: mocks.addListener, exitApp: mocks.exitApp },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isNativePlatform.mockReturnValue(false);
});

describe("handleBackButton", () => {
  it("goes back in the WebView history while something can go back", () => {
    const goBack = vi.fn();
    const exitApp = vi.fn();
    handleBackButton({ canGoBack: true, goBack, exitApp });
    expect(goBack).toHaveBeenCalledTimes(1);
    expect(exitApp).not.toHaveBeenCalled();
  });

  it("exits the app at the root (nothing left to go back to)", () => {
    const goBack = vi.fn();
    const exitApp = vi.fn();
    handleBackButton({ canGoBack: false, goBack, exitApp });
    expect(exitApp).toHaveBeenCalledTimes(1);
    expect(goBack).not.toHaveBeenCalled();
  });
});

describe("saveBlobNative", () => {
  it("does nothing on web (caller falls back to anchor download)", async () => {
    const handled = await saveBlobNative(new Blob(["hello"]), "x.txt");
    expect(handled).toBe(false);
    expect(mocks.writeFile).not.toHaveBeenCalled();
  });

  it("writes base64 via Filesystem and opens the share sheet on Android", async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    const handled = await saveBlobNative(new Blob(["hello"], { type: "text/plain" }), "x.txt");
    expect(handled).toBe(true);
    expect(mocks.writeFile).toHaveBeenCalledWith({
      path: "x.txt",
      directory: "CACHE",
      data: "aGVsbG8=",
    });
    expect(mocks.share).toHaveBeenCalledWith({
      title: "x.txt",
      url: "file:///cache/report.png",
    });
  });
});

describe("download fallback", () => {
  it("falls back to browser anchor download when native save fails", async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.writeFile.mockRejectedValueOnce(new Error("cache write failed"));
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fallback");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      await downloadBlob(new Blob(["hello"], { type: "text/plain" }), "report.txt");
      expect(createObjectURL).toHaveBeenCalled();
      expect(click).toHaveBeenCalled();
      expect(mocks.share).not.toHaveBeenCalled();
    } finally {
      createObjectURL.mockRestore();
      click.mockRestore();
    }
  });
});

describe("Electron save path", () => {
  it("saves through the preload bridge when running in Electron", async () => {
    const saveFile = vi.fn(async () => true);
    window.electronAPI = { isElectron: true, saveFile };
    try {
      const handled = await saveBlobNative(
        new Blob(["hello"], { type: "text/plain" }),
        "report.png",
      );
      expect(handled).toBe(true);
      expect(saveFile).toHaveBeenCalledWith("report.png", "aGVsbG8=");
      expect(mocks.writeFile).not.toHaveBeenCalled();
    } finally {
      delete window.electronAPI;
    }
  });
});

describe("initCapacitorBackButton", () => {
  it("is a no-op on web", async () => {
    await initCapacitorBackButton();
    expect(mocks.addListener).not.toHaveBeenCalled();
  });

  it("registers the back handler on Android and routes canGoBack", async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    const backSpy = vi.spyOn(window.history, "back").mockImplementation(() => {});
    await initCapacitorBackButton();
    expect(mocks.addListener).toHaveBeenCalledWith("backButton", expect.any(Function));

    const handler = (
      mocks.addListener.mock.calls[0] as unknown as [string, (e: { canGoBack: boolean }) => void]
    )[1];
    handler({ canGoBack: true });
    expect(backSpy).toHaveBeenCalled();
    expect(mocks.exitApp).not.toHaveBeenCalled();

    handler({ canGoBack: false });
    expect(mocks.exitApp).toHaveBeenCalled();
  });
});

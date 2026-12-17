import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const openFile = vi.fn();
  const registerPlugin = vi.fn(() => ({ openFile }));
  return { openFile, registerPlugin };
});

vi.mock("@capacitor/core", () => ({
  registerPlugin: mocks.registerPlugin,
}));

import { openFileOnAndroid } from "@/lib/androidExternalOpen";

describe("Android external open plugin bridge", () => {
  it("registers ExternalOpen and forwards openFile options", async () => {
    expect(mocks.registerPlugin).toHaveBeenCalledWith("ExternalOpen");
    mocks.openFile.mockResolvedValueOnce({ status: "opened" });
    await expect(
      openFileOnAndroid({
        filename: "a.pdf",
        data: "aGVsbG8=",
        mimeType: "application/pdf",
      }),
    ).resolves.toEqual({ status: "opened" });
    expect(mocks.openFile).toHaveBeenCalledWith({
      filename: "a.pdf",
      data: "aGVsbG8=",
      mimeType: "application/pdf",
    });
  });

  it("forwards the preferred Microsoft package when requested", async () => {
    mocks.openFile.mockResolvedValueOnce({ status: "no-app" });
    await expect(
      openFileOnAndroid({
        filename: "a.docx",
        data: "aGVsbG8=",
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        preferredPackage: "com.microsoft.office.word",
      }),
    ).resolves.toEqual({ status: "no-app" });
    expect(mocks.openFile).toHaveBeenLastCalledWith({
      filename: "a.docx",
      data: "aGVsbG8=",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      preferredPackage: "com.microsoft.office.word",
    });
  });
});

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MarkerPhotoPicker } from "@/components/MarkerPhotoPicker";
import { MAX_MARKER_PHOTO_BYTES } from "@/lib/markerPhotos";
import { t } from "@/lib/i18n";

const mocks = vi.hoisted(() => ({
  importFile: vi.fn(),
  retrieveFileBlob: vi.fn(),
}));

vi.mock("@/lib/fileService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/fileService")>();
  return {
    ...actual,
    importFile: mocks.importFile,
    retrieveFileBlob: mocks.retrieveFileBlob,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:preview");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  mocks.retrieveFileBlob.mockResolvedValue(new Blob(["x"], { type: "image/jpeg" }));
  mocks.importFile.mockResolvedValue({
    ok: true,
    file: { id: "f_new", name: "photo.jpg", size: 5, type: "image/jpeg" },
  });
});

function galleryInput(): HTMLInputElement {
  return screen.getByLabelText(t("ar", "choosePhoto")) as HTMLInputElement;
}

describe("MarkerPhotoPicker", () => {
  it("rejects an oversized photo with a clear message and never calls onChange", async () => {
    const onChange = vi.fn();
    render(<MarkerPhotoPicker lang="ar" onChange={onChange} />);
    const big = new File([new Uint8Array(MAX_MARKER_PHOTO_BYTES + 1)], "big.jpg", {
      type: "image/jpeg",
    });
    fireEvent.change(galleryInput(), { target: { files: [big] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(t("ar", "photoTooLarge"));
    expect(onChange).not.toHaveBeenCalled();
    expect(mocks.importFile).not.toHaveBeenCalled();
  });

  it("rejects an unsupported MIME type", async () => {
    const onChange = vi.fn();
    render(<MarkerPhotoPicker lang="ar" onChange={onChange} />);
    const txt = new File(["hello"], "notes.txt", { type: "text/plain" });
    fireEvent.change(galleryInput(), { target: { files: [txt] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(t("ar", "photoUnsupportedType"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("stores a valid photo and reports its id", async () => {
    const onChange = vi.fn();
    render(<MarkerPhotoPicker lang="ar" onChange={onChange} />);
    const good = new File(["jpeg-bytes"], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(galleryInput(), { target: { files: [good] } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("f_new"));
  });

  it("shows the current photo preview and removes it via the remove button", async () => {
    const onChange = vi.fn();
    render(<MarkerPhotoPicker lang="ar" photoId="f_existing" onChange={onChange} />);
    const img = await screen.findByRole("img", { hidden: true }).catch(() => null);
    // Preview img has empty alt; find it by src instead.
    await waitFor(() => {
      const found = document.querySelector('img[src="blob:preview"]');
      expect(found).not.toBeNull();
    });
    expect(img === null || img.getAttribute("src") === "blob:preview").toBe(true);

    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("ar", "removePhoto")) }));
    expect(onChange).toHaveBeenCalledWith(undefined);
  });
});

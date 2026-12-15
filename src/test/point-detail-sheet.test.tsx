import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider, useApp } from "@/context/AppContext";
import { PointDetailSheet } from "@/components/PointDetailSheet";
import { DEFAULT_GEO_SETTINGS, type AppData } from "@/lib/dataStore";
import { t } from "@/lib/i18n";
import { formatEventDateLabel } from "@/lib/mapReport";

const storeMocks = vi.hoisted(() => ({
  loadAppData: vi.fn(),
  saveAppData: vi.fn(),
  listStoredFiles: vi.fn(),
  saveStoredFiles: vi.fn(),
  retrieveFileBlob: vi.fn(),
  getStoredFile: vi.fn(),
  deleteStoredFile: vi.fn(),
}));

vi.mock("@/lib/dataStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dataStore")>();
  return { ...actual, loadAppData: storeMocks.loadAppData, saveAppData: storeMocks.saveAppData };
});

vi.mock("@/lib/fileService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/fileService")>();
  return {
    ...actual,
    listStoredFiles: storeMocks.listStoredFiles,
    saveStoredFiles: storeMocks.saveStoredFiles,
    retrieveFileBlob: storeMocks.retrieveFileBlob,
    getStoredFile: storeMocks.getStoredFile,
    deleteStoredFile: storeMocks.deleteStoredFile,
  };
});

function makeData(): AppData {
  return {
    folders: [],
    activity: [],
    projects: [],
    bookmarks: [
      {
        id: "bm1",
        name: "نقطة الحدث",
        lat: 36.8,
        lng: 10.18,
        zoom: 12,
        note: "ملاحظة الحدث المهمة",
        createdAt: 1,
        updatedAt: 1,
        category: "hq",
        icon: "eye",
        color: "#ef4444",
        iconSize: 40,
        eventDate: "2026-12-20",
        photoId: "f_main",
        photoIds: ["f_extra"],
        attachmentIds: ["f_att"],
      },
    ],
    routes: [],
    polygons: [],
    circles: [],
    geoFolders: [],
    customMaps: [],
    geoSettings: DEFAULT_GEO_SETTINGS,
    language: "ar",
    theme: "dark",
  };
}

let ctx!: ReturnType<typeof useApp>;
function Probe() {
  ctx = useApp();
  return <span data-testid="ready">{String(ctx.ready)}</span>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:photo-url");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  storeMocks.loadAppData.mockResolvedValue(makeData());
  storeMocks.listStoredFiles.mockResolvedValue([
    {
      id: "f_att",
      name: "report.pdf",
      size: 2048,
      type: "application/pdf",
      hash: "h",
      moduleId: "workspace",
      folderId: null,
      createdAt: 1,
      updatedAt: 1,
      favorite: false,
      notes: "",
      markerOwned: true,
    },
  ]);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.retrieveFileBlob.mockResolvedValue(new Blob(["x"], { type: "image/jpeg" }));
  storeMocks.getStoredFile.mockResolvedValue({
    id: "f_main",
    name: "main.jpg",
    size: 10,
    type: "image/jpeg",
    hash: "h",
    moduleId: "workspace",
    folderId: null,
    createdAt: 1,
    updatedAt: 1,
    favorite: false,
    notes: "",
    markerOwned: true,
  });
  storeMocks.deleteStoredFile.mockResolvedValue(undefined);
});

async function renderSheet() {
  const onClose = vi.fn();
  render(
    <AppProvider>
      <Probe />
      <PointDetailSheet bookmarkId="bm1" onClose={onClose} />
    </AppProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("ready")).toHaveTextContent("true"));
  return { onClose };
}

describe("PointDetailSheet", () => {
  it("shows title, category, event date, notes, photos and attachments in view mode", async () => {
    await renderSheet();
    expect(await screen.findByText("نقطة الحدث")).toBeTruthy();
    expect(screen.getByText(t("ar", "cat_hq"))).toBeTruthy();
    expect(screen.getByText(formatEventDateLabel("2026-12-20", "ar"))).toBeTruthy();
    expect(screen.getByText("ملاحظة الحدث المهمة")).toBeTruthy();
    expect(await screen.findByText("report.pdf")).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelectorAll('img[src="blob:photo-url"]').length).toBeGreaterThanOrEqual(
        2,
      ),
    );
  });

  it("edits fields in edit mode and persists them while preserving customizations", async () => {
    await renderSheet();
    fireEvent.click(await screen.findByText(t("ar", "edit")));

    const nameInput = await screen.findByLabelText(t("ar", "geoName"));
    fireEvent.change(nameInput, { target: { value: "اسم جديد" } });
    fireEvent.click(screen.getByRole("button", { name: t("ar", "save") }));

    await waitFor(() =>
      expect(ctx.data.bookmarks.find((b) => b.id === "bm1")).toMatchObject({
        name: "اسم جديد",
        category: "hq",
        icon: "eye",
        color: "#ef4444",
        iconSize: 40,
        eventDate: "2026-12-20",
        photoId: "f_main",
      }),
    );
  });

  it("deletes the point after confirmation and cleans up its owned photo", async () => {
    await renderSheet();
    fireEvent.click(await screen.findByText(t("ar", "delete")));
    expect(await screen.findByText(new RegExp(t("ar", "confirmDeleteItem")))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("ar", "confirm") }));

    await waitFor(() => expect(ctx.data.bookmarks.find((b) => b.id === "bm1")).toBeUndefined());
    await waitFor(() => expect(storeMocks.deleteStoredFile).toHaveBeenCalledWith("f_main"));
  });
});

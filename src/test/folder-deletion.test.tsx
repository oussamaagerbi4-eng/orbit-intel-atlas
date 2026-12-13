import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider } from "@/context/AppContext";
import { FileBrowser } from "@/components/FileBrowser";
import { DEFAULT_GEO_SETTINGS, type AppData, type Folder } from "@/lib/dataStore";
import type { StoredFile } from "@/lib/fileService";
import { t } from "@/lib/i18n";

// Radix DropdownMenu relies on pointer capture / scrollIntoView, which jsdom lacks.
beforeAll(() => {
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
});

const storeMocks = vi.hoisted(() => ({
  loadAppData: vi.fn(),
  saveAppData: vi.fn(),
  listStoredFiles: vi.fn(),
  saveStoredFiles: vi.fn(),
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
  };
});

const folderA: Folder = {
  id: "fa",
  name: "FolderA",
  parentId: null,
  scope: "workspace",
  createdAt: 1,
};
const folderB: Folder = {
  id: "fb",
  name: "FolderB",
  parentId: "fa",
  scope: "workspace",
  createdAt: 2,
};

function makeFile(id: string, name: string, folderId: string | null): StoredFile {
  return {
    id,
    name,
    size: 10,
    type: "text/plain",
    hash: `hash-${id}`,
    moduleId: "workspace",
    folderId,
    createdAt: 1,
    updatedAt: 2,
    favorite: false,
    notes: "",
  };
}

function makeData(): AppData {
  return {
    folders: [folderA, folderB],
    activity: [],
    projects: [],
    bookmarks: [],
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

/** Folder deletion now asks via the custom ConfirmDialog, not window.confirm. */
async function confirmFolderDelete() {
  fireEvent.click(await screen.findByRole("button", { name: t("ar", "confirm") }));
}

async function renderBrowser() {
  storeMocks.loadAppData.mockResolvedValue(makeData());
  storeMocks.listStoredFiles.mockResolvedValue([
    makeFile("f1", "in-a.txt", "fa"),
    makeFile("f2", "in-b.txt", "fb"),
    makeFile("f3", "root.txt", null),
  ]);
  const utils = render(
    <AppProvider>
      <FileBrowser module="workspace" accept="*" emptyKey="emptyWorkspace" icon={<span />} />
    </AppProvider>,
  );
  await screen.findByText("FolderA");
  await screen.findByText("root.txt");
  return utils;
}

function lastSavedFiles(): StoredFile[] {
  return storeMocks.saveStoredFiles.mock.calls.at(-1)?.[0] as StoredFile[];
}
function lastSavedData(): AppData {
  return storeMocks.saveAppData.mock.calls.at(-1)?.[0] as AppData;
}

beforeEach(() => {
  vi.clearAllMocks();
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
});

describe("folder deletion safety", () => {
  it("moves direct files and subfolders to the parent, deletes no file content, and removes only the folder", async () => {
    await renderBrowser();

    fireEvent.click(screen.getByLabelText(t("ar", "delete")));
    await confirmFolderDelete();
    await waitFor(() => expect(screen.queryByText("FolderA")).toBeNull());

    // Subfolder reparented to the root is now visible; the moved file is too.
    expect(screen.getByText("FolderB")).toBeTruthy();
    expect(screen.getByText("in-a.txt")).toBeTruthy();

    // Files write (reparent) happened before the folders write (removal).
    const filesOrder = storeMocks.saveStoredFiles.mock.invocationCallOrder.at(-1)!;
    const dataOrder = storeMocks.saveAppData.mock.invocationCallOrder.at(-1)!;
    expect(filesOrder).toBeLessThan(dataOrder);

    const savedFiles = lastSavedFiles();
    expect(savedFiles.find((f) => f.id === "f1")?.folderId).toBeNull();
    expect(savedFiles.find((f) => f.id === "f2")?.folderId).toBe("fb"); // untouched
    expect(savedFiles).toHaveLength(3); // no file record deleted

    const savedData = lastSavedData();
    expect(savedData.folders.map((f) => f.id)).toEqual(["fb"]);
    expect(savedData.folders[0]?.parentId).toBeNull();
  });

  it("does not delete the folder when saving the reparented files fails", async () => {
    await renderBrowser();
    storeMocks.saveStoredFiles.mockRejectedValueOnce(new Error("quota exceeded"));

    fireEvent.click(screen.getByLabelText(t("ar", "delete")));
    await confirmFolderDelete();
    await act(async () => {
      await Promise.resolve();
    });

    // Folder still there, and the folders write was never attempted.
    expect(screen.getByText("FolderA")).toBeTruthy();
    expect(storeMocks.saveAppData).not.toHaveBeenCalled();
  });

  it("when the folders write fails after files moved, storage keeps the folder (safe intermediate state)", async () => {
    await renderBrowser();
    storeMocks.saveAppData.mockRejectedValueOnce(new Error("quota exceeded"));

    fireEvent.click(screen.getByLabelText(t("ar", "delete")));
    await confirmFolderDelete();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Files were persisted reparented first…
    expect(lastSavedFiles().find((f) => f.id === "f1")?.folderId).toBeNull();
    // …and the only app-data write attempted was the rejected folders one,
    // so storage still contains FolderA (no dangling references written).
    expect(storeMocks.saveAppData).toHaveBeenCalledTimes(1);
    const attempted = storeMocks.saveAppData.mock.calls.at(-1)?.[0] as AppData;
    expect(attempted.folders.map((f) => f.id)).toEqual(["fb"]);
  });

  it("delete button is visible and tappable on touch sizes, and invisible-but-not-tappable regions do not trigger it", async () => {
    await renderBrowser();
    const trash = screen.getByLabelText(t("ar", "delete"));
    expect(trash.className).toContain("opacity-100");
    // Visibility follows hover capability, not screen width: landscape
    // phones (wide but touch-only) must still show the delete button.
    expect(trash.className).not.toContain("sm:opacity-0");
    expect(trash.className).toContain("[@media(hover:hover)]:opacity-0");
    expect(trash.className).toContain("[@media(hover:hover)]:group-hover:opacity-100");

    // The favorite star follows the same touch rule (visible without hover).
    const starClasses =
      screen.getAllByLabelText(t("ar", "pinFavorite"))[0]
        ?.querySelector("svg")
        ?.getAttribute("class")
        ?.split(" ") ?? [];
    expect(starClasses).toContain("[@media(hover:hover)]:opacity-0");
    expect(starClasses).not.toContain("opacity-0");

    // Tapping the folder name navigates into it without asking to delete.
    fireEvent.click(screen.getByText("FolderA"));
    expect(screen.queryByText(t("ar", "deleteFolderConfirm"))).toBeNull();
    expect(await screen.findByText("in-a.txt")).toBeTruthy();
    expect(screen.getByText("FolderB")).toBeTruthy();
  });

  it("folder card supports Enter and Space keyboard activation", async () => {
    await renderBrowser();
    const card = screen.getByText("FolderA").closest('[role="button"]')!;
    fireEvent.keyDown(card, { key: "Enter" });
    expect(await screen.findByText("in-a.txt")).toBeTruthy();

    // Back to root via breadcrumb, then Space re-enters.
    fireEvent.click(screen.getByText(t("ar", "root")));
    const cardAgain = screen.getByText("FolderA").closest('[role="button"]')!;
    fireEvent.keyDown(cardAgain, { key: " " });
    expect(await screen.findByText("in-a.txt")).toBeTruthy();
  });
});

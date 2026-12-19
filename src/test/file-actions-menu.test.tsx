import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider, useApp } from "@/context/AppContext";
import { FileBrowser } from "@/components/FileBrowser";
import { PresentationsPage } from "@/screens/PresentationsScreen";
import { isPresentationFile } from "@/lib/fileCenter";
import { DEFAULT_GEO_SETTINGS, type AppData } from "@/lib/dataStore";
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
  updateStoredFile: vi.fn(),
  deleteStoredFile: vi.fn(),
  deleteStoredFilesBulk: vi.fn(),
  moveStoredFilesBulk: vi.fn(),
  openFileExternally: vi.fn(),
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
    updateStoredFile: storeMocks.updateStoredFile,
    deleteStoredFile: storeMocks.deleteStoredFile,
    deleteStoredFilesBulk: storeMocks.deleteStoredFilesBulk,
    moveStoredFilesBulk: storeMocks.moveStoredFilesBulk,
  };
});

vi.mock("@/lib/externalOpen", () => ({
  openFileExternally: storeMocks.openFileExternally,
}));

const fileFixture: StoredFile = {
  id: "f_1",
  name: "briefing.pptx",
  size: 2048,
  type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  hash: "abc",
  moduleId: "presentation",
  folderId: null,
  createdAt: 1,
  updatedAt: 2,
  favorite: false,
  notes: "",
};

function makeData(language: "ar" | "fr"): AppData {
  return {
    folders: [],
    activity: [],
    projects: [],
    bookmarks: [],
    routes: [],
    polygons: [],
    circles: [],
    geoFolders: [],
    customMaps: [],
    geoSettings: DEFAULT_GEO_SETTINGS,
    language,
    theme: "dark",
  };
}

async function renderBrowser(language: "ar" | "fr") {
  storeMocks.loadAppData.mockResolvedValue(makeData(language));
  storeMocks.listStoredFiles.mockResolvedValue([fileFixture]);
  const utils = render(
    <AppProvider>
      <FileBrowser module="presentation" accept=".ppt,.pptx" emptyKey="emptyPresentations" icon={<span />} />
    </AppProvider>,
  );
  // File card renders once stored files load.
  await screen.findByText("briefing.pptx");
  return utils;
}

async function openMenu() {
  const trigger = screen.getByRole("button", { name: "Actions" });
  // Radix toggles on Enter/Space/ArrowDown keydown. (Its pointerdown path
  // needs a real PointerEvent button, which jsdom does not provide; pointer
  // interaction is covered separately by the outside-click test below.)
  fireEvent.keyDown(trigger, { key: "Enter" });
  return screen.findByRole("menu");
}

beforeEach(() => {
  vi.clearAllMocks();
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
  storeMocks.updateStoredFile.mockResolvedValue(undefined);
  storeMocks.deleteStoredFile.mockResolvedValue(undefined);
  storeMocks.deleteStoredFilesBulk.mockResolvedValue(undefined);
  storeMocks.moveStoredFilesBulk.mockImplementation(
    async (ids: string[], destination: string | null) => {
      const current = (await storeMocks.listStoredFiles()) as StoredFile[];
      return current.map((f) => (ids.includes(f.id) ? { ...f, folderId: destination } : f));
    },
  );
  storeMocks.openFileExternally.mockResolvedValue({ status: "opened" });
});

describe("FileActions Radix dropdown menu", () => {
  it("opens through a portal outside the card subtree with all eight actions (RTL/ar)", async () => {
    await renderBrowser("ar");
    expect(document.documentElement.dir).toBe("rtl");

    const menu = await openMenu();
    expect(document.body.contains(menu)).toBe(true);

    const card = screen.getByText("briefing.pptx").closest(".glass");
    expect(card).toBeTruthy();
    expect(card!.contains(menu)).toBe(false);

    for (const key of ["preview", "notes", "rename", "move", "duplicate", "info", "delete"] as const) {
      expect(screen.getByRole("menuitem", { name: new RegExp(t("ar", key)) })).toBeTruthy();
    }
    // No archive action in the presentation module (allowArchive not set).
    expect(screen.queryByRole("menuitem", { name: new RegExp(t("ar", "archive")) })).toBeNull();
  });

  it("selecting Rename invokes its callback (rename modal opens) and closes the menu", async () => {
    await renderBrowser("ar");
    await openMenu();

    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(t("ar", "rename")) }));

    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    const input = await screen.findByDisplayValue("briefing.pptx");
    expect(input).toBeTruthy();
  });

  it("outside click dismisses the menu", async () => {
    await renderBrowser("ar");
    await openMenu();

    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("Escape dismisses the menu", async () => {
    await renderBrowser("ar");
    await openMenu();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("renders French (LTR) labels and opens the menu", async () => {
    await renderBrowser("fr");
    expect(document.documentElement.dir).toBe("ltr");

    const menu = await openMenu();
    expect(document.body.contains(menu)).toBe(true);
    expect(screen.getByRole("menuitem", { name: new RegExp(t("fr", "rename")) })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: new RegExp(t("fr", "delete")) })).toBeTruthy();
  });

  it("Presentations: prominent open-in-PowerPoint button and menu item call externalOpen", async () => {
    storeMocks.loadAppData.mockResolvedValue(makeData("ar"));
    storeMocks.listStoredFiles.mockResolvedValue([fileFixture]);
    render(
      <AppProvider>
        <PresentationsPage />
      </AppProvider>,
    );
    await screen.findByText("briefing.pptx");

    const button = screen.getByRole("button", { name: new RegExp(t("ar", "openInPowerPoint")) });
    fireEvent.click(button);
    await waitFor(() =>
      expect(storeMocks.openFileExternally).toHaveBeenCalledWith(
        expect.objectContaining({ id: "f_1", name: "briefing.pptx" }),
      ),
    );

    const menu = await openMenu();
    expect(
      within(menu).getByRole("menuitem", { name: new RegExp(t("ar", "openInPowerPoint")) }),
    ).toBeTruthy();
  });

  it("storage failure on rename keeps the modal open and the old name (no false success)", async () => {
    await renderBrowser("ar");
    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole("menuitem", { name: new RegExp(t("ar", "rename")) }));
    const input = await screen.findByDisplayValue("briefing.pptx");

    storeMocks.updateStoredFile.mockRejectedValueOnce(new Error("quota exceeded"));
    fireEvent.change(input, { target: { value: "renamed.pptx" } });
    fireEvent.click(screen.getByRole("button", { name: t("ar", "save") }));

    await waitFor(() => expect(storeMocks.updateStoredFile).toHaveBeenCalled());
    // Modal stays open with the typed value; the card still shows the old name.
    expect(screen.getByDisplayValue("renamed.pptx")).toBeTruthy();
    expect(screen.getAllByText("briefing.pptx").length).toBeGreaterThan(0);
  });

  function ToastProbe() {
    const { toast } = useApp();
    return <span data-testid="toast">{toast ?? ""}</span>;
  }

  it("storage failure on move keeps the file in its folder, modal open, and shows saveFailed", async () => {
    const folder = {
      id: "pf1",
      name: "مجلد العروض",
      parentId: null,
      scope: "presentation" as const,
      createdAt: 1,
    };
    storeMocks.loadAppData.mockResolvedValue({ ...makeData("ar"), folders: [folder] });
    storeMocks.listStoredFiles.mockResolvedValue([{ ...fileFixture, folderId: "pf1" }]);
    render(
      <AppProvider>
        <FileBrowser
          module="presentation"
          accept=".ppt,.pptx"
          emptyKey="emptyPresentations"
          icon={<span />}
        />
        <ToastProbe />
      </AppProvider>,
    );
    await screen.findByText("مجلد العروض");
    fireEvent.click(screen.getByText("مجلد العروض"));
    await screen.findByText("briefing.pptx");

    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole("menuitem", { name: new RegExp(t("ar", "move")) }));
    const dialog = await screen.findByRole("dialog", { name: t("ar", "moveToFolder") });

    storeMocks.updateStoredFile.mockRejectedValueOnce(new Error("quota exceeded"));
    fireEvent.click(within(dialog).getByRole("button", { name: new RegExp(t("ar", "root")) }));

    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "saveFailed")),
    );
    expect(screen.getByRole("dialog", { name: t("ar", "moveToFolder") })).toBeTruthy();
    // Still inside the folder view: the failed move did not relocate the file.
    expect(screen.getAllByText("briefing.pptx").length).toBeGreaterThan(0);
  });

  it("storage failure on notes keeps previous text, modal open, and shows saveFailed", async () => {
    storeMocks.loadAppData.mockResolvedValue(makeData("ar"));
    storeMocks.listStoredFiles.mockResolvedValue([{ ...fileFixture, notes: "ملاحظة قديمة" }]);
    render(
      <AppProvider>
        <FileBrowser
          module="presentation"
          accept=".ppt,.pptx"
          emptyKey="emptyPresentations"
          icon={<span />}
        />
        <ToastProbe />
      </AppProvider>,
    );
    await screen.findByText("briefing.pptx");

    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole("menuitem", { name: new RegExp(t("ar", "notes")) }));
    const textarea = await screen.findByDisplayValue("ملاحظة قديمة");

    storeMocks.updateStoredFile.mockRejectedValueOnce(new Error("quota exceeded"));
    fireEvent.change(textarea, { target: { value: "نص جديد" } });
    fireEvent.click(screen.getByRole("button", { name: t("ar", "save") }));

    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "saveFailed")),
    );
    // Modal stays open with the typed text; cancel discards it.
    expect(screen.getByDisplayValue("نص جديد")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("ar", "cancel") }));

    const menuAgain = await openMenu();
    fireEvent.click(
      within(menuAgain).getByRole("menuitem", { name: new RegExp(t("ar", "notes")) }),
    );
    expect(await screen.findByDisplayValue("ملاحظة قديمة")).toBeTruthy();
  });

  it("storage failure on favorite toggle leaves the star unchanged", async () => {
    await renderBrowser("ar");
    const favButton = screen.getByRole("button", { name: t("ar", "pinFavorite") });
    storeMocks.updateStoredFile.mockRejectedValueOnce(new Error("quota exceeded"));
    fireEvent.click(favButton);
    await waitFor(() => expect(storeMocks.updateStoredFile).toHaveBeenCalled());
    const star = favButton.querySelector("svg");
    expect(star?.getAttribute("class") ?? "").not.toContain("fill-amber-400");
  });

  // --- Phase 3: discovery, folders, search, multi-select -------------------

  function pf(id: string, name: string, parentId: string | null = null) {
    return { id, name, parentId, scope: "presentation" as const, createdAt: 1 };
  }

  async function renderPresentationsCustom(
    files: StoredFile[],
    folders: ReturnType<typeof pf>[] = [],
    projects: AppData["projects"] = [],
  ) {
    storeMocks.loadAppData.mockResolvedValue({ ...makeData("ar"), folders, projects });
    storeMocks.listStoredFiles.mockResolvedValue(files);
    return render(
      <AppProvider>
        <PresentationsPage />
        <ToastProbe />
      </AppProvider>,
    );
  }

  function lastSavedFolders(): AppData["folders"] {
    const call = storeMocks.saveAppData.mock.calls.at(-1);
    return (call?.[0] as AppData | undefined)?.folders ?? [];
  }

  it("discovery: every non-centerOnly PPT/PPTX appears once; centerOnly and pptm stay out (Dashboard rule)", async () => {
    const files = [
      { ...fileFixture, id: "f_pres", name: "pres.pptx" },
      { ...fileFixture, id: "f_ws", name: "workspace.pptx", moduleId: "workspace" as const },
      { ...fileFixture, id: "f_center", name: "center.pptx", centerOnly: true },
      { ...fileFixture, id: "f_macro", name: "macro.pptm" },
      { ...fileFixture, id: "f_doc", name: "notes.docx" },
    ];
    await renderPresentationsCustom(files);
    await screen.findByText("pres.pptx");
    expect(screen.getByText("workspace.pptx")).toBeTruthy();
    expect(screen.queryByText("center.pptx")).toBeNull();
    expect(screen.queryByText("macro.pptm")).toBeNull();
    expect(screen.queryByText("notes.docx")).toBeNull();
    // Dashboard count uses the same helper, so it matches what is listed.
    expect(files.filter(isPresentationFile).map((f) => f.name)).toEqual([
      "pres.pptx",
      "workspace.pptx",
    ]);
  });

  it("search is folder-scoped inside a folder and global at root", async () => {
    const folder = pf("pf1", "مجلد العروض");
    await renderPresentationsCustom(
      [
        { ...fileFixture, id: "f_root", name: "عرض الجذر.pptx", folderId: null },
        { ...fileFixture, id: "f_in", name: "عرض المجلد.pptx", folderId: "pf1" },
      ],
      [folder],
    );
    await screen.findByText("عرض الجذر.pptx");
    const search = screen.getByPlaceholderText(t("ar", "searchPlaceholder"));
    fireEvent.change(search, { target: { value: "عرض" } });
    expect(screen.getByText("عرض الجذر.pptx")).toBeTruthy();
    expect(screen.getByText("عرض المجلد.pptx")).toBeTruthy();

    fireEvent.change(search, { target: { value: "" } });
    fireEvent.click(screen.getByText("مجلد العروض"));
    await screen.findByText("عرض المجلد.pptx");
    fireEvent.change(search, { target: { value: "عرض" } });
    await waitFor(() => expect(screen.queryByText("عرض الجذر.pptx")).toBeNull());
    expect(screen.getByText("عرض المجلد.pptx")).toBeTruthy();
  });

  it("folder rename validates empty/duplicate and saves the new name", async () => {
    await renderPresentationsCustom([{ ...fileFixture }], [pf("pf1", "قديم"), pf("pf2", "أخ")]);
    await screen.findByText("briefing.pptx");
    const tile = screen.getByText("قديم").closest(".glass")!;
    fireEvent.click(
      within(tile as HTMLElement).getByRole("button", { name: t("ar", "renameFolder") }),
    );
    const dialog = await screen.findByRole("dialog", { name: t("ar", "renameFolder") });
    const input = within(dialog).getByLabelText(t("ar", "folderName"));

    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "save") }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      t("ar", "invalidFolderName"),
    );

    fireEvent.change(input, { target: { value: "أخ" } });
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "save") }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      t("ar", "folderNameDuplicate"),
    );

    fireEvent.change(input, { target: { value: "جديد" } });
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "save") }));
    await waitFor(() => expect(lastSavedFolders().find((f) => f.id === "pf1")?.name).toBe("جديد"));
  });

  it("folder delete confirmation shows affected count; protected files block deletion", async () => {
    const folder = pf("pf1", "مجلد الحذف");
    const sub = pf("pf2", "فرعي", "pf1");
    const { unmount } = await renderPresentationsCustom(
      [
        { ...fileFixture },
        { ...fileFixture, id: "f_a", name: "a.pptx", folderId: "pf1" },
        { ...fileFixture, id: "f_b", name: "b.pptx", folderId: "pf1" },
      ],
      [folder, sub],
    );
    await screen.findByText("briefing.pptx");
    const tile = screen.getByText("مجلد الحذف").closest(".glass")!;
    fireEvent.click(within(tile as HTMLElement).getByRole("button", { name: t("ar", "delete") }));
    const dialog = await screen.findByRole("dialog", { name: t("ar", "confirmDelete") });
    expect(dialog).toHaveTextContent(t("ar", "deleteFolderMovedItems").replace("{count}", "3"));
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "cancel") }));
    unmount();

    await renderPresentationsCustom(
      [{ ...fileFixture, id: "f_prot", name: "محمي.pptx", folderId: "pf1", markerOwned: true }],
      [folder],
    );
    await screen.findByText("مجلد الحذف");
    const protTile = screen.getByText("مجلد الحذف").closest(".glass")!;
    fireEvent.click(
      within(protTile as HTMLElement).getByRole("button", { name: t("ar", "delete") }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "deleteProtected")),
    );
    expect(screen.queryByRole("dialog", { name: t("ar", "confirmDelete") })).toBeNull();
  });

  it("file rename rejects invalid names, extension changes, and duplicates; protected files cannot be renamed", async () => {
    await renderPresentationsCustom([
      { ...fileFixture },
      { ...fileFixture, id: "f_other", name: "other.pptx" },
    ]);
    await screen.findByText("briefing.pptx");
    const card = screen.getByText("briefing.pptx").closest(".glass")!;
    fireEvent.keyDown(within(card as HTMLElement).getByRole("button", { name: "Actions" }), {
      key: "Enter",
    });
    const menu = await screen.findByRole("menu");
    fireEvent.click(within(menu).getByRole("menuitem", { name: new RegExp(t("ar", "rename")) }));
    const dialog = await screen.findByRole("dialog", { name: t("ar", "rename") });
    const input = within(dialog).getByDisplayValue("briefing.pptx");

    fireEvent.change(input, { target: { value: "bad/name.pptx" } });
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "save") }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(t("ar", "invalidFileName"));

    fireEvent.change(input, { target: { value: "briefing.pdf" } });
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "save") }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      t("ar", "renameExtensionMismatch"),
    );

    fireEvent.change(input, { target: { value: "other.pptx" } });
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "save") }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      t("ar", "fileNameDuplicate"),
    );
    expect(storeMocks.updateStoredFile).not.toHaveBeenCalled();
  });

  it("protected (marker-owned) files cannot be renamed", async () => {
    await renderPresentationsCustom([{ ...fileFixture, markerOwned: true }]);
    await screen.findByText("briefing.pptx");
    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole("menuitem", { name: new RegExp(t("ar", "rename")) }));
    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "deleteProtected")),
    );
    expect(screen.queryByRole("dialog", { name: t("ar", "rename") })).toBeNull();
    expect(storeMocks.updateStoredFile).not.toHaveBeenCalled();
  });

  it("multi-select bulk move moves all selected files; storage failure keeps them and the dialog open", async () => {
    const folder = pf("pf1", "وجهة");
    const a = { ...fileFixture, id: "f_a", name: "a.pptx" };
    const b = { ...fileFixture, id: "f_b", name: "b.pptx" };

    await renderPresentationsCustom([a, b], [folder]);
    await screen.findByText("a.pptx");
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: a.pptx`));
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: b.pptx`));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("ar", "moveSelected")) }));
    const moveDialog = await screen.findByRole("dialog", { name: t("ar", "moveToFolder") });
    fireEvent.click(within(moveDialog).getByRole("button", { name: /وجهة/ }));
    await waitFor(() => expect(screen.queryByText("a.pptx")).toBeNull());
    expect(screen.queryByText("b.pptx")).toBeNull();
  });

  it("bulk move storage failure keeps files in place and the dialog open", async () => {
    const folder = pf("pf1", "وجهة");
    const a = { ...fileFixture, id: "f_a", name: "a.pptx" };
    await renderPresentationsCustom([a], [folder]);
    await screen.findByText("a.pptx");
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: a.pptx`));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("ar", "moveSelected")) }));
    const failDialog = await screen.findByRole("dialog", { name: t("ar", "moveToFolder") });
    storeMocks.moveStoredFilesBulk.mockRejectedValueOnce(new Error("quota exceeded"));
    fireEvent.click(within(failDialog).getByRole("button", { name: /وجهة/ }));
    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "saveFailed")),
    );
    expect(screen.getByRole("dialog", { name: t("ar", "moveToFolder") })).toBeTruthy();
    expect(screen.getAllByText("a.pptx").length).toBeGreaterThan(0);
  });

  it("bulk delete asks confirmation with count and deletes atomically in one call", async () => {
    await renderPresentationsCustom([
      { ...fileFixture, id: "f_a", name: "a.pptx" },
      { ...fileFixture, id: "f_b", name: "b.pptx" },
    ]);
    await screen.findByText("a.pptx");
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: a.pptx`));
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: b.pptx`));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${t("ar", "delete")}`) }));
    const dialog = await screen.findByRole("dialog", { name: t("ar", "confirmDelete") });
    expect(dialog).toHaveTextContent("(2)");

    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "confirm") }));
    await waitFor(() =>
      expect(storeMocks.deleteStoredFilesBulk).toHaveBeenCalledWith(["f_a", "f_b"]),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: t("ar", "confirmDelete") })).toBeNull(),
    );
  });

  it("bulk delete failure keeps selection and dialog, reports error, deletes nothing", async () => {
    await renderPresentationsCustom([
      { ...fileFixture, id: "f_a", name: "a.pptx" },
      { ...fileFixture, id: "f_b", name: "b.pptx" },
    ]);
    await screen.findByText("a.pptx");
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: a.pptx`));
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: b.pptx`));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${t("ar", "delete")}`) }));
    const dialog = await screen.findByRole("dialog", { name: t("ar", "confirmDelete") });

    storeMocks.deleteStoredFilesBulk.mockRejectedValueOnce(new Error("quota exceeded"));
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "confirm") }));

    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "saveFailed")),
    );
    expect(screen.getByRole("dialog", { name: t("ar", "confirmDelete") })).toBeTruthy();
    expect(screen.getAllByText("a.pptx").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: new RegExp(t("ar", "moveSelected")) })).toBeTruthy();
  });
});

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider, useApp } from "@/context/AppContext";
import { FileBrowser } from "@/components/FileBrowser";
import { PresentationsPage } from "@/screens/PresentationsScreen";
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
});

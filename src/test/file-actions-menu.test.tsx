import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider } from "@/context/AppContext";
import { FileBrowser } from "@/components/FileBrowser";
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
});

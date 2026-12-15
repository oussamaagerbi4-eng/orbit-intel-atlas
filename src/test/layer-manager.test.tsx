import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider, useApp } from "@/context/AppContext";
import { LayerManager } from "@/components/LayerManager";
import { DEFAULT_GEO_SETTINGS, type AppData } from "@/lib/dataStore";
import { t } from "@/lib/i18n";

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

function makeData(): AppData {
  return {
    folders: [],
    activity: [],
    projects: [],
    bookmarks: [
      {
        id: "bm-a",
        name: "علامة أ",
        lat: 36.8,
        lng: 10.18,
        zoom: 12,
        note: "",
        createdAt: 1,
        folderId: "gf-a",
      },
      {
        id: "bm-b",
        name: "علامة ب",
        lat: 36.81,
        lng: 10.19,
        zoom: 12,
        note: "",
        createdAt: 2,
        folderId: "gf-b",
      },
      { id: "bm-free", name: "علامة حرة", lat: 36.82, lng: 10.2, zoom: 12, note: "", createdAt: 3 },
    ],
    routes: [
      {
        id: "rt-b",
        name: "مسار ب",
        description: "",
        category: "general",
        color: "#22d3ee",
        style: "solid",
        points: [
          [36.8, 10.1],
          [36.9, 10.2],
        ],
        createdAt: 1,
        updatedAt: 1,
        folderId: "gf-b",
      },
    ],
    polygons: [],
    circles: [],
    geoFolders: [
      { id: "gf-a", name: "AlphaFolder", createdAt: 1 },
      { id: "gf-b", name: "BetaFolder", createdAt: 2, parentId: "gf-a" },
    ],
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
  storeMocks.loadAppData.mockResolvedValue(makeData());
  storeMocks.listStoredFiles.mockResolvedValue([]);
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
});

async function renderManager() {
  const onSelect = vi.fn();
  const onZoom = vi.fn();
  render(
    <AppProvider>
      <Probe />
      <LayerManager onSelect={onSelect} onZoom={onZoom} />
    </AppProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("ready")).toHaveTextContent("true"));
  return { onSelect, onZoom };
}

function lastSaved(): AppData {
  return storeMocks.saveAppData.mock.calls.at(-1)?.[0] as AppData;
}

describe("LayerManager timeline", () => {
  function monthName(monthIdx: number) {
    return new Intl.DateTimeFormat("ar-TN", { month: "short", timeZone: "UTC" }).format(
      new Date(Date.UTC(2026, monthIdx, 1)),
    );
  }

  it("starts disabled/hidden, persists enable + month selection, and clears month on re-click", async () => {
    await renderManager();
    const sw = await screen.findByRole("switch", { name: t("ar", "timeline") });
    expect(sw).toHaveAttribute("aria-checked", "false");
    // Month chips are not rendered while disabled.
    expect(screen.queryByRole("button", { name: monthName(11) })).toBeNull();

    fireEvent.click(sw);
    await waitFor(() =>
      expect(ctx.data.geoSettings.timeline).toMatchObject({ enabled: true, month: null }),
    );

    fireEvent.click(await screen.findByRole("button", { name: monthName(11) }));
    await waitFor(() =>
      expect(ctx.data.geoSettings.timeline).toMatchObject({ enabled: true, month: 12 }),
    );

    fireEvent.click(screen.getByRole("button", { name: monthName(11) }));
    await waitFor(() =>
      expect(ctx.data.geoSettings.timeline).toMatchObject({ enabled: true, month: null }),
    );

    // "Show undated" switch: ON by default, persists explicit OFF.
    const undatedSwitch = screen.getByRole("switch", { name: t("ar", "timelineShowUndated") });
    expect(undatedSwitch).toHaveAttribute("aria-checked", "true");
    fireEvent.click(undatedSwitch);
    await waitFor(() =>
      expect(ctx.data.geoSettings.timeline).toMatchObject({ enabled: true, showUndated: false }),
    );
  });
});

describe("LayerManager", () => {
  it("renders the nested tree with folders, items and ungrouped section", async () => {
    await renderManager();
    expect(await screen.findByText("AlphaFolder")).toBeTruthy();
    expect(screen.getByText("BetaFolder")).toBeTruthy();
    expect(screen.getByText("علامة ب")).toBeTruthy();
    expect(screen.getByText("مسار ب")).toBeTruthy();
    expect(screen.getByText("علامة حرة")).toBeTruthy();
    expect(screen.getByText(t("ar", "layerManagerUngrouped"))).toBeTruthy();
  });

  it("toggles folder and item visibility with persisted writes", async () => {
    await renderManager();
    await screen.findByText("AlphaFolder");

    fireEvent.click(screen.getByLabelText(`${t("ar", "hide")} AlphaFolder`));
    await waitFor(() =>
      expect(lastSaved().geoFolders.find((f) => f.id === "gf-a")?.hidden).toBe(true),
    );

    fireEvent.click(screen.getByLabelText(`${t("ar", "hide")} علامة حرة`));
    await waitFor(() =>
      expect(lastSaved().bookmarks.find((b) => b.id === "bm-free")?.hidden).toBe(true),
    );
  });

  it("creates a subfolder inside a folder and renames it inline", async () => {
    await renderManager();
    await screen.findByText("AlphaFolder");

    fireEvent.click(screen.getByLabelText(`${t("ar", "layerManagerAddSubfolder")} AlphaFolder`));
    await waitFor(() => {
      const created = lastSaved().geoFolders.find((f) => f.parentId === "gf-a");
      expect(created).toBeTruthy();
    });

    const input = await screen.findByDisplayValue(t("ar", "newFolder"));
    fireEvent.change(input, { target: { value: "فرع جديد" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(
        lastSaved().geoFolders.some((f) => f.parentId === "gf-a" && f.name === "فرع جديد"),
      ).toBe(true),
    );
  });

  it("moves an item between folders without changing its id", async () => {
    await renderManager();
    await screen.findByText("علامة حرة");

    fireEvent.click(screen.getByLabelText(`${t("ar", "layerManagerMoveTo")} علامة حرة`));
    fireEvent.click(await screen.findByRole("option", { name: "BetaFolder" }));

    await waitFor(() =>
      expect(lastSaved().bookmarks.find((b) => b.id === "bm-free")?.folderId).toBe("gf-b"),
    );
    expect(lastSaved().bookmarks.find((b) => b.id === "bm-free")?.name).toBe("علامة حرة");
  });

  it("move sheet for a folder excludes itself and its descendants (no cycles)", async () => {
    await renderManager();
    await screen.findByText("AlphaFolder");

    fireEvent.click(screen.getByLabelText(`${t("ar", "layerManagerMoveTo")} AlphaFolder`));
    // Root destination is offered; BetaFolder (descendant) must not be.
    expect(await screen.findByRole("option", { name: t("ar", "g3NoFolder") })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "BetaFolder" })).toBeNull();
  });

  it("deleting a folder reparents children and items safely (nothing lost)", async () => {
    await renderManager();
    await screen.findByText("AlphaFolder");

    fireEvent.click(screen.getByLabelText(`${t("ar", "delete")} AlphaFolder`));
    expect(
      await screen.findByText(new RegExp(t("ar", "layerManagerDeleteFolderMsg"))),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("ar", "confirm") }));

    await waitFor(() => {
      const saved = lastSaved();
      expect(saved.geoFolders.map((f) => f.id)).not.toContain("gf-a");
    });
    const saved = lastSaved();
    // Child folder became root-level; its items kept their folder.
    expect(saved.geoFolders.find((f) => f.id === "gf-b")?.parentId).toBeUndefined();
    expect(saved.bookmarks.find((b) => b.id === "bm-b")?.folderId).toBe("gf-b");
    // Items of the deleted folder are ungrouped, not deleted.
    expect(saved.bookmarks.find((b) => b.id === "bm-a")?.folderId).toBeUndefined();
    expect(saved.bookmarks).toHaveLength(3);
  });

  it("select and zoom callbacks fire with the item ref", async () => {
    const { onSelect, onZoom } = await renderManager();
    await screen.findByText("علامة ب");

    fireEvent.click(screen.getByText("علامة ب"));
    expect(onSelect).toHaveBeenCalledWith({ kind: "marker", id: "bm-b" });

    fireEvent.click(screen.getByLabelText(`${t("ar", "layerManagerZoom")} علامة ب`));
    expect(onZoom).toHaveBeenCalledWith({ kind: "marker", id: "bm-b" });
  });
});

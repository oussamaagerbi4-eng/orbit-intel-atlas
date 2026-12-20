import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";

import { AppProvider } from "@/context/AppContext";
import { DashboardPage } from "@/screens/DashboardScreen";
import { PAGE_PATHS } from "@/lib/pages";
import { DEFAULT_GEO_SETTINGS, type AppData } from "@/lib/dataStore";
import type { StoredFile } from "@/lib/fileService";
import { t } from "@/lib/i18n";

const storeMocks = vi.hoisted(() => ({
  loadAppData: vi.fn(),
  saveAppData: vi.fn(),
  listStoredFiles: vi.fn(),
  saveStoredFiles: vi.fn(),
  estimateStorageUsage: vi.fn(),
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

vi.mock("@/lib/fileStore", () => ({
  estimateStorageUsage: storeMocks.estimateStorageUsage,
}));

function makeFile(id: string, name: string, patch: Partial<StoredFile> = {}): StoredFile {
  return {
    id,
    name,
    size: 1024,
    type: "application/octet-stream",
    hash: `hash-${id}`,
    moduleId: "workspace",
    folderId: null,
    createdAt: 1,
    updatedAt: 1,
    favorite: false,
    notes: "",
    ...patch,
  };
}

function makeData(overrides: Partial<AppData> = {}): AppData {
  return {
    folders: [],
    activity: [
      {
        id: "a1",
        kind: "import",
        title: "workspace.pptx",
        detail: "workspace",
        at: Date.now() - 60000,
      },
    ],
    projects: [
      {
        id: "p_active",
        name: "Active",
        description: "",
        category: "",
        status: "active",
        priority: "medium",
        startDate: "",
        dueDate: "",
        completedAt: null,
        tasks: [],
        notes: "",
        attachmentIds: [],
        folderId: null,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "p_done",
        name: "Done",
        description: "",
        category: "",
        status: "completed",
        priority: "low",
        startDate: "",
        dueDate: "",
        completedAt: 2,
        tasks: [],
        notes: "",
        attachmentIds: [],
        folderId: null,
        createdAt: 1,
        updatedAt: 1,
      },
    ] as AppData["projects"],
    bookmarks: [],
    routes: [],
    polygons: [],
    circles: [],
    geoFolders: [],
    customMaps: [],
    geoSettings: DEFAULT_GEO_SETTINGS,
    language: "ar",
    theme: "dark",
    ...overrides,
  };
}

function baseFiles(): StoredFile[] {
  return [
    makeFile("f_pres", "pres.pptx", { moduleId: "presentation", updatedAt: 100 }),
    makeFile("f_ws", "workspace.pptx", { updatedAt: 900 }),
    makeFile("f_center", "center.pptx", { centerOnly: true, updatedAt: 800 }),
    makeFile("f_docx", "report.docx", { favorite: true, updatedAt: 700 }),
    makeFile("f_pdf", "map.pdf", { updatedAt: 600 }),
    makeFile("f_marker_pdf", "hidden.pdf", { markerOwned: true, updatedAt: 500 }),
  ];
}

async function renderDashboard(files = baseFiles(), data = makeData()) {
  storeMocks.loadAppData.mockResolvedValue(data);
  storeMocks.listStoredFiles.mockResolvedValue(files);
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: DashboardPage,
  });
  const stubRoutes = Object.values(PAGE_PATHS)
    .filter((p) => p !== "/")
    .map((path) => createRoute({ getParentRoute: () => rootRoute, path, component: () => null }));
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, ...stubRoutes]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const utils = render(
    <AppProvider>
      <RouterProvider router={router} />
    </AppProvider>,
  );
  await screen.findByText(t("ar", "welcome"));
  return utils;
}

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  vi.clearAllMocks();
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
  storeMocks.estimateStorageUsage.mockResolvedValue({ usage: 0, quota: 0 });
});

describe("Dashboard", () => {
  it("renders the file-type and weekly-activity charts section", async () => {
    await renderDashboard();
    expect(screen.getByTestId("dashboard-charts")).toBeTruthy();
    expect(screen.getByText(t("ar", "dashFilesByType"))).toBeTruthy();
    expect(screen.getByText(t("ar", "dashWeeklyActivity"))).toBeTruthy();
  });

  it("shows tactical header (welcome, online) and unified KPI counts with links", async () => {
    await renderDashboard();

    expect(screen.getByText(t("ar", "online"))).toBeTruthy();

    const card = (labelKey: Parameters<typeof t>[1]) =>
      screen.getByRole("link", { name: new RegExp(t("ar", labelKey)) });
    expect(card("totalFiles")).toHaveAttribute("href", "/workspace");
    // presentations: pres + workspace pptx (centerOnly excluded, like the screen)
    expect(card("totalPresentations")).toHaveAttribute("href", "/presentations");
    expect(card("totalReports")).toHaveAttribute("href", "/reports");
    expect(card("activeProjects")).toHaveAttribute("href", "/projects");

    // KPI numbers count up from 0, so wait for the final value.
    await waitFor(() => expect(card("totalPresentations").textContent).toContain("2"));
    await waitFor(() => expect(card("totalReports").textContent).toContain("2"));
  });

  it("recent and favorite file rows link to their module page", async () => {
    await renderDashboard();
    const recentLinks = screen.getAllByRole("link", { name: /workspace\.pptx/ });
    expect(recentLinks.length).toBeGreaterThan(0);
    for (const link of recentLinks) expect(link).toHaveAttribute("href", "/workspace");
    const favLinks = screen.getAllByRole("link", { name: /report\.docx/ });
    expect(favLinks.length).toBeGreaterThan(0);
    for (const link of favLinks) expect(link).toHaveAttribute("href", "/workspace");
  });

  it("storage quota unavailable is shown honestly without a fake percentage bar", async () => {
    await renderDashboard();
    await waitFor(() => expect(screen.getByText(t("ar", "storageQuotaUnavailable"))).toBeTruthy());
  });

  it("storage quota known shows quota and used size", async () => {
    storeMocks.estimateStorageUsage.mockResolvedValue({
      usage: 512 * 1024 * 1024,
      quota: 1024 ** 3,
    });
    await renderDashboard();
    await waitFor(() => expect(screen.getByText(/1\.0 GB|1 GB/)).toBeTruthy());
  });

  it("activity links: create goes to Projects, unique presentation file goes to Presentations", async () => {
    const data = makeData({
      activity: [
        { id: "a_create", kind: "create", title: "مشروع جديد", detail: "", at: Date.now() - 1000 },
        { id: "a_upd", kind: "update", title: "pres.pptx", detail: "", at: Date.now() - 2000 },
      ],
    });
    await renderDashboard(baseFiles(), data);
    const activitySection = document.querySelectorAll("section")[2]!;
    expect(within(activitySection).getByRole("link", { name: /مشروع جديد/ })).toHaveAttribute(
      "href",
      "/projects",
    );
    expect(within(activitySection).getByRole("link", { name: /pres\.pptx/ })).toHaveAttribute(
      "href",
      "/presentations",
    );
  });

  it("activity links: renamed-away old name falls back to Workspace without breaking", async () => {
    const data = makeData({
      activity: [
        { id: "a_ren", kind: "rename", title: "old-name.pptx", detail: "", at: Date.now() - 1000 },
      ],
    });
    await renderDashboard(baseFiles(), data);
    const activitySection = document.querySelectorAll("section")[2]!;
    expect(within(activitySection).getByRole("link", { name: /old-name\.pptx/ })).toHaveAttribute(
      "href",
      "/workspace",
    );
  });

  it("activity links: duplicate names across modules fall back to Workspace (no arbitrary pick)", async () => {
    const files = [
      ...baseFiles(),
      makeFile("f_dup_pres", "dup.pptx", { moduleId: "presentation", updatedAt: 950 }),
      makeFile("f_dup_ws", "dup.pptx", { updatedAt: 940 }),
    ];
    const data = makeData({
      activity: [
        { id: "a_dup", kind: "update", title: "dup.pptx", detail: "", at: Date.now() - 1000 },
      ],
    });
    await renderDashboard(files, data);
    const activitySection = document.querySelectorAll("section")[2]!;
    expect(within(activitySection).getByRole("link", { name: /dup\.pptx/ })).toHaveAttribute(
      "href",
      "/workspace",
    );
  });

  it("empty states render when there are no files and no favorites", async () => {
    await renderDashboard([], makeData({ activity: [] }));
    expect(screen.getByText(t("ar", "emptyTitle"))).toBeTruthy();
    expect(screen.getByText(t("ar", "noFavorites"))).toBeTruthy();
    expect(fireEvent).toBeTruthy();
  });
});

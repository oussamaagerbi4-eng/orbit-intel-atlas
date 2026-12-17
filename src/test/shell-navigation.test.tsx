import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider } from "@/context/AppContext";
import { Shell } from "@/components/Shell";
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

function renderShell() {
  const rootRoute = createRootRoute({
    component: () => (
      <Shell>
        <Outlet />
      </Shell>
    ),
  });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <div>home page</div>,
  });
  const geo3dRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/geo3d",
    component: () => <div>geo3d page</div>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, geo3dRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(
    <AppProvider>
      <RouterProvider router={router} />
    </AppProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  storeMocks.loadAppData.mockResolvedValue({
    folders: [],
    activity: [],
    projects: [],
    bookmarks: [],
    routes: [],
    polygons: [],
    circles: [],
    geoFolders: [],
    customMaps: [],
    geoSettings: {
      baseLayer: "standard",
      visibility: {
        markers: true,
        routes: true,
        polygons: true,
        tunisiaOverlay: true,
        customMaps: true,
      },
    },
    language: "ar",
    theme: "dark",
  });
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.listStoredFiles.mockResolvedValue([]);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
});

describe("Shell navigation (Geo3D visibility)", () => {
  it("desktop sidebar contains the Geo3D link and scrolls vertically", async () => {
    renderShell();
    const link = await screen.findByRole("link", { name: new RegExp(t("ar", "geo3d")) });
    expect(link).toHaveAttribute("href", "/geo3d");

    // The File Center feature was removed: no /files navigation link remains.
    expect(screen.queryAllByRole("link", { name: new RegExp(t("ar", "fileCenter")) })).toHaveLength(
      0,
    );
    expect(screen.queryByRole("link", { name: new RegExp(t("ar", "reports")) })).toBeTruthy();

    const desktopAside = document.querySelector("aside");
    expect(desktopAside?.className).toContain("overflow-y-auto");
    expect(desktopAside?.className).toContain("lg:flex");

    // The header title is never truncated on narrow screens.
    expect(screen.getByRole("heading", { level: 1 }).className).not.toContain("truncate");
  });

  it("mobile drawer contains the Geo3D link, scrolls vertically, and navigates to /geo3d", async () => {
    renderShell();
    await screen.findByRole("link", { name: new RegExp(t("ar", "geo3d")) });

    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));

    const links = await screen.findAllByRole("link", { name: new RegExp(t("ar", "geo3d")) });
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const l of links) expect(l).toHaveAttribute("href", "/geo3d");

    const asides = document.querySelectorAll("aside");
    const drawerAside = asides[asides.length - 1];
    expect(drawerAside?.className).toContain("overflow-y-auto");

    fireEvent.click(links[links.length - 1]!);
    await waitFor(() => expect(screen.getByText("geo3d page")).toBeTruthy());
  });
});

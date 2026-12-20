import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider, useApp } from "@/context/AppContext";
import { ReportsPage } from "@/screens/ReportsScreen";
import { DEFAULT_GEO_SETTINGS, type AppData, type Project } from "@/lib/dataStore";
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
  importFile: vi.fn(),
  deleteStoredFile: vi.fn(),
  deleteStoredFilesBulk: vi.fn(),
  moveStoredFilesBulk: vi.fn(),
  downloadStoredFile: vi.fn(),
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
    importFile: storeMocks.importFile,
    deleteStoredFile: storeMocks.deleteStoredFile,
    deleteStoredFilesBulk: storeMocks.deleteStoredFilesBulk,
    moveStoredFilesBulk: storeMocks.moveStoredFilesBulk,
    downloadStoredFile: storeMocks.downloadStoredFile,
  };
});

vi.mock("@/lib/externalOpen", () => ({
  openFileExternally: storeMocks.openFileExternally,
}));

const project: Project = {
  id: "p1",
  name: "مشروع",
  description: "",
  category: "",
  status: "active",
  priority: "medium",
  startDate: "",
  dueDate: "",
  completedAt: null,
  tasks: [],
  notes: "",
  attachmentIds: ["f_xlsx"],
  folderId: null,
  createdAt: 1,
  updatedAt: 1,
};

function makeData(overrides: Partial<AppData> = {}): AppData {
  return {
    folders: [],
    activity: [],
    projects: [project],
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

function makeFile(id: string, name: string, patch: Partial<StoredFile> = {}): StoredFile {
  return {
    id,
    name,
    size: 1024,
    type: "application/octet-stream",
    hash: `hash-${id}`,
    moduleId: "workspace",
    folderId: null,
    createdAt: 10,
    updatedAt: 10,
    favorite: false,
    notes: "",
    ...patch,
  };
}

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function baseFiles(): StoredFile[] {
  return [
    makeFile("f_doc", "تقرير.docx", { type: DOCX_MIME, updatedAt: 100 }),
    makeFile("f_pdf", "خريطة.pdf", { type: "application/pdf", moduleId: "report", updatedAt: 200 }),
    makeFile("f_xlsx", "مرفق-مشروع.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      moduleId: "project",
      updatedAt: 300,
    }),
    makeFile("f_ppt", "عرض.pptx", {
      type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      moduleId: "presentation",
      updatedAt: 400,
    }),
    makeFile("f_img", "صورة.png", {
      type: "image/png",
      centerOnly: true,
      updatedAt: 500,
    }),
    makeFile("f_marker", "marker-photo.jpg", {
      type: "image/jpeg",
      markerOwned: true,
      updatedAt: 600,
    }),
  ];
}

function ToastProbe() {
  const { toast } = useApp();
  return <span data-testid="toast">{toast ?? ""}</span>;
}

function lastSavedFiles(): StoredFile[] {
  return storeMocks.saveStoredFiles.mock.calls.at(-1)?.[0] as StoredFile[];
}

async function renderReports(files = baseFiles(), data = makeData()) {
  storeMocks.loadAppData.mockResolvedValue(data);
  storeMocks.listStoredFiles.mockResolvedValue(files);
  const utils = render(
    <AppProvider>
      <ReportsPage />
      <ToastProbe />
    </AppProvider>,
  );
  await screen.findByText("تقرير.docx");
  return utils;
}

async function openFileMenu(fileName: string) {
  const card = screen.getByText(fileName).closest(".glass")!;
  const trigger = within(card as HTMLElement).getByRole("button", { name: "Actions" });
  fireEvent.keyDown(trigger, { key: "Enter" });
  return screen.findByRole("menu");
}

beforeEach(() => {
  vi.clearAllMocks();
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
  storeMocks.importFile.mockResolvedValue({ ok: false, error: "unset" });
  storeMocks.deleteStoredFile.mockResolvedValue(undefined);
  storeMocks.deleteStoredFilesBulk.mockResolvedValue(undefined);
  storeMocks.moveStoredFilesBulk.mockImplementation(
    async (ids: string[], destination: string | null, opts?: { centerFolder?: boolean }) => {
      const current = (await storeMocks.listStoredFiles()) as StoredFile[];
      return current.map((f) =>
        ids.includes(f.id)
          ? opts?.centerFolder
            ? { ...f, centerFolderId: destination }
            : { ...f, folderId: destination }
          : f,
      );
    },
  );
  storeMocks.downloadStoredFile.mockResolvedValue(undefined);
  storeMocks.openFileExternally.mockResolvedValue({ status: "opened" });
});

describe("Reports unified library", () => {
  it("shows every user file once across modules/imports, hides marker-owned files, and never edits content internally", async () => {
    await renderReports();

    expect(screen.getAllByText("تقرير.docx")).toHaveLength(1);
    expect(screen.getAllByText("خريطة.pdf")).toHaveLength(1);
    expect(screen.getAllByText("مرفق-مشروع.xlsx")).toHaveLength(1);
    expect(screen.getAllByText("عرض.pptx")).toHaveLength(1);
    expect(screen.getAllByText("صورة.png")).toHaveLength(1);
    expect(screen.queryByText("marker-photo.jpg")).toBeNull();

    const menu = await openFileMenu("تقرير.docx");
    expect(
      within(menu).queryByRole("menuitem", {
        name: new RegExp(t("ar", "updateFromEdited")),
      }),
    ).toBeNull();
    expect(screen.queryByLabelText(t("ar", "updateFromEdited"))).toBeNull();
  });

  it("offers clear native-app buttons for Word, Excel, PowerPoint, PDF and images", async () => {
    await renderReports();

    expect(screen.getByRole("button", { name: t("ar", "openInWord") })).toBeTruthy();
    expect(screen.getByRole("button", { name: t("ar", "openInExcel") })).toBeTruthy();
    expect(screen.getByRole("button", { name: t("ar", "openInPowerPoint") })).toBeTruthy();
    expect(screen.getByRole("button", { name: t("ar", "openInPdf") })).toBeTruthy();
    expect(screen.getByRole("button", { name: t("ar", "openInImages") })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: t("ar", "openInWord") }));
    await waitFor(() =>
      expect(storeMocks.openFileExternally).toHaveBeenCalledWith(
        expect.objectContaining({ id: "f_doc" }),
      ),
    );
    expect(storeMocks.saveStoredFiles).not.toHaveBeenCalled();
    expect(storeMocks.saveAppData).not.toHaveBeenCalled();
  });

  it("explains a missing app and offers a download fallback", async () => {
    await renderReports();
    storeMocks.openFileExternally.mockResolvedValue({ status: "no-app" });

    fireEvent.click(screen.getByRole("button", { name: t("ar", "openInWord") }));

    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent(t("ar", "externalOpenNoApp"));
    expect(notice).toHaveTextContent("تقرير.docx");
    fireEvent.click(within(notice).getByRole("button", { name: t("ar", "download") }));
    await waitFor(() => expect(storeMocks.downloadStoredFile).toHaveBeenCalledWith("f_doc"));
  });

  it("filters and toggles favorites without touching content or sort timestamps", async () => {
    await renderReports();
    const original = baseFiles().find((f) => f.id === "f_doc")!;
    const card = screen.getByText("تقرير.docx").closest(".glass")!;

    fireEvent.click(
      within(card as HTMLElement).getByRole("button", { name: t("ar", "addFavorite") }),
    );
    await waitFor(() => expect(storeMocks.saveStoredFiles).toHaveBeenCalled());
    const saved = lastSavedFiles().find((f) => f.id === "f_doc")!;
    expect(saved.favorite).toBe(true);
    expect(saved.updatedAt).toBe(original.updatedAt);
    expect(saved.hash).toBe(original.hash);

    fireEvent.click(screen.getByRole("button", { name: t("ar", "favoritesOnly") }));
    expect(screen.getByText("تقرير.docx")).toBeTruthy();
    expect(screen.queryByText("خريطة.pdf")).toBeNull();
  });

  it("deletes an unreferenced file after clear confirmation", async () => {
    await renderReports();

    const menu = await openFileMenu("تقرير.docx");
    fireEvent.click(within(menu).getByRole("menuitem", { name: new RegExp(t("ar", "delete")) }));

    const dialog = await screen.findByRole("dialog", { name: t("ar", "confirmDelete") });
    expect(dialog).toHaveTextContent("تقرير.docx");
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "confirm") }));

    await waitFor(() => expect(storeMocks.deleteStoredFile).toHaveBeenCalledWith("f_doc"));
    await waitFor(() => expect(screen.queryByText("تقرير.docx")).toBeNull());
    expect(lastSavedFiles().some((f) => f.id === "f_doc")).toBe(false);
    expect(lastSavedFiles().some((f) => f.id === "f_pdf")).toBe(true);
    expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "fileDeleted"));
  });

  it("blocks deleting a file referenced by a TIU project", async () => {
    await renderReports();

    const menu = await openFileMenu("مرفق-مشروع.xlsx");
    expect(
      within(menu).getByRole("menuitem", { name: new RegExp(t("ar", "delete")) }),
    ).toHaveAttribute("data-disabled");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(storeMocks.deleteStoredFile).not.toHaveBeenCalled();
  });

  const centerFolder = {
    id: "cf_reports",
    name: "مجلد التقارير",
    parentId: null,
    scope: "center" as const,
    createdAt: 1,
  };

  it("bulk move is atomic via moveStoredFilesBulk and keeps undo working", async () => {
    await renderReports(baseFiles(), makeData({ folders: [centerFolder] }));
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: تقرير.docx`));
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: خريطة.pdf`));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("ar", "moveSelected")) }));
    const dialog = await screen.findByRole("dialog", { name: t("ar", "moveSelected") });
    fireEvent.click(within(dialog).getByRole("button", { name: /مجلد التقارير/ }));

    await waitFor(() =>
      expect(storeMocks.moveStoredFilesBulk).toHaveBeenCalledWith(
        ["f_pdf", "f_doc"],
        "cf_reports",
        {
          centerFolder: true,
        },
      ),
    );
    await waitFor(() => expect(screen.queryByText("تقرير.docx")).toBeNull());
    expect(lastSavedFiles().find((f) => f.id === "f_doc")?.centerFolderId).toBe("cf_reports");

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(t("ar", "movedUndo"));
    fireEvent.click(within(status).getByRole("button", { name: new RegExp(t("ar", "undo")) }));
    await waitFor(() =>
      expect(lastSavedFiles().find((f) => f.id === "f_doc")?.centerFolderId).toBeUndefined(),
    );
  });

  it("bulk move failure keeps files, selection, dialog, and shows saveFailed", async () => {
    await renderReports(baseFiles(), makeData({ folders: [centerFolder] }));
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: تقرير.docx`));
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: خريطة.pdf`));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("ar", "moveSelected")) }));
    const dialog = await screen.findByRole("dialog", { name: t("ar", "moveSelected") });

    storeMocks.moveStoredFilesBulk.mockRejectedValueOnce(new Error("quota exceeded"));
    fireEvent.click(within(dialog).getByRole("button", { name: /مجلد التقارير/ }));

    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "saveFailed")),
    );
    expect(screen.getByRole("dialog", { name: t("ar", "moveSelected") })).toBeTruthy();
    expect(screen.getAllByText("تقرير.docx").length).toBeGreaterThan(0);
  });

  it("bulk delete asks confirmation with count and deletes atomically in one call", async () => {
    await renderReports();
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: تقرير.docx`));
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: خريطة.pdf`));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${t("ar", "delete")}`) }));
    const dialog = await screen.findByRole("dialog", { name: t("ar", "confirmDelete") });
    expect(dialog).toHaveTextContent("(2)");

    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "confirm") }));
    await waitFor(() =>
      expect(storeMocks.deleteStoredFilesBulk).toHaveBeenCalledWith(["f_pdf", "f_doc"]),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: t("ar", "confirmDelete") })).toBeNull(),
    );
  });

  it("bulk delete failure keeps selection/dialog/files and shows saveFailed; protected files are not selectable", async () => {
    await renderReports();
    const protectedBox = screen.getByLabelText(`${t("ar", "selectFile")}: مرفق-مشروع.xlsx`);
    expect(protectedBox).toBeDisabled();
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: تقرير.docx`));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${t("ar", "delete")}`) }));
    const dialog = await screen.findByRole("dialog", { name: t("ar", "confirmDelete") });
    expect(dialog).toHaveTextContent("(1)");

    storeMocks.deleteStoredFilesBulk.mockRejectedValueOnce(new Error("quota exceeded"));
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "confirm") }));

    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "saveFailed")),
    );
    expect(screen.getByRole("dialog", { name: t("ar", "confirmDelete") })).toBeTruthy();
    expect(screen.getAllByText("تقرير.docx").length).toBeGreaterThan(0);
    expect(storeMocks.deleteStoredFilesBulk).not.toHaveBeenCalledWith(
      expect.arrayContaining(["f_xlsx"]),
    );
  });
});

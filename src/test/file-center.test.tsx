import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider, useApp } from "@/context/AppContext";
import { FileBrowser } from "@/components/FileBrowser";
import { FileCenterPage } from "@/screens/FileCenterScreen";
import { DEFAULT_GEO_SETTINGS, type AppData, type Folder, type Project } from "@/lib/dataStore";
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
  replaceStoredFileContent: vi.fn(),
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
    replaceStoredFileContent: storeMocks.replaceStoredFileContent,
  };
});

vi.mock("@/lib/externalOpen", () => ({
  openFileExternally: storeMocks.openFileExternally,
}));

const centerFolder: Folder = {
  id: "cf1",
  name: "مجلد المركز",
  parentId: null,
  scope: "center",
  createdAt: 1,
};
const workspaceFolder: Folder = {
  id: "wf1",
  name: "مجلد العمل",
  parentId: null,
  scope: "workspace",
  createdAt: 2,
};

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
    folders: [centerFolder, workspaceFolder],
    activity: [],
    projects: [project],
    bookmarks: [
      {
        id: "b1",
        name: "علامة قديمة",
        lat: 0,
        lng: 0,
        zoom: 8,
        note: "",
        createdAt: 1,
        photoIds: ["f_legacy_photo"],
      },
    ],
    routes: [],
    polygons: [],
    circles: [],
    geoFolders: [],
    customMaps: [
      {
        id: "cm1",
        fileId: "f_png",
        name: "خريطة",
        bounds: [
          [0, 0],
          [1, 1],
        ],
        createdAt: 1,
      },
    ],
    geoSettings: DEFAULT_GEO_SETTINGS,
    language: "ar",
    theme: "dark",
    ...overrides,
  };
}

function baseFiles(): StoredFile[] {
  return [
    makeFile("f_doc", "تقرير.docx", {
      size: 1200,
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      folderId: "wf1",
      updatedAt: 100,
    }),
    makeFile("f_pdf", "خريطة.pdf", {
      size: 2400,
      type: "application/pdf",
      moduleId: "report",
      updatedAt: 200,
    }),
    makeFile("f_xlsx", "مرفق-مشروع.xlsx", {
      size: 3600,
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      moduleId: "project",
      updatedAt: 300,
    }),
    makeFile("f_png", "custom-map.png", {
      size: 4800,
      type: "image/png",
      updatedAt: 400,
    }),
    makeFile("f_marker", "marker-photo.jpg", {
      type: "image/jpeg",
      markerOwned: true,
      updatedAt: 500,
    }),
    makeFile("f_legacy_photo", "old-marker.jpg", {
      type: "image/jpeg",
      updatedAt: 250,
    }),
    makeFile("f_nested", "nested.pptx", {
      type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      centerFolderId: "cf1",
      updatedAt: 150,
    }),
  ];
}

function lastSavedFiles(): StoredFile[] {
  return storeMocks.saveStoredFiles.mock.calls.at(-1)?.[0] as StoredFile[];
}
function lastSavedData(): AppData {
  return storeMocks.saveAppData.mock.calls.at(-1)?.[0] as AppData;
}

function ToastProbe() {
  const { toast } = useApp();
  return <span data-testid="toast">{toast ?? ""}</span>;
}

async function renderCenter(data = makeData(), files = baseFiles()) {
  storeMocks.loadAppData.mockResolvedValue(data);
  storeMocks.listStoredFiles.mockResolvedValue(files);
  const utils = render(
    <AppProvider>
      <FileCenterPage />
      <ToastProbe />
    </AppProvider>,
  );
  await screen.findByText("مرفق-مشروع.xlsx");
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
  storeMocks.replaceStoredFileContent.mockResolvedValue({ ok: false, error: "failed" });
  storeMocks.openFileExternally.mockResolvedValue({ status: "downloaded" });
});

describe("File Center unified view", () => {
  it("shows user files across modules/folders, hides markerOwned, and protects referenced files", async () => {
    await renderCenter();

    expect(screen.getByText("تقرير.docx")).toBeTruthy();
    expect(screen.getByText("خريطة.pdf")).toBeTruthy();
    expect(screen.getByText("مرفق-مشروع.xlsx")).toBeTruthy();
    expect(screen.getByText("custom-map.png")).toBeTruthy();
    expect(screen.getByText("old-marker.jpg")).toBeTruthy();
    expect(screen.queryByText("marker-photo.jpg")).toBeNull();
    expect(screen.queryByText("nested.pptx")).toBeNull();
    expect(screen.queryByText("مجلد العمل")).toBeNull();
    expect(screen.getByText("مجلد المركز")).toBeTruthy();

    // Project attachment, custom-map image and legacy marker-referenced file are locked.
    expect(screen.getByLabelText(`${t("ar", "selectFile")}: مرفق-مشروع.xlsx`)).toBeDisabled();
    expect(screen.getByLabelText(`${t("ar", "selectFile")}: custom-map.png`)).toBeDisabled();
    expect(screen.getByLabelText(`${t("ar", "selectFile")}: old-marker.jpg`)).toBeDisabled();
    expect(screen.getByLabelText(`${t("ar", "selectFile")}: تقرير.docx`)).not.toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: t("ar", "catPdf") }));
    expect(screen.getByText("خريطة.pdf")).toBeTruthy();
    expect(screen.queryByText("تقرير.docx")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: t("ar", "all") }));
    fireEvent.change(screen.getByLabelText(t("ar", "searchPlaceholder")), {
      target: { value: "لا-يوجد" },
    });
    expect(screen.getByText(t("ar", "noMatchingFiles"))).toBeTruthy();
  });

  it("renders French LTR labels", async () => {
    await renderCenter(makeData({ language: "fr" }));
    expect(document.documentElement.dir).toBe("ltr");
    expect(screen.getByText(t("fr", "importFromDevice"))).toBeTruthy();
    expect(screen.getByRole("button", { name: t("fr", "all") })).toBeTruthy();
  });
});

describe("File Center folder, import and safe organization", () => {
  it("creates a center-scope folder and imports a user-picked file into it", async () => {
    const initial = baseFiles();
    await renderCenter(makeData({ folders: [workspaceFolder] }), initial);

    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("ar", "newFolder")) }));
    const dialog = await screen.findByRole("dialog", { name: t("ar", "createFolder") });
    fireEvent.change(within(dialog).getByLabelText(t("ar", "folderName")), {
      target: { value: "أرشيف" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "createFolder") }));

    await waitFor(() => expect(storeMocks.saveAppData).toHaveBeenCalled());
    const created = lastSavedData().folders.find((f) => f.name === "أرشيف")!;
    expect(created.scope).toBe("center");
    expect(created.parentId).toBeNull();
    expect(lastSavedData().folders.find((f) => f.id === "wf1")).toEqual(workspaceFolder);

    fireEvent.click(await screen.findByText("أرشيف"));
    expect(screen.queryByText("تقرير.docx")).toBeNull();

    const deviceFile = new File(["hello"], "new.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    const imported = makeFile("f_new", "new.docx", {
      size: 5,
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      centerFolderId: created.id,
      hash: "hash-new",
    });
    storeMocks.importFile.mockResolvedValue({ ok: true, file: imported });
    storeMocks.listStoredFiles.mockResolvedValue([imported, ...initial]);

    const input = screen.getByLabelText(t("ar", "importFromDevice")) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [deviceFile] } });

    await waitFor(() =>
      expect(storeMocks.importFile).toHaveBeenCalledWith(
        deviceFile,
        "workspace",
        null,
        created.id,
        true,
      ),
    );
    expect(await screen.findByText("new.docx")).toBeTruthy();
    await waitFor(() =>
      expect(
        lastSavedFiles().some((f) => f.id === "f_new" && f.centerFolderId === created.id),
      ).toBe(true),
    );
  });

  it("renames safely with validation, preserves content fields, and supports undo", async () => {
    await renderCenter();
    const original = baseFiles().find((f) => f.id === "f_doc")!;

    let menu = await openFileMenu("تقرير.docx");
    fireEvent.click(within(menu).getByRole("menuitem", { name: new RegExp(t("ar", "rename")) }));

    const dialog = await screen.findByRole("dialog", { name: t("ar", "rename") });
    const input = within(dialog).getByLabelText(t("ar", "rename"));
    fireEvent.change(input, { target: { value: "bad/name.docx" } });
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "save") }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(t("ar", "invalidFileName"));
    expect(storeMocks.saveStoredFiles).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "مستند-جديد.docx" } });
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "save") }));
    await waitFor(() => expect(storeMocks.saveStoredFiles).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("مستند-جديد.docx")).toBeTruthy();

    const saved = lastSavedFiles().find((f) => f.id === "f_doc")!;
    expect(saved.name).toBe("مستند-جديد.docx");
    expect(saved).toMatchObject({
      size: original.size,
      type: original.type,
      hash: original.hash,
      moduleId: original.moduleId,
      folderId: original.folderId,
      favorite: original.favorite,
      notes: original.notes,
    });
    expect(saved.updatedAt).toBeGreaterThan(original.updatedAt);

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(t("ar", "renamedUndo"));
    fireEvent.click(within(status).getByRole("button", { name: new RegExp(t("ar", "undo")) }));

    await waitFor(() => {
      const restored = lastSavedFiles().find((f) => f.id === "f_doc")!;
      expect(restored.name).toBe("تقرير.docx");
      expect(restored.hash).toBe(original.hash);
      expect(restored.updatedAt).toBe(original.updatedAt);
    });

    // Project-referenced file: rename and move actions are disabled.
    menu = await openFileMenu("مرفق-مشروع.xlsx");
    expect(
      within(menu).getByRole("menuitem", { name: new RegExp(t("ar", "rename")) }),
    ).toHaveAttribute("data-disabled");
    expect(
      within(menu).getByRole("menuitem", { name: new RegExp(t("ar", "move")) }),
    ).toHaveAttribute("data-disabled");
    fireEvent.keyDown(document, { key: "Escape" });
  });

  it("supports multi-select batch move, preserves metadata, and supports undo", async () => {
    const initial = baseFiles();
    await renderCenter(makeData(), initial);

    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: تقرير.docx`));
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: خريطة.pdf`));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("ar", "moveSelected")) }));

    const dialog = await screen.findByRole("dialog", { name: t("ar", "moveSelected") });
    fireEvent.click(within(dialog).getByRole("button", { name: /مجلد المركز/ }));

    await waitFor(() => expect(storeMocks.saveStoredFiles).toHaveBeenCalled());
    const moved = lastSavedFiles();
    for (const id of ["f_doc", "f_pdf"]) {
      const before = initial.find((f) => f.id === id)!;
      const after = moved.find((f) => f.id === id)!;
      expect(after.centerFolderId).toBe("cf1");
      expect(after).toMatchObject({
        name: before.name,
        size: before.size,
        type: before.type,
        hash: before.hash,
        moduleId: before.moduleId,
        folderId: before.folderId,
      });
    }
    // Unselected/protected files were not reorganized.
    expect(moved.find((f) => f.id === "f_xlsx")?.centerFolderId).toBeUndefined();
    expect(moved.find((f) => f.id === "f_png")?.centerFolderId).toBeUndefined();
    await waitFor(() => expect(screen.queryByText("تقرير.docx")).toBeNull());
    expect(screen.getByText("مرفق-مشروع.xlsx")).toBeTruthy();

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(t("ar", "movedUndo"));
    fireEvent.click(within(status).getByRole("button", { name: new RegExp(t("ar", "undo")) }));

    await waitFor(() => {
      const restored = lastSavedFiles();
      expect(restored.find((f) => f.id === "f_doc")?.centerFolderId).toBeUndefined();
      expect(restored.find((f) => f.id === "f_pdf")?.centerFolderId).toBeUndefined();
      expect(restored.find((f) => f.id === "f_pdf")?.hash).toBe("hash-f_pdf");
    });
  });

  it("does not report success or log activity when the batch move save fails", async () => {
    await renderCenter();
    fireEvent.click(screen.getByLabelText(`${t("ar", "selectFile")}: تقرير.docx`));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("ar", "moveSelected")) }));
    const dialog = await screen.findByRole("dialog", { name: t("ar", "moveToFolder") });

    storeMocks.saveStoredFiles.mockRejectedValueOnce(new Error("quota exceeded"));
    fireEvent.click(within(dialog).getByRole("button", { name: /مجلد المركز/ }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(storeMocks.saveStoredFiles).toHaveBeenCalledTimes(1);
    expect(storeMocks.saveAppData).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("File Center external app workflow", () => {
  const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

  it("opens through the platform helper and explains web download fallback without mutating data", async () => {
    await renderCenter();
    storeMocks.openFileExternally.mockResolvedValue({ status: "downloaded" });

    const menu = await openFileMenu("تقرير.docx");
    fireEvent.click(
      within(menu).getByRole("menuitem", { name: new RegExp(t("ar", "openExternal")) }),
    );

    await waitFor(() =>
      expect(storeMocks.openFileExternally).toHaveBeenCalledWith(
        expect.objectContaining({ id: "f_doc" }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "externalOpenDownloaded")),
    );
    expect(screen.getByTestId("toast").textContent).not.toBe(t("ar", "externalOpenLaunched"));
    expect(storeMocks.saveStoredFiles).not.toHaveBeenCalled();
    expect(storeMocks.saveAppData).not.toHaveBeenCalled();
  });

  it("reports a missing compatible application for protected linked files without changing protection", async () => {
    await renderCenter();
    storeMocks.openFileExternally.mockResolvedValue({ status: "no-app" });

    const menu = await openFileMenu("مرفق-مشروع.xlsx");
    const openItem = within(menu).getByRole("menuitem", {
      name: new RegExp(t("ar", "openExternal")),
    });
    expect(openItem).not.toHaveAttribute("data-disabled");
    fireEvent.click(openItem);

    await waitFor(() =>
      expect(storeMocks.openFileExternally).toHaveBeenCalledWith(
        expect.objectContaining({ id: "f_xlsx" }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "externalOpenNoApp")),
    );
    expect(screen.getByLabelText(`${t("ar", "selectFile")}: مرفق-مشروع.xlsx`)).toBeDisabled();
    expect(storeMocks.saveStoredFiles).not.toHaveBeenCalled();
  });

  it("requires explicit confirmation before replacing content", async () => {
    const initial = baseFiles();
    const original = initial.find((f) => f.id === "f_xlsx")!;
    await renderCenter(makeData(), initial);

    const edited = new File(["edited-xlsx"], "edited.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const updated = { ...original, size: edited.size, hash: "hash-edited", updatedAt: 999 };
    storeMocks.replaceStoredFileContent.mockResolvedValue({ ok: true, file: updated });
    storeMocks.listStoredFiles.mockResolvedValue(
      initial.map((f) => (f.id === updated.id ? updated : f)),
    );

    const menu = await openFileMenu("مرفق-مشروع.xlsx");
    fireEvent.click(
      within(menu).getByRole("menuitem", {
        name: new RegExp(t("ar", "updateFromEdited")),
      }),
    );
    const input = screen.getByLabelText(t("ar", "updateFromEdited")) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [edited] } });

    const dialog = await screen.findByRole("dialog", { name: t("ar", "replaceEditedTitle") });
    expect(storeMocks.replaceStoredFileContent).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "replaceEditedConfirm") }));

    await waitFor(() =>
      expect(storeMocks.replaceStoredFileContent).toHaveBeenCalledWith(
        "f_xlsx",
        edited,
        "edited.xlsx",
        { expectedHash: "hash-f_xlsx" },
      ),
    );
    await waitFor(() => expect(storeMocks.saveStoredFiles).toHaveBeenCalled());
    expect(lastSavedFiles().find((f) => f.id === "f_xlsx")).toEqual(updated);
    expect(lastSavedFiles().find((f) => f.id === "f_doc")).toEqual(
      initial.find((f) => f.id === "f_doc"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "replaceEditedSuccess")),
    );
    await waitFor(() => expect(storeMocks.saveAppData).toHaveBeenCalled());
  });

  it("rejects empty edited files and mismatched extensions before confirmation", async () => {
    await renderCenter();

    let menu = await openFileMenu("تقرير.docx");
    fireEvent.click(
      within(menu).getByRole("menuitem", {
        name: new RegExp(t("ar", "updateFromEdited")),
      }),
    );
    fireEvent.change(screen.getByLabelText(t("ar", "updateFromEdited")), {
      target: { files: [new File(["x"], "wrong.pdf", { type: "application/pdf" })] },
    });
    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "replaceEditedExtMismatch")),
    );
    expect(screen.queryByRole("dialog", { name: t("ar", "replaceEditedTitle") })).toBeNull();

    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    menu = await openFileMenu("تقرير.docx");
    fireEvent.click(
      within(menu).getByRole("menuitem", {
        name: new RegExp(t("ar", "updateFromEdited")),
      }),
    );
    fireEvent.change(screen.getByLabelText(t("ar", "updateFromEdited")), {
      target: { files: [new File([], "empty.docx", { type: DOCX_MIME })] },
    });
    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "replaceEditedEmpty")),
    );
    expect(screen.queryByRole("dialog", { name: t("ar", "replaceEditedTitle") })).toBeNull();
    expect(storeMocks.replaceStoredFileContent).not.toHaveBeenCalled();
  });

  it("reports replacement failures honestly without refreshing or logging success", async () => {
    await renderCenter();
    storeMocks.replaceStoredFileContent.mockResolvedValue({ ok: false, error: "changed" });

    const edited = new File(["edited"], "report.docx", { type: DOCX_MIME });
    const menu = await openFileMenu("تقرير.docx");
    fireEvent.click(
      within(menu).getByRole("menuitem", {
        name: new RegExp(t("ar", "updateFromEdited")),
      }),
    );
    fireEvent.change(screen.getByLabelText(t("ar", "updateFromEdited")), {
      target: { files: [edited] },
    });
    const dialog = await screen.findByRole("dialog", { name: t("ar", "replaceEditedTitle") });
    const listCallsBefore = storeMocks.listStoredFiles.mock.calls.length;
    fireEvent.click(within(dialog).getByRole("button", { name: t("ar", "replaceEditedConfirm") }));

    await waitFor(() => expect(storeMocks.replaceStoredFileContent).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "replaceEditedChanged")),
    );
    expect(storeMocks.listStoredFiles).toHaveBeenCalledTimes(listCallsBefore);
    expect(storeMocks.saveStoredFiles).not.toHaveBeenCalled();
    expect(storeMocks.saveAppData).not.toHaveBeenCalled();
  });
});

describe("File Center import isolation", () => {
  it("hides center-only imports from Workspace while keeping legacy workspace files", async () => {
    const legacy = makeFile("f_legacy_ws", "legacy-workspace.docx");
    const centerOnly = makeFile("f_center_only", "center-only.docx", { centerOnly: true });
    storeMocks.loadAppData.mockResolvedValue(makeData({ folders: [] }));
    storeMocks.listStoredFiles.mockResolvedValue([legacy, centerOnly]);

    render(
      <AppProvider>
        <FileBrowser module="workspace" accept="*" emptyKey="emptyWorkspace" icon={<span />} />
      </AppProvider>,
    );

    expect(await screen.findByText("legacy-workspace.docx")).toBeTruthy();
    expect(screen.queryByText("center-only.docx")).toBeNull();

    fireEvent.change(screen.getByPlaceholderText(t("ar", "searchPlaceholder")), {
      target: { value: "center-only" },
    });
    expect(screen.queryByText("center-only.docx")).toBeNull();
  });
});

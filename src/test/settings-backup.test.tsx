import "fake-indexeddb/auto";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider, useApp } from "@/context/AppContext";
import { t } from "@/lib/i18n";
import { DEFAULT_GEO_SETTINGS, type AppData } from "@/lib/dataStore";
import { SettingsPage } from "@/screens/SettingsScreen";

const mocks = vi.hoisted(() => ({
  loadAppData: vi.fn(),
  saveAppData: vi.fn(),
  listStoredFiles: vi.fn(),
  saveStoredFiles: vi.fn(),
  getFileIntegrityReport: vi.fn(),
  recoverOrphanFiles: vi.fn(),
  removeMissingFileRecords: vi.fn(),
  prepareRestore: vi.fn(),
  applyRestore: vi.fn(),
  exportBackup: vi.fn(),
  downloadBlob: vi.fn(),
}));

vi.mock("@/lib/dataStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dataStore")>();
  return { ...actual, loadAppData: mocks.loadAppData, saveAppData: mocks.saveAppData };
});

vi.mock("@/lib/fileService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/fileService")>();
  return {
    ...actual,
    listStoredFiles: mocks.listStoredFiles,
    saveStoredFiles: mocks.saveStoredFiles,
    getFileIntegrityReport: mocks.getFileIntegrityReport,
    recoverOrphanFiles: mocks.recoverOrphanFiles,
    removeMissingFileRecords: mocks.removeMissingFileRecords,
  };
});

vi.mock("@/lib/backup", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/backup")>();
  return {
    ...actual,
    prepareRestore: mocks.prepareRestore,
    applyRestore: mocks.applyRestore,
    exportBackup: mocks.exportBackup,
    downloadBlob: mocks.downloadBlob,
  };
});

import { BackupExportError, type PreparedRestore } from "@/lib/backup";

const prepared: PreparedRestore = {
  pkg: { version: 1, exportedAt: 1, data: [{ id: "appData", value: {} }], files: [] },
  files: [],
};

function makeData(): AppData {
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
    language: "ar",
    theme: "dark",
  };
}

let ctx!: ReturnType<typeof useApp>;
function Probe() {
  ctx = useApp();
  return <span data-testid="toast">{ctx.toast ?? ""}</span>;
}

async function renderReady() {
  const utils = render(
    <AppProvider>
      <Probe />
      <SettingsPage />
    </AppProvider>,
  );
  await waitFor(() => expect(screen.getByText(t("ar", "restoreModeMerge"))).toBeTruthy());
  return utils;
}

function backupFile() {
  const file = new File(["{}"], "tiu-backup.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: async () => "{}" });
  return file;
}

function fileInputs(container: HTMLElement): HTMLInputElement[] {
  return Array.from(container.querySelectorAll<HTMLInputElement>('input[type="file"]'));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadAppData.mockResolvedValue(makeData());
  mocks.saveAppData.mockResolvedValue(undefined);
  mocks.listStoredFiles.mockResolvedValue([]);
  mocks.saveStoredFiles.mockResolvedValue(undefined);
  mocks.getFileIntegrityReport.mockResolvedValue({ missing: [], orphans: [] });
  mocks.recoverOrphanFiles.mockResolvedValue(1);
  mocks.removeMissingFileRecords.mockResolvedValue(1);
  mocks.prepareRestore.mockResolvedValue(prepared);
  mocks.exportBackup.mockResolvedValue(new Blob(["snapshot"], { type: "application/json" }));
  mocks.downloadBlob.mockImplementation(() => undefined);
  // Mirror the real applyRestore contract: run the safety hook first.
  mocks.applyRestore.mockImplementation(
    async (_p: PreparedRestore, _mode: string, opts?: { beforeApply?: () => Promise<unknown> }) => {
      await opts?.beforeApply?.();
      return { filesRestored: 0 };
    },
  );
});

describe("Settings restore flow", () => {
  it("merge: validates, shows confirmation, downloads safety snapshot, then applies", async () => {
    const { container } = await renderReady();
    fireEvent.change(fileInputs(container)[0]!, { target: { files: [backupFile()] } });

    expect(await screen.findByText(t("ar", "restoreConfirmMerge"))).toBeTruthy();
    expect(mocks.applyRestore).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText(t("ar", "confirm")));

    await waitFor(() => expect(mocks.applyRestore).toHaveBeenCalledTimes(1));
    expect(mocks.exportBackup).toHaveBeenCalledTimes(1);
    expect(mocks.downloadBlob).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringMatching(/^tiu-prerestore-\d{4}-\d{2}-\d{2}\.json$/),
    );
    expect(mocks.applyRestore.mock.calls[0]?.[1]).toBe("merge");
  });

  it("full: confirmation says replace, and full mode is passed to applyRestore", async () => {
    const { container } = await renderReady();
    fireEvent.change(fileInputs(container)[1]!, { target: { files: [backupFile()] } });

    expect(await screen.findByText(t("ar", "restoreConfirmFull"))).toBeTruthy();
    fireEvent.click(screen.getByText(t("ar", "confirm")));

    await waitFor(() => expect(mocks.applyRestore).toHaveBeenCalledTimes(1));
    expect(mocks.applyRestore.mock.calls[0]?.[1]).toBe("full");
  });

  it("cancel: nothing is snapshotted or applied", async () => {
    const { container } = await renderReady();
    fireEvent.change(fileInputs(container)[0]!, { target: { files: [backupFile()] } });

    expect(await screen.findByText(t("ar", "restoreConfirmMerge"))).toBeTruthy();
    fireEvent.click(screen.getByText(t("ar", "cancel")));

    await waitFor(() => expect(screen.queryByText(t("ar", "restoreConfirmMerge"))).toBeNull());
    expect(mocks.exportBackup).not.toHaveBeenCalled();
    expect(mocks.applyRestore).not.toHaveBeenCalled();
  });

  it("snapshot failure: restore aborts with a toast, apply hook rejects before writing", async () => {
    mocks.exportBackup.mockRejectedValue(new BackupExportError("photo.png", "missing"));
    const { container } = await renderReady();
    fireEvent.change(fileInputs(container)[0]!, { target: { files: [backupFile()] } });

    expect(await screen.findByText(t("ar", "restoreConfirmMerge"))).toBeTruthy();
    fireEvent.click(screen.getByText(t("ar", "confirm")));

    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(
        `${t("ar", "backupSnapshotFail")} photo.png`,
      ),
    );
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
  });

  it("invalid backup: rejected during validation, no confirmation shown", async () => {
    mocks.prepareRestore.mockRejectedValue(new Error("invalid backup file"));
    const { container } = await renderReady();
    fireEvent.change(fileInputs(container)[0]!, { target: { files: [backupFile()] } });

    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "backupImportFail")),
    );
    expect(screen.queryByText(t("ar", "restoreConfirmMerge"))).toBeNull();
    expect(mocks.applyRestore).not.toHaveBeenCalled();
  });

  it("orphan recovery: warning shows counts, confirmation recovers without deleting content", async () => {
    mocks.getFileIntegrityReport.mockResolvedValue({
      missing: [],
      orphans: [{ id: "f_o", name: "lost.pdf", size: 3, createdAt: 1 }],
    });
    await renderReady();

    const recoverBtn = await screen.findByText(new RegExp(t("ar", "recoverOrphans")));
    fireEvent.click(recoverBtn);
    expect(await screen.findByText(t("ar", "confirmRecoverOrphans"))).toBeTruthy();
    fireEvent.click(screen.getByText(t("ar", "confirm")));

    await waitFor(() => expect(mocks.recoverOrphanFiles).toHaveBeenCalledTimes(1));
    expect(mocks.removeMissingFileRecords).not.toHaveBeenCalled();
  });

  it("missing records: removal requires its own explicit confirmation", async () => {
    mocks.getFileIntegrityReport.mockResolvedValue({
      missing: [{ id: "f_g" }],
      orphans: [],
    });
    await renderReady();

    const removeBtn = await screen.findByText(new RegExp(t("ar", "removeMissingRecords")));
    fireEvent.click(removeBtn);
    expect(await screen.findByText(t("ar", "confirmRemoveMissing"))).toBeTruthy();
    // Cancel first: nothing removed.
    fireEvent.click(screen.getByText(t("ar", "cancel")));
    expect(mocks.removeMissingFileRecords).not.toHaveBeenCalled();
  });

  it("busy guard: a second file pick while validating is ignored", async () => {
    let resolvePrepare!: (v: PreparedRestore) => void;
    mocks.prepareRestore.mockImplementationOnce(
      () => new Promise<PreparedRestore>((r) => (resolvePrepare = r)),
    );
    const { container } = await renderReady();
    const inputs = fileInputs(container);
    fireEvent.change(inputs[0]!, { target: { files: [backupFile()] } });
    await waitFor(() => expect(mocks.prepareRestore).toHaveBeenCalledTimes(1));
    fireEvent.change(inputs[1]!, { target: { files: [backupFile()] } });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mocks.prepareRestore).toHaveBeenCalledTimes(1);
    await act(async () => resolvePrepare(prepared));
    expect(await screen.findByText(t("ar", "restoreConfirmMerge"))).toBeTruthy();
  });
});

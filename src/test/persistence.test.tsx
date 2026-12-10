import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider, useApp } from "@/context/AppContext";
import { DEFAULT_GEO_SETTINGS, type AppData, type Project } from "@/lib/dataStore";
import { estimateStorageUsage } from "@/lib/fileStore";
import type { StoredFile } from "@/lib/fileService";
import { t } from "@/lib/i18n";

const mocks = vi.hoisted(() => ({
  loadAppData: vi.fn(),
  saveAppData: vi.fn(),
  listStoredFiles: vi.fn(),
  saveStoredFiles: vi.fn(),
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
  };
});

let ctx!: ReturnType<typeof useApp>;

function Probe() {
  ctx = useApp();
  return (
    <div>
      <span data-testid="ready">{String(ctx.ready)}</span>
      <span data-testid="toast">{ctx.toast ?? ""}</span>
      <span data-testid="theme">{ctx.data.theme}</span>
    </div>
  );
}

function makeData(overrides: Partial<AppData> = {}): AppData {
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
    ...overrides,
  };
}

function makeProject(id: string): Project {
  return {
    id,
    name: id,
    description: "",
    category: "",
    status: "planning",
    priority: "medium",
    startDate: "",
    dueDate: "",
    completedAt: null,
    tasks: [],
    notes: "",
    attachmentIds: [],
    folderId: null,
    createdAt: 0,
    updatedAt: 0,
  };
}

const storedFile: StoredFile = {
  id: "f_1",
  name: "notes.txt",
  size: 5,
  type: "text/plain",
  hash: "hash",
  moduleId: "workspace",
  folderId: null,
  createdAt: 1,
  updatedAt: 1,
  favorite: false,
  notes: "",
};

async function renderReady() {
  render(
    <AppProvider>
      <Probe />
    </AppProvider>
  );
  await waitFor(() => expect(screen.getByTestId("ready")).toHaveTextContent("true"));
  return ctx;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadAppData.mockResolvedValue(makeData());
  mocks.listStoredFiles.mockResolvedValue([]);
  mocks.saveAppData.mockResolvedValue(undefined);
  mocks.saveStoredFiles.mockResolvedValue(undefined);
});

describe("AppContext persistence", () => {
  it("reports a failed app-data save instead of pretending it succeeded", async () => {
    await renderReady();
    mocks.saveAppData.mockRejectedValueOnce(new Error("quota exceeded"));

    let saved = true;
    await act(async () => {
      saved = await ctx.mutate((d) => ({ ...d, theme: "light" }));
    });

    expect(saved).toBe(false);
    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "saveFailed"))
    );
  });

  it("resolves true only after the write has completed", async () => {
    await renderReady();
    let resolveSave!: () => void;
    mocks.saveAppData.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        })
    );

    let pending!: Promise<boolean>;
    act(() => {
      pending = ctx.mutate((d) => ({ ...d, theme: "light" }));
    });

    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);

    await act(async () => {
      resolveSave();
      await pending;
    });
    await expect(pending).resolves.toBe(true);
  });

  it("serializes rapid updates and keeps both changes", async () => {
    await renderReady();
    let inFlight = 0;
    let maxInFlight = 0;
    mocks.saveAppData.mockImplementation(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      await Promise.resolve();
      inFlight -= 1;
    });

    await act(async () => {
      await Promise.all([
        ctx.mutate((d) => ({ ...d, projects: [...d.projects, makeProject("p1")] })),
        ctx.mutate((d) => ({ ...d, projects: [...d.projects, makeProject("p2")] })),
      ]);
    });

    expect(maxInFlight).toBe(1);
    const lastSnapshot = mocks.saveAppData.mock.calls.at(-1)?.[0] as AppData;
    expect(lastSnapshot.projects.map((p) => p.id)).toEqual(["p1", "p2"]);
  });

  it("reports a failed file-metadata save", async () => {
    await renderReady();
    mocks.saveStoredFiles.mockRejectedValueOnce(new Error("quota exceeded"));

    let saved = true;
    await act(async () => {
      saved = await ctx.setFiles((prev) => prev);
    });

    expect(saved).toBe(false);
    await waitFor(() =>
      expect(screen.getByTestId("toast")).toHaveTextContent(t("ar", "saveFailed"))
    );
  });

  it("restores saved data and files at startup without writing", async () => {
    mocks.loadAppData.mockResolvedValue(
      makeData({ theme: "light", projects: [makeProject("p1")] })
    );
    mocks.listStoredFiles.mockResolvedValue([storedFile]);

    const api = await renderReady();

    expect(api.data.theme).toBe("light");
    expect(api.data.projects.map((p) => p.id)).toEqual(["p1"]);
    expect(api.files).toHaveLength(1);
    expect(api.files[0]?.id).toBe("f_1");
    expect(mocks.saveAppData).not.toHaveBeenCalled();
    expect(mocks.saveStoredFiles).not.toHaveBeenCalled();
  });
});

describe("AppContext persistent-storage request (R5)", () => {
  function stubStorage(value: unknown): () => void {
    const nav = window.navigator as unknown as Record<string, unknown>;
    const had = Object.prototype.hasOwnProperty.call(nav, "storage");
    const original = nav["storage"];
    Object.defineProperty(nav, "storage", { value, configurable: true });
    return () => {
      if (had) Object.defineProperty(nav, "storage", { value: original, configurable: true });
      else delete nav["storage"];
    };
  }

  it("does not call persist() when storage is already persistent", async () => {
    const persist = vi.fn(async () => true);
    const restore = stubStorage({ persisted: async () => true, persist });
    try {
      await renderReady();
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(persist).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it("requests persist() once after load when not already persistent", async () => {
    const persist = vi.fn(async () => true);
    const restore = stubStorage({ persisted: async () => false, persist });
    try {
      await renderReady();
      await waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
    } finally {
      restore();
    }
  });

  it("startup succeeds when persist() rejects", async () => {
    const persist = vi.fn(async () => {
      throw new Error("denied");
    });
    const restore = stubStorage({ persisted: async () => false, persist });
    try {
      await renderReady();
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(screen.getByTestId("ready")).toHaveTextContent("true");
      expect(persist).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });

  it("startup succeeds when persisted() rejects (persist is not called)", async () => {
    const persist = vi.fn(async () => true);
    const restore = stubStorage({
      persisted: async () => {
        throw new Error("persisted unavailable");
      },
      persist,
    });
    try {
      await renderReady();
      expect(ctx.ready).toBe(true);
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(persist).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it("startup succeeds when the Storage API is absent", async () => {
    const restore = stubStorage(undefined);
    try {
      await renderReady();
      expect(ctx.ready).toBe(true);
    } finally {
      restore();
    }
  });

  it("estimateStorageUsage resolves {0,0} when estimate() rejects (no unhandled rejection)", async () => {
    const restore = stubStorage({
      estimate: async () => {
        throw new Error("estimate unavailable");
      },
    });
    try {
      await expect(estimateStorageUsage()).resolves.toEqual({ usage: 0, quota: 0 });
    } finally {
      restore();
    }
  });
});

describe("AppContext persistent save-failure banner and retry", () => {
  it("data-only failure: banner shows, retry persists the latest snapshot and clears it", async () => {
    await renderReady();
    mocks.saveAppData.mockRejectedValueOnce(new Error("quota exceeded"));

    await act(async () => {
      await ctx.mutate((d) => ({ ...d, theme: "light" }));
    });
    expect(ctx.saveFailed).toBe(true);
    expect(screen.getByTestId("save-error-banner")).toBeTruthy();
    expect(mocks.saveStoredFiles).not.toHaveBeenCalled();

    await act(async () => {
      await ctx.retrySave();
    });
    expect(ctx.saveFailed).toBe(false);
    expect(screen.queryByTestId("save-error-banner")).toBeNull();
    const last = mocks.saveAppData.mock.calls.at(-1)?.[0] as AppData;
    expect(last.theme).toBe("light");
  });

  it("files-only failure: banner shows and retry persists the latest files", async () => {
    await renderReady();
    mocks.saveStoredFiles.mockRejectedValueOnce(new Error("quota exceeded"));

    await act(async () => {
      await ctx.setFiles((prev) => [...prev, storedFile]);
    });
    expect(ctx.saveFailed).toBe(true);
    expect(screen.getByTestId("save-error-banner")).toBeTruthy();
    expect(mocks.saveAppData).not.toHaveBeenCalled();

    await act(async () => {
      await ctx.retrySave();
    });
    expect(ctx.saveFailed).toBe(false);
    const last = mocks.saveStoredFiles.mock.calls.at(-1)?.[0] as StoredFile[];
    expect(last.map((f) => f.id)).toEqual(["f_1"]);
  });

  it("a successful files write does not clear a data failure (independent flags)", async () => {
    await renderReady();
    mocks.saveAppData.mockRejectedValueOnce(new Error("quota exceeded"));
    await act(async () => {
      await ctx.mutate((d) => ({ ...d, theme: "light" }));
    });
    expect(screen.getByTestId("save-error-banner")).toBeTruthy();

    // Files write succeeds (default mock) — banner must remain for data.
    await act(async () => {
      await ctx.setFiles((prev) => [...prev, storedFile]);
    });
    expect(ctx.saveFailed).toBe(true);
    expect(screen.getByTestId("save-error-banner")).toBeTruthy();

    await act(async () => {
      await ctx.retrySave();
    });
    expect(ctx.saveFailed).toBe(false);
    expect(screen.queryByTestId("save-error-banner")).toBeNull();
  });

  it("a stale successful write does not clear a newer failure", async () => {
    await renderReady();
    // Seed the failure state with one rejected write.
    mocks.saveAppData.mockRejectedValueOnce(new Error("quota exceeded"));
    await act(async () => {
      await ctx.mutate((d) => ({ ...d, theme: "light" }));
    });
    expect(screen.getByTestId("save-error-banner")).toBeTruthy();

    // Next two writes are deferred: first resolves, second rejects.
    let resolveFirst!: () => void;
    let rejectSecond!: (e: Error) => void;
    mocks.saveAppData.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveFirst = resolve;
        })
    );
    mocks.saveAppData.mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectSecond = reject;
        })
    );

    let firstWrite!: Promise<boolean>;
    let secondWrite!: Promise<boolean>;
    act(() => {
      firstWrite = ctx.mutate((d) => ({ ...d, projects: [...d.projects, makeProject("p1")] }));
      secondWrite = ctx.mutate((d) => ({ ...d, projects: [...d.projects, makeProject("p2")] }));
    });
    // Let the queue start the first deferred write so its resolver exists.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      resolveFirst();
      await firstWrite;
    });
    // Older write succeeded in queue order, but a newer write is still
    // pending/failed — the banner must not have been cleared by it.
    expect(screen.getByTestId("save-error-banner")).toBeTruthy();

    await act(async () => {
      rejectSecond(new Error("quota exceeded"));
      await secondWrite;
    });
    expect(screen.getByTestId("save-error-banner")).toBeTruthy();

    await act(async () => {
      await ctx.retrySave();
    });
    expect(screen.queryByTestId("save-error-banner")).toBeNull();
    const last = mocks.saveAppData.mock.calls.at(-1)?.[0] as AppData;
    expect(last.projects.map((p) => p.id)).toEqual(["p1", "p2"]);
  });

  it("mutation during a pending retry keeps the banner until the newer write lands, and the newer snapshot wins", async () => {
    await renderReady();
    mocks.saveAppData.mockRejectedValueOnce(new Error("quota exceeded"));
    await act(async () => {
      await ctx.mutate((d) => ({ ...d, theme: "light" }));
    });
    expect(screen.getByTestId("save-error-banner")).toBeTruthy();

    // Retry write hangs on a deferred save; the newer mutation's write
    // (queued behind it) hangs on a second deferred save.
    let resolveRetry!: () => void;
    let resolveNewer!: () => void;
    mocks.saveAppData.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveRetry = resolve;
        })
    );
    mocks.saveAppData.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveNewer = resolve;
        })
    );
    let retryPromise!: Promise<boolean>;
    act(() => {
      retryPromise = ctx.retrySave();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // User mutates while the retry write is in flight (queued behind it).
    let newerWrite!: Promise<boolean>;
    act(() => {
      newerWrite = ctx.mutate((d) => ({ ...d, theme: "dark" }));
    });

    await act(async () => {
      resolveRetry();
      await retryPromise;
    });
    // Retry snapshot (older seq) succeeded but must not clear the banner:
    // the newer write is still in flight behind it in the same queue.
    expect(screen.getByTestId("save-error-banner")).toBeTruthy();

    await act(async () => {
      resolveNewer();
      await newerWrite;
    });
    expect(screen.queryByTestId("save-error-banner")).toBeNull();
    const last = mocks.saveAppData.mock.calls.at(-1)?.[0] as AppData;
    expect(last.theme).toBe("dark"); // newest snapshot won, nothing reverted
  });

  it("consecutive failures keep the banner; a partially successful retry keeps it until both stores succeed", async () => {
    await renderReady();
    mocks.saveAppData.mockRejectedValue(new Error("quota exceeded"));
    mocks.saveStoredFiles.mockRejectedValue(new Error("quota exceeded"));

    await act(async () => {
      await ctx.mutate((d) => ({ ...d, theme: "light" }));
      await ctx.setFiles((prev) => [...prev, storedFile]);
    });
    expect(screen.getByTestId("save-error-banner")).toBeTruthy();

    // Retry: data now succeeds, files still fail.
    mocks.saveAppData.mockResolvedValue(undefined);
    await act(async () => {
      await ctx.retrySave();
    });
    expect(ctx.saveFailed).toBe(true);
    expect(screen.getByTestId("save-error-banner")).toBeTruthy();

    mocks.saveStoredFiles.mockResolvedValue(undefined);
    await act(async () => {
      await ctx.retrySave();
    });
    expect(ctx.saveFailed).toBe(false);
    expect(screen.queryByTestId("save-error-banner")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";

import { DEFAULT_GEO_SETTINGS, type AppData, type Folder } from "@/lib/dataStore";
import {
  applyCenterFolderMove,
  applyCenterFolderRemoval,
  isPresentationFile,
  moduleFolderNameError,
  applyFileFavorite,
  applyFileRename,
  categoryOfFile,
  centerFolderAncestors,
  centerFolderDeletePlan,
  centerFolderNameError,
  centerFolderOptions,
  fileNameError,
  fileReferences,
  isFileCenterFile,
  queryCenterFiles,
  restoreFileSnapshot,
  snapshotFiles,
  type FileQueryOptions,
} from "@/lib/fileCenter";
import type { StoredFile } from "@/lib/fileService";

function makeFile(id: string, name: string, patch: Partial<StoredFile> = {}): StoredFile {
  return {
    id,
    name,
    size: 100,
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

function makeData(patch: Partial<AppData> = {}): AppData {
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
    ...patch,
  };
}

function folder(
  id: string,
  name: string,
  scope: Folder["scope"],
  parentId: string | null = null,
): Folder {
  return { id, name, scope, parentId, createdAt: 1 };
}

const rootQuery: FileQueryOptions = {
  folderId: null,
  category: "all",
  query: "",
  sortKey: "date",
};

describe("File Center classification", () => {
  it("classifies supported extensions by extension first, with CSV under Excel", () => {
    expect(categoryOfFile("report.docx")).toBe("word");
    expect(categoryOfFile("report.DOC")).toBe("word");
    expect(categoryOfFile("report.rtf")).toBe("word");
    expect(categoryOfFile("report.odt")).toBe("word");
    expect(categoryOfFile("deck.pptx")).toBe("powerpoint");
    expect(categoryOfFile("deck.ppt")).toBe("powerpoint");
    expect(categoryOfFile("sheet.xlsx")).toBe("excel");
    expect(categoryOfFile("sheet.xls")).toBe("excel");
    expect(categoryOfFile("data.csv")).toBe("excel");
    expect(categoryOfFile("scan.pdf")).toBe("pdf");
    expect(categoryOfFile("photo.webp")).toBe("image");
    expect(categoryOfFile("photo.avif")).toBe("image");
    expect(categoryOfFile("notes.md")).toBe("text");
    expect(categoryOfFile("archive.zip")).toBe("other");
    expect(categoryOfFile("README")).toBe("other");
  });

  it("falls back to MIME only when the extension is unknown", () => {
    expect(categoryOfFile("file.bin", "application/pdf")).toBe("pdf");
    expect(categoryOfFile("file.bin", "image/png")).toBe("image");
    expect(categoryOfFile("file.bin", "text/plain")).toBe("text");
    expect(categoryOfFile("file.bin", "application/json")).toBe("text");
    expect(categoryOfFile("file.docx", "text/plain")).toBe("word");
  });

  it("hides marker-owned internal files from File Center", () => {
    expect(isFileCenterFile(makeFile("f1", "a.docx"))).toBe(true);
    expect(isFileCenterFile(makeFile("f2", "photo.jpg", { markerOwned: true }))).toBe(false);
  });
});

describe("File Center unified query", () => {
  const files = [
    makeFile("a", "Alpha.docx", { size: 30, updatedAt: 10, moduleId: "workspace" }),
    makeFile("b", "Beta.pdf", { size: 10, updatedAt: 30, moduleId: "report" }),
    makeFile("c", "Gamma.xlsx", { size: 20, updatedAt: 20, moduleId: "project" }),
    makeFile("d", "Nested.png", {
      size: 5,
      updatedAt: 40,
      moduleId: "presentation",
      centerFolderId: "cf1",
    }),
    makeFile("m", "marker.jpg", { updatedAt: 99, markerOwned: true }),
  ];

  it("lists root files across modules and excludes marker-owned and nested files", () => {
    expect(queryCenterFiles(files, rootQuery).map((f) => f.id)).toEqual(["b", "c", "a"]);
    expect(queryCenterFiles(files, { ...rootQuery, folderId: "cf1" }).map((f) => f.id)).toEqual([
      "d",
    ]);
  });

  it("filters by category and case-insensitive name search within the current folder", () => {
    expect(queryCenterFiles(files, { ...rootQuery, category: "excel" }).map((f) => f.id)).toEqual([
      "c",
    ]);
    expect(queryCenterFiles(files, { ...rootQuery, query: "ALPHA" }).map((f) => f.id)).toEqual([
      "a",
    ]);
    expect(queryCenterFiles(files, { ...rootQuery, query: "Nested" })).toEqual([]);
    expect(
      queryCenterFiles(files, { ...rootQuery, folderId: "cf1", query: "nested" }).map((f) => f.id),
    ).toEqual(["d"]);
  });

  it("filters favorites in Reports without changing content or sort timestamps", () => {
    const favorite = makeFile("fav", "Favorite.docx", { favorite: true, updatedAt: 50 });
    const plain = makeFile("plain", "Plain.docx", { updatedAt: 60 });
    expect(
      queryCenterFiles([favorite, plain], { ...rootQuery, favoriteOnly: true }).map((f) => f.id),
    ).toEqual(["fav"]);
    expect(queryCenterFiles([favorite, plain], rootQuery).map((f) => f.id)).toEqual([
      "plain",
      "fav",
    ]);

    const toggled = applyFileFavorite([plain], "plain", true)[0]!;
    expect(toggled.favorite).toBe(true);
    expect(toggled.updatedAt).toBe(plain.updatedAt);
    expect(toggled.name).toBe(plain.name);
    expect(toggled.hash).toBe(plain.hash);
  });

  it("sorts by name, date, size and type without mutating the input array", () => {
    const before = files.map((f) => f.id);
    expect(queryCenterFiles(files, { ...rootQuery, sortKey: "name" }).map((f) => f.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(queryCenterFiles(files, { ...rootQuery, sortKey: "size" }).map((f) => f.id)).toEqual([
      "a",
      "c",
      "b",
    ]);
    expect(queryCenterFiles(files, { ...rootQuery, sortKey: "type" }).map((f) => f.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(files.map((f) => f.id)).toEqual(before);
  });
});

describe("reference protection and safe metadata operations", () => {
  const data = makeData({
    bookmarks: [
      {
        id: "b1",
        name: "Marker",
        lat: 0,
        lng: 0,
        zoom: 8,
        note: "",
        createdAt: 1,
        photoId: "f_photo",
        photoIds: ["f_gallery"],
        attachmentIds: ["f_attach"],
      },
    ],
    projects: [
      {
        id: "p1",
        name: "Project",
        description: "",
        category: "",
        status: "active",
        priority: "medium",
        startDate: "",
        dueDate: "",
        completedAt: null,
        tasks: [],
        notes: "",
        attachmentIds: ["f_project"],
        folderId: null,
        createdAt: 1,
        updatedAt: 1,
      },
    ],
    customMaps: [
      {
        id: "cm1",
        fileId: "f_map",
        name: "Map",
        bounds: [
          [0, 0],
          [1, 1],
        ],
        createdAt: 1,
      },
    ],
  });

  it("detects marker, project and custom-map references conservatively", () => {
    expect(fileReferences("f_photo", data)).toEqual(["marker"]);
    expect(fileReferences("f_gallery", data)).toEqual(["marker"]);
    expect(fileReferences("f_attach", data)).toEqual(["marker"]);
    expect(fileReferences("f_project", data)).toEqual(["project"]);
    expect(fileReferences("f_map", data)).toEqual(["customMap"]);
    expect(fileReferences("f_free", data)).toEqual([]);
  });

  it("validates file names without rejecting Arabic or spaces", () => {
    expect(fileNameError("")).toBe("empty");
    expect(fileNameError("   ")).toBe("empty");
    expect(fileNameError("a".repeat(256))).toBe("too-long");
    expect(fileNameError("bad/name.docx")).toBe("invalid");
    expect(fileNameError("bad\\name.docx")).toBe("invalid");
    expect(fileNameError("..")).toBe("invalid");
    expect(fileNameError("تقرير جديد 2026.docx")).toBeNull();
  });

  it("moves and renames metadata only, leaving content identity fields untouched", () => {
    const original = makeFile("f1", "report.docx", {
      size: 1234,
      type: "application/msword",
      hash: "abc123",
      moduleId: "report",
      folderId: "report-folder",
      favorite: true,
      notes: "keep",
      updatedAt: 5,
    });

    const moved = applyCenterFolderMove([original], ["f1"], "cf1", 50)[0]!;
    expect(moved.centerFolderId).toBe("cf1");
    expect(moved.updatedAt).toBe(50);
    expect(moved).toMatchObject({
      id: "f1",
      name: "report.docx",
      size: 1234,
      type: "application/msword",
      hash: "abc123",
      moduleId: "report",
      folderId: "report-folder",
      favorite: true,
      notes: "keep",
    });

    const renamed = applyFileRename([original], "f1", "renamed.docx", 60)[0]!;
    expect(renamed.name).toBe("renamed.docx");
    expect(renamed.updatedAt).toBe(60);
    expect(renamed.size).toBe(1234);
    expect(renamed.hash).toBe("abc123");
    expect(renamed.type).toBe("application/msword");
    expect(renamed.moduleId).toBe("report");
    expect(renamed.folderId).toBe("report-folder");
    expect(renamed.centerFolderId).toBeUndefined();

    const samePlace = applyCenterFolderMove([original], ["f1"], null, 70)[0]!;
    expect(samePlace.updatedAt).toBe(5);
  });

  it("snapshots and restores center folder, name and updatedAt, including absent folder", () => {
    const before = makeFile("f1", "old.docx", { updatedAt: 3 });
    const snapshot = snapshotFiles([before], ["f1"]);
    const changed = applyFileRename(
      applyCenterFolderMove([before], ["f1"], "cf1", 20),
      "f1",
      "new.docx",
      21,
    );
    const restored = restoreFileSnapshot(changed, snapshot)[0]!;
    expect(restored.name).toBe("old.docx");
    expect(restored.updatedAt).toBe(3);
    expect(restored.centerFolderId).toBeUndefined();
    expect("centerFolderId" in restored).toBe(false);
  });

  it("flattens only center-scope folders with depths and resolves ancestors", () => {
    const folders: Folder[] = [
      folder("ws", "Workspace", "workspace"),
      folder("cf_b", "Beta", "center"),
      folder("cf_a", "Alpha", "center"),
      folder("cf_a1", "Child", "center", "cf_a"),
      folder("cf_g", "Grandchild", "center", "cf_a1"),
      { ...folder("cf_orphan", "Orphan", "center", "missing"), createdAt: 2 },
    ];
    expect(centerFolderOptions(folders).map(({ folder: f, depth }) => [f.id, depth])).toEqual([
      ["cf_a", 0],
      ["cf_a1", 1],
      ["cf_g", 2],
      ["cf_b", 0],
      ["cf_orphan", 0],
    ]);
    expect(centerFolderAncestors(folders, "cf_g").map((f) => f.id)).toEqual([
      "cf_a",
      "cf_a1",
      "cf_g",
    ]);
    expect(centerFolderAncestors(folders, null)).toEqual([]);
  });
});

describe("center folder rename validation and metadata-only deletion", () => {
  const folders: Folder[] = [
    folder("cf_a", "Alpha", "center"),
    folder("cf_b", "Beta", "center"),
    folder("cf_a1", "Child", "center", "cf_a"),
    folder("ws", "Alpha", "workspace"),
  ];

  it("rejects empty, invalid and sibling-duplicate names; allows own name and other parents", () => {
    expect(centerFolderNameError("", folders, null)).toBe("empty");
    expect(centerFolderNameError("   ", folders, null)).toBe("empty");
    expect(centerFolderNameError("a/b", folders, null)).toBe("invalid");
    expect(centerFolderNameError("beta", folders, null)).toBe("duplicate");
    expect(centerFolderNameError(" Beta ", folders, null)).toBe("duplicate");
    // Own current name is fine (excluded), as is the same name under another parent.
    expect(centerFolderNameError("Alpha", folders, null, "cf_a")).toBeNull();
    expect(centerFolderNameError("Alpha", folders, "cf_a")).toBeNull();
    expect(centerFolderNameError("Gamma", folders, null)).toBeNull();
  });

  it("plans deletion: direct files/subfolders move to parent or root, nested files stay", () => {
    const files = [
      makeFile("f1", "one.docx", { centerFolderId: "cf_a" }),
      makeFile("f2", "two.pdf", { centerFolderId: "cf_a1" }),
      makeFile("f3", "three.png", { centerFolderId: "cf_a" }),
      makeFile("f4", "hidden.jpg", { centerFolderId: "cf_a", markerOwned: true }),
    ];
    const plan = centerFolderDeletePlan(folders, files, "cf_a")!;
    expect(plan.destinationId).toBeNull();
    expect(plan.directFileIds).toEqual(["f1", "f3"]);
    expect(plan.directSubfolderIds).toEqual(["cf_a1"]);
    expect(plan.movedCount).toBe(3);

    const childPlan = centerFolderDeletePlan(folders, files, "cf_a1")!;
    expect(childPlan.destinationId).toBe("cf_a");
    expect(childPlan.movedCount).toBe(1);

    expect(centerFolderDeletePlan(folders, files, "missing")).toBeNull();
    expect(centerFolderDeletePlan(folders, files, "ws")).toBeNull();
  });

  it("removal drops only the folder record and reparents direct subfolders", () => {
    const next = applyCenterFolderRemoval(folders, "cf_a");
    expect(next.map((f) => f.id)).toEqual(["cf_b", "cf_a1", "ws"]);
    expect(next.find((f) => f.id === "cf_a1")?.parentId).toBeNull();
    // Workspace folders and unknown ids are untouched.
    expect(next.find((f) => f.id === "ws")).toEqual(folders[3]);
    expect(applyCenterFolderRemoval(folders, "missing")).toBe(folders);
    // Moving the planned files is metadata-only: hash/size/name preserved.
    const files = [makeFile("f1", "one.docx", { centerFolderId: "cf_a", updatedAt: 1 })];
    const moved = applyCenterFolderMove(files, ["f1"], null, 99)[0]!;
    expect(moved.centerFolderId).toBeNull();
    expect(moved.hash).toBe(files[0]!.hash);
    expect(moved.size).toBe(files[0]!.size);
    expect(moved.name).toBe("one.docx");
  });
});

describe("unified presentation discovery and module folder names", () => {
  it("isPresentationFile: ppt/pptx from any module, never centerOnly or pptm", () => {
    expect(isPresentationFile(makeFile("a", "deck.pptx", { moduleId: "presentation" }))).toBe(true);
    expect(isPresentationFile(makeFile("b", "deck.ppt", { moduleId: "workspace" }))).toBe(true);
    expect(isPresentationFile(makeFile("c", "deck.PPTX", { moduleId: "report" }))).toBe(true);
    expect(isPresentationFile(makeFile("d", "deck.pptx", { centerOnly: true }))).toBe(false);
    expect(isPresentationFile(makeFile("e", "deck.pptm"))).toBe(false);
    expect(isPresentationFile(makeFile("f", "doc.docx"))).toBe(false);
  });

  it("moduleFolderNameError rejects empty/invalid/duplicate siblings only within scope+parent", () => {
    const folders = [
      folder("pf1", "Alpha", "presentation"),
      folder("pf2", "Beta", "presentation"),
      folder("wf1", "Alpha", "workspace"),
      folder("pf3", "Child", "presentation", "pf1"),
    ];
    expect(moduleFolderNameError(" ", folders, "presentation", null)).toBe("empty");
    expect(moduleFolderNameError("a/b", folders, "presentation", null)).toBe("invalid");
    expect(moduleFolderNameError("beta", folders, "presentation", null)).toBe("duplicate");
    expect(moduleFolderNameError("Alpha", folders, "presentation", null, "pf1")).toBeNull();
    expect(moduleFolderNameError("Alpha", folders, "workspace", null)).toBe("duplicate");
    expect(moduleFolderNameError("Alpha", folders, "presentation", "pf1")).toBeNull();
    expect(moduleFolderNameError("Gamma", folders, "presentation", null)).toBeNull();
  });
});

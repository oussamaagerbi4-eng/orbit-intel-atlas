import { describe, expect, it } from "vitest";

import type { GeoFolder } from "@/lib/dataStore";
import {
  canReparentFolder,
  descendantFolderIds,
  folderAncestors,
  isFolderChainHidden,
  planFolderDelete,
  reassignItemsOnFolderDelete,
  sanitizeGeoFolders,
} from "@/lib/geoFolders";
import { buildGeoJson, isVisible } from "@/lib/geo3d";

const folders: GeoFolder[] = [
  { id: "a", name: "A", createdAt: 1 },
  { id: "b", name: "B", createdAt: 2, parentId: "a" },
  { id: "c", name: "C", createdAt: 3, parentId: "b" },
  { id: "h", name: "H", createdAt: 4, hidden: true },
  { id: "hc", name: "HC", createdAt: 5, parentId: "h" },
];

describe("sanitizeGeoFolders", () => {
  it("keeps valid nesting and drops orphan/self parents", () => {
    const out = sanitizeGeoFolders([
      { id: "a", name: "A", createdAt: 1 },
      { id: "b", name: "B", createdAt: 2, parentId: "a" },
      { id: "orphan", name: "O", createdAt: 3, parentId: "missing" },
      { id: "self", name: "S", createdAt: 4, parentId: "self" },
      { id: "a", name: "dup", createdAt: 5 },
      { name: "no-id" },
      "junk",
    ]);
    expect(out.map((f) => f.id)).toEqual(["a", "b", "orphan", "self"]);
    expect(out.find((f) => f.id === "b")?.parentId).toBe("a");
    expect(out.find((f) => f.id === "orphan")?.parentId).toBeUndefined();
    expect(out.find((f) => f.id === "self")?.parentId).toBeUndefined();
  });

  it("breaks parent cycles deterministically", () => {
    const out = sanitizeGeoFolders([
      { id: "x", name: "X", createdAt: 1, parentId: "y" },
      { id: "y", name: "Y", createdAt: 2, parentId: "x" },
    ]);
    // Walking x→y→x repeats, so x becomes root; y keeps parent x.
    expect(out.find((f) => f.id === "x")?.parentId).toBeUndefined();
    expect(out.find((f) => f.id === "y")?.parentId).toBe("x");
    expect(folderAncestors(out, "y").map((f) => f.id)).toEqual(["x"]);
  });

  it("defaults createdAt and only keeps boolean hidden", () => {
    const out = sanitizeGeoFolders([{ id: "a", name: "A", hidden: "yes" }]);
    expect(out[0]).toEqual({ id: "a", name: "A", createdAt: 0 });
  });

  it("returns [] for non-arrays (older records without the field)", () => {
    expect(sanitizeGeoFolders(undefined)).toEqual([]);
    expect(sanitizeGeoFolders(null)).toEqual([]);
  });
});

describe("visibility inheritance", () => {
  it("items inherit hidden state from ancestor folders", () => {
    expect(isVisible({ folderId: "c" }, folders)).toBe(true);
    expect(isVisible({ folderId: "hc" }, folders)).toBe(false);
    expect(isVisible({ folderId: "h" }, folders)).toBe(false);
    expect(isVisible({ folderId: "missing" }, folders)).toBe(true);
    expect(isVisible({ hidden: true, folderId: "a" }, folders)).toBe(false);
    expect(isFolderChainHidden(folders, "hc")).toBe(true);
    expect(isFolderChainHidden(folders, "c")).toBe(false);
  });

  it("buildGeoJson (Geo3D) excludes descendants of hidden folders too", () => {
    const gj = buildGeoJson({
      markers: [],
      routes: [
        {
          id: "r1",
          name: "In hidden chain",
          description: "",
          category: "general",
          color: "#fff",
          style: "solid",
          points: [
            [36.8, 10.1],
            [36.9, 10.2],
          ],
          createdAt: 1,
          updatedAt: 1,
          folderId: "hc",
        },
        {
          id: "r2",
          name: "In visible chain",
          description: "",
          category: "general",
          color: "#fff",
          style: "solid",
          points: [
            [36.8, 10.1],
            [36.9, 10.2],
          ],
          createdAt: 1,
          updatedAt: 1,
          folderId: "c",
        },
      ],
      polygons: [],
      circles: [],
      folders,
      selected: null,
    });
    const ids = (gj.lines.features as Array<{ properties: { id: string } }>).map(
      (f) => f.properties.id,
    );
    expect(ids).toEqual(["r2"]);
  });
});

describe("tree operations", () => {
  it("descendantFolderIds and ancestors walk the chain", () => {
    expect([...descendantFolderIds(folders, "a")].sort()).toEqual(["b", "c"]);
    expect(folderAncestors(folders, "c").map((f) => f.id)).toEqual(["b", "a"]);
  });

  it("canReparentFolder prevents cycles and self-parenting", () => {
    expect(canReparentFolder(folders, "a", "c")).toBe(false); // descendant
    expect(canReparentFolder(folders, "a", "a")).toBe(false); // self
    expect(canReparentFolder(folders, "a", "missing")).toBe(false);
    expect(canReparentFolder(folders, "c", "a")).toBe(true);
    expect(canReparentFolder(folders, "c", undefined)).toBe(true);
    expect(canReparentFolder(folders, "c", null)).toBe(true);
  });

  it("planFolderDelete reparents children to the deleted folder's parent", () => {
    const plan = planFolderDelete(folders, "b");
    expect(plan.fallbackFolderId).toBe("a");
    expect(plan.folders.map((f) => f.id)).not.toContain("b");
    expect(plan.folders.find((f) => f.id === "c")?.parentId).toBe("a");

    const rootPlan = planFolderDelete(folders, "a");
    expect(rootPlan.fallbackFolderId).toBeUndefined();
    expect(rootPlan.folders.find((f) => f.id === "b")?.parentId).toBeUndefined();
  });

  it("reassignItemsOnFolderDelete moves items to parent or ungrouped without losing them", () => {
    const items = [{ id: "1", folderId: "b" }, { id: "2", folderId: "a" }, { id: "3" }];
    expect(reassignItemsOnFolderDelete(items, "b", "a")).toEqual([
      { id: "1", folderId: "a" },
      { id: "2", folderId: "a" },
      { id: "3" },
    ]);
    expect(reassignItemsOnFolderDelete(items, "b", undefined)).toEqual([
      { id: "1", folderId: undefined },
      { id: "2", folderId: "a" },
      { id: "3" },
    ]);
  });
});

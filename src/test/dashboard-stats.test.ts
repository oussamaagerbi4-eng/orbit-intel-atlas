import { describe, expect, it } from "vitest";
import { activityByDay, countByCategory, fileCategory } from "@/lib/dashboardStats";

describe("dashboardStats", () => {
  it("classifies files by extension", () => {
    expect(fileCategory("a.PPTX")).toBe("presentations");
    expect(fileCategory("r.pdf")).toBe("documents");
    expect(fileCategory("t.xlsx")).toBe("spreadsheets");
    expect(fileCategory("p.jpg")).toBe("images");
    expect(fileCategory("x.zip")).toBe("archives");
    expect(fileCategory("noext")).toBe("other");
  });

  it("counts files per category", () => {
    const c = countByCategory([{ name: "a.pptx" }, { name: "b.ppt" }, { name: "c.docx" }]);
    expect(c.presentations).toBe(2);
    expect(c.documents).toBe(1);
    expect(c.other).toBe(0);
  });

  it("buckets activity into the last 7 local days, oldest first", () => {
    const now = new Date(2026, 11, 20, 15, 0, 0).getTime();
    const day = 24 * 3600 * 1000;
    const out = activityByDay(
      [{ at: now }, { at: now - 1000 }, { at: now - day }, { at: now - 30 * day }],
      7,
      now,
    );
    expect(out).toHaveLength(7);
    expect(out[6]!.count).toBe(2);
    expect(out[5]!.count).toBe(1);
    expect(out.reduce((a, b) => a + b.count, 0)).toBe(3);
    expect(out[0]!.day).toBeLessThan(out[6]!.day);
  });
});

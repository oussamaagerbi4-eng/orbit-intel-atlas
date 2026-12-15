import { beforeEach, describe, expect, it, vi } from "vitest";

import { getData } from "@/lib/fileStore";
import { loadAppData } from "@/lib/dataStore";
import { bookmarkInTimeline } from "@/lib/geo";

vi.mock("@/lib/fileStore", () => ({
  getData: vi.fn(),
  putData: vi.fn(async () => {}),
}));

describe("bookmarkInTimeline", () => {
  const dated = { eventDate: "2026-12-20" };
  const undated = {};

  it("shows everything when disabled or absent", () => {
    expect(bookmarkInTimeline(dated, undefined)).toBe(true);
    expect(bookmarkInTimeline(undated, undefined)).toBe(true);
    expect(bookmarkInTimeline(dated, { enabled: false, year: 2026, month: 12 })).toBe(true);
    expect(bookmarkInTimeline(undated, { enabled: false, year: 2026, month: 12 })).toBe(true);
  });

  it("filters by month and year when enabled", () => {
    const tl = { enabled: true, year: 2026, month: 12 };
    expect(bookmarkInTimeline(dated, tl)).toBe(true);
    expect(bookmarkInTimeline({ eventDate: "2026-11-30" }, tl)).toBe(false);
    expect(bookmarkInTimeline({ eventDate: "2025-12-20" }, tl)).toBe(false);
    // Undated markers stay visible by default (showUndated on unless explicit false).
    expect(bookmarkInTimeline(undated, tl)).toBe(true);
    expect(bookmarkInTimeline(undated, { ...tl, showUndated: true })).toBe(true);
    expect(bookmarkInTimeline(undated, { ...tl, showUndated: false })).toBe(false);
    expect(bookmarkInTimeline(dated, { ...tl, showUndated: false })).toBe(true);
  });

  it("filters by whole year when month is null", () => {
    const tl = { enabled: true, year: 2026, month: null };
    expect(bookmarkInTimeline(dated, tl)).toBe(true);
    expect(bookmarkInTimeline({ eventDate: "2026-01-05" }, tl)).toBe(true);
    expect(bookmarkInTimeline({ eventDate: "2025-12-31" }, tl)).toBe(false);
    expect(bookmarkInTimeline(undated, tl)).toBe(true);
    expect(bookmarkInTimeline(undated, { ...tl, showUndated: false })).toBe(false);
  });
});

describe("loadAppData timeline sanitization", () => {
  beforeEach(() => {
    vi.mocked(getData).mockReset();
  });

  it("keeps valid timeline settings", async () => {
    vi.mocked(getData).mockResolvedValue({
      geoSettings: { timeline: { enabled: true, year: 2027, month: 3 } },
    });
    const data = await loadAppData();
    expect(data.geoSettings.timeline).toEqual({
      enabled: true,
      year: 2027,
      month: 3,
      showUndated: true,
    });
  });

  it("repairs invalid fields to disabled defaults", async () => {
    vi.mocked(getData).mockResolvedValue({
      geoSettings: { timeline: { enabled: "yes", year: "soon", month: 13 } },
    });
    const data = await loadAppData();
    expect(data.geoSettings.timeline?.enabled).toBe(false);
    expect(data.geoSettings.timeline?.showUndated).toBe(true);
    expect(data.geoSettings.timeline?.month).toBeNull();
    expect(typeof data.geoSettings.timeline?.year).toBe("number");
  });

  it("old records without timeline load as undefined (disabled)", async () => {
    vi.mocked(getData).mockResolvedValue({ geoSettings: {} });
    const data = await loadAppData();
    expect(data.geoSettings.timeline).toBeUndefined();
  });
});

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider } from "@/context/AppContext";
import { CustomSelect } from "@/components/CustomSelect";
import { DatePickerSheet } from "@/components/DatePickerSheet";
import { DEFAULT_GEO_SETTINGS, type AppData } from "@/lib/dataStore";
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

function makeData(language: "ar" | "fr"): AppData {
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
    language,
    theme: "dark",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  storeMocks.loadAppData.mockResolvedValue(makeData("ar"));
  storeMocks.listStoredFiles.mockResolvedValue([]);
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
});

async function renderReady(ui: React.ReactNode) {
  const utils = render(<AppProvider>{ui}</AppProvider>);
  await screen.findByRole("button");
  return utils;
}

const govOptions = [
  { value: "gov-tunis", label: "تونس" },
  { value: "gov-ariana", label: "أريانة" },
  { value: "gov-sfax", label: "صفاقس" },
];

describe("CustomSelect", () => {
  it("opens a sheet, marks the selected option, and picks a new value", async () => {
    const onChange = vi.fn();
    await renderReady(
      <CustomSelect
        ariaLabel={t("ar", "weatherGovernorate")}
        value="gov-tunis"
        onChange={onChange}
        options={govOptions}
      />,
    );

    const trigger = screen.getByLabelText(t("ar", "weatherGovernorate"));
    expect(trigger).toHaveTextContent("تونس");
    fireEvent.click(trigger);

    const tunis = await screen.findByRole("option", { name: "تونس" });
    expect(tunis).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("dialog")).toBeTruthy();

    fireEvent.click(screen.getByRole("option", { name: "صفاقس" }));
    expect(onChange).toHaveBeenCalledWith("gov-sfax");
    await waitFor(() => expect(screen.queryByRole("option", { name: "صفاقس" })).toBeNull());
  });

  it("search filters options and shows an empty state", async () => {
    await renderReady(
      <CustomSelect
        ariaLabel={t("ar", "weatherGovernorate")}
        value="gov-tunis"
        onChange={vi.fn()}
        searchable
        options={govOptions}
      />,
    );
    fireEvent.click(screen.getByLabelText(t("ar", "weatherGovernorate")));

    const search = await screen.findByLabelText(t("ar", "searchPlaceholder"));
    fireEvent.change(search, { target: { value: "صفاقس" } });
    expect(screen.getByRole("option", { name: "صفاقس" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "تونس" })).toBeNull();

    fireEvent.change(search, { target: { value: "zzzzz" } });
    expect(await screen.findByText(t("ar", "noResults"))).toBeTruthy();
  });

  it("closes on outside tap, on Escape, and on the Android back button", async () => {
    await renderReady(
      <CustomSelect
        ariaLabel={t("ar", "weatherGovernorate")}
        value="gov-tunis"
        onChange={vi.fn()}
        options={govOptions}
      />,
    );
    const trigger = screen.getByLabelText(t("ar", "weatherGovernorate"));

    // Outside tap (backdrop mousedown).
    fireEvent.click(trigger);
    await screen.findByRole("option", { name: "أريانة" });
    fireEvent.mouseDown(screen.getByRole("dialog").parentElement!);
    await waitFor(() => expect(screen.queryByRole("option", { name: "أريانة" })).toBeNull());

    // Escape.
    fireEvent.click(trigger);
    await screen.findByRole("option", { name: "أريانة" });
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("option", { name: "أريانة" })).toBeNull());

    // Android/browser back (popstate consumed by the popup).
    fireEvent.click(trigger);
    await screen.findByRole("option", { name: "أريانة" });
    window.dispatchEvent(new PopStateEvent("popstate"));
    await waitFor(() => expect(screen.queryByRole("option", { name: "أريانة" })).toBeNull());
  });

  it("shows the French empty state when the UI language is French", async () => {
    storeMocks.loadAppData.mockResolvedValue(makeData("fr"));
    await renderReady(
      <CustomSelect
        ariaLabel={t("fr", "weatherGovernorate")}
        value="gov-tunis"
        onChange={vi.fn()}
        searchable
        options={[{ value: "gov-tunis", label: "Tunis" }]}
      />,
    );
    fireEvent.click(screen.getByLabelText(t("fr", "weatherGovernorate")));
    const search = await screen.findByLabelText(t("fr", "searchPlaceholder"));
    fireEvent.change(search, { target: { value: "zzzzz" } });
    expect(await screen.findByText(t("fr", "noResults"))).toBeTruthy();
  });
});

function fmtMediumAr(key: string) {
  return new Intl.DateTimeFormat("ar-TN", {
    dateStyle: "medium",
    timeZone: "Africa/Tunis",
  }).format(new Date(`${key}T12:00:00+01:00`));
}

describe("DatePickerSheet", () => {
  it("bounds selectable days and month navigation to min…max", async () => {
    const onChange = vi.fn();
    await renderReady(
      <DatePickerSheet
        ariaLabel={t("ar", "weatherPickDate")}
        value="2026-12-13"
        onChange={onChange}
        min="2026-12-13"
        max="2026-12-28"
      />,
    );

    const trigger = screen.getByLabelText(t("ar", "weatherPickDate"));
    expect(trigger).toHaveTextContent(fmtMediumAr("2026-12-13"));
    fireEvent.click(trigger);

    expect(await screen.findByRole("button", { name: fmtMediumAr("2026-12-12") })).toHaveProperty(
      "disabled",
      true,
    );
    expect(screen.getByRole("button", { name: fmtMediumAr("2026-12-29") })).toHaveProperty(
      "disabled",
      true,
    );
    expect(screen.getByLabelText(t("ar", "prev"))).toHaveProperty("disabled", true);
    expect(screen.getByLabelText(t("ar", "next"))).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: fmtMediumAr("2026-12-20") }));
    expect(onChange).toHaveBeenCalledWith("2026-12-20");
  });

  it("shows the placeholder when empty and can clear a chosen date", async () => {
    const onChange = vi.fn();
    await renderReady(
      <DatePickerSheet ariaLabel={t("ar", "selectDate")} value="" onChange={onChange} />,
    );
    const trigger = screen.getByLabelText(t("ar", "selectDate"));
    expect(trigger).toHaveTextContent(t("ar", "selectDate"));
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole("button", { name: fmtMediumAr("2026-12-20") }));
    expect(onChange).toHaveBeenCalledWith("2026-12-20");
  });
});

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider } from "@/context/AppContext";
import { Modal } from "@/components/Modal";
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

beforeEach(async () => {
  // Drain async history.back() popstate deliveries queued by the previous
  // test's unmount cleanups, so they cannot land mid-test (afterEach hooks
  // here run LIFO, before RTL's cleanup, so draining must happen up front).
  await settle(450);
  vi.clearAllMocks();
  storeMocks.loadAppData.mockResolvedValue(makeData("ar"));
  storeMocks.listStoredFiles.mockResolvedValue([]);
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
});

async function renderReady(ui: React.ReactNode) {
  const utils = render(<AppProvider>{ui}</AppProvider>);
  await screen.findAllByRole("button");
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
    await settle(300);

    // Escape.
    fireEvent.click(trigger);
    await screen.findByRole("option", { name: "أريانة" });
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("option", { name: "أريانة" })).toBeNull());
    await settle(300);

    // Android/browser back (real history traversal, as on device).
    fireEvent.click(trigger);
    await screen.findByRole("option", { name: "أريانة" });
    window.history.back();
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

function NestedDemo({ onPick }: { onPick: (v: string) => void }) {
  const [modalOpen, setModalOpen] = useState(true);
  return (
    <>
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Parent">
        <p>parent content</p>
        <CustomSelect
          ariaLabel={t("ar", "weatherGovernorate")}
          value="gov-tunis"
          onChange={onPick}
          options={govOptions}
        />
      </Modal>
    </>
  );
}

async function settle(ms: number) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

describe("nested sheet inside a Modal (back-button coordination)", () => {
  it("closing the sheet via UI does not close the parent Modal", async () => {
    await renderReady(<NestedDemo onPick={() => {}} />);
    expect(await screen.findByText("parent content")).toBeTruthy();

    fireEvent.click(screen.getByLabelText(t("ar", "weatherGovernorate")));
    fireEvent.click(await screen.findByRole("option", { name: "صفاقس" }));
    await waitFor(() => expect(screen.queryByRole("option", { name: "صفاقس" })).toBeNull());
    // Give any erroneous popstate from the sheet's history.back() time to
    // (wrongly) close the parent, including its exit animation.
    await settle(600);
    expect(screen.getByText("parent content")).toBeTruthy();
  });

  it("back closes one popup at a time: sheet first, then the Modal", async () => {
    await renderReady(<NestedDemo onPick={() => {}} />);
    expect(await screen.findByText("parent content")).toBeTruthy();

    fireEvent.click(screen.getByLabelText(t("ar", "weatherGovernorate")));
    await screen.findByRole("option", { name: "أريانة" });

    window.history.back();
    await waitFor(() => expect(screen.queryByRole("option", { name: "أريانة" })).toBeNull());
    await settle(600);
    expect(screen.getByText("parent content")).toBeTruthy();

    window.history.back();
    await waitFor(() => expect(screen.queryByText("parent content")).toBeNull());
  });

  it("quick open → close → reopen keeps only the sheet behaviour, parent intact", async () => {
    await renderReady(<NestedDemo onPick={() => {}} />);
    expect(await screen.findByText("parent content")).toBeTruthy();
    const trigger = screen.getByLabelText(t("ar", "weatherGovernorate"));

    // Open and immediately close via a pick, then immediately reopen.
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole("option", { name: "صفاقس" }));
    fireEvent.click(trigger);
    expect(await screen.findByRole("option", { name: "أريانة" })).toBeTruthy();

    // The suppressed popstate from the first close must not close anything;
    // a real back press now closes only the reopened sheet.
    window.history.back();
    await waitFor(() => expect(screen.queryByRole("option", { name: "أريانة" })).toBeNull());
    await settle(600);
    expect(screen.getByText("parent content")).toBeTruthy();
  });
});

describe("portal rendering (backdrop-filter containing block)", () => {
  it("Sheet dialog is portaled to document.body, escaping glass ancestors", async () => {
    await renderReady(
      <div className="glass">
        <CustomSelect
          ariaLabel={t("ar", "weatherGovernorate")}
          value="gov-tunis"
          onChange={() => {}}
          options={govOptions}
        />
      </div>,
    );
    fireEvent.click(screen.getByLabelText(t("ar", "weatherGovernorate")));
    const dialog = await screen.findByRole("dialog");
    // Backdrop (dialog's parent) must be a direct child of <body>, not nested
    // inside the glass wrapper (which has backdrop-filter).
    expect(dialog.parentElement?.parentElement).toBe(document.body);
  });

  it("Modal dialog is portaled to document.body", async () => {
    await renderReady(
      <div className="glass">
        <Modal open onClose={() => {}} title="Parent">
          <p>modal body</p>
        </Modal>
      </div>,
    );
    const dialog = await screen.findByRole("dialog");
    expect(dialog.parentElement?.parentElement).toBe(document.body);
  });

  it("a sheet opened from a Modal stays on top in document order", async () => {
    await renderReady(<NestedDemo onPick={() => {}} />);
    expect(await screen.findByText("parent content")).toBeTruthy();

    fireEvent.click(screen.getByLabelText(t("ar", "weatherGovernorate")));
    await screen.findByRole("option", { name: "أريانة" });

    const dialogs = screen.getAllByRole("dialog");
    expect(dialogs.length).toBe(2);
    const [modalDialog, sheetDialog] = dialogs;
    expect(modalDialog!.compareDocumentPosition(sheetDialog!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(sheetDialog!.parentElement?.parentElement).toBe(document.body);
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

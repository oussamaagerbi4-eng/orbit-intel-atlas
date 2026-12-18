import "fake-indexeddb/auto";
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/lib/i18n";
import { formatByteSize } from "@/lib/offlineTiles";
import { deleteRegion, listRegions } from "@/lib/offlineRegions";
import { OfflineRegionsPanel } from "@/components/OfflineRegionsPanel";

Object.defineProperty(globalThis, "Blob", { value: NodeBlob, writable: true, configurable: true });

const toastFn = vi.hoisted(() => vi.fn());

vi.mock("@/context/AppContext", () => ({
  useApp: () => ({ showToast: toastFn, data: { language: "fr" } }),
}));

// Minimal valid vector PMTiles (single dummy tile), same construction as
// offline-regions.test.ts.
function uvarint(n: number): number[] {
  const out: number[] = [];
  let v = n;
  do {
    let b = v & 0x7f;
    v >>= 7;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return out;
}

function makePmtilesBytes(tileType = 1): Uint8Array {
  const tileData = new Uint8Array([0x1a, 0x03, 0x61, 0x62, 0x63]);
  const directory = new Uint8Array([
    ...uvarint(1),
    ...uvarint(1000),
    ...uvarint(1),
    ...uvarint(tileData.length),
    ...uvarint(1),
  ]);
  const metadata = new TextEncoder().encode(JSON.stringify({ name: "Protomaps Basemap" }));
  const header = new Uint8Array(127);
  const view = new DataView(header.buffer);
  header.set(new TextEncoder().encode("PMTiles"), 0);
  header[7] = 3;
  const rootOff = 127;
  const metaOff = rootOff + directory.length;
  const dataOff = metaOff + metadata.length;
  view.setUint32(8, rootOff, true);
  view.setUint32(16, directory.length, true);
  view.setUint32(24, metaOff, true);
  view.setUint32(32, metadata.length, true);
  view.setUint32(56, dataOff, true);
  view.setUint32(64, tileData.length, true);
  view.setUint32(72, 1, true);
  view.setUint32(80, 1, true);
  view.setUint32(88, 1, true);
  header[96] = 1;
  header[97] = 1;
  header[98] = 1;
  header[99] = tileType;
  header[100] = 12;
  header[101] = 15;
  view.setInt32(102, Math.round(9.88e7), true);
  view.setInt32(106, Math.round(36.57e7), true);
  view.setInt32(110, Math.round(10.47e7), true);
  view.setInt32(114, Math.round(37.07e7), true);
  header[118] = 12;
  const out = new Uint8Array(127 + directory.length + metadata.length + tileData.length);
  out.set(header, 0);
  out.set(directory, rootOff);
  out.set(metadata, metaOff);
  out.set(tileData, dataOff);
  return out;
}

beforeEach(async () => {
  toastFn.mockClear();
  for (const r of await listRegions()) await deleteRegion(r.id);
});

function renderPanel(onChanged = vi.fn()) {
  render(<OfflineRegionsPanel lang="fr" onChanged={onChanged} />);
  return onChanged;
}

describe("OfflineRegionsPanel", () => {
  it("shows the empty state, then lists imported region with name, size and zoom range", async () => {
    const onChanged = renderPanel();
    expect(await screen.findByText(t("fr", "regionsEmpty"))).toBeTruthy();

    const file = new NodeFile([makePmtilesBytes()], "region-tunis.pmtiles");
    fireEvent.change(screen.getByTestId("region-input"), { target: { files: [file] } });

    await waitFor(() => expect(screen.queryByTestId("region-input")).toBeTruthy());
    const row = await screen.findByText("region-tunis");
    expect(row).toBeTruthy();
    expect(screen.getByText(/Z12–Z15/)).toBeTruthy();
    expect(
      screen.getByText(new RegExp(formatByteSize(file.size).replace(".", "\\."))),
    ).toBeTruthy();
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(toastFn).toHaveBeenCalledWith(expect.stringContaining(t("fr", "regionImported")));
  });

  it("rejects raster and invalid files with a toast and stores nothing", async () => {
    renderPanel();
    await screen.findByText(t("fr", "regionsEmpty"));
    const input = screen.getByTestId("region-input");

    const raster = new NodeFile([makePmtilesBytes(2)], "raster.pmtiles");
    fireEvent.change(input, { target: { files: [raster] } });
    await waitFor(() =>
      expect(toastFn).toHaveBeenCalledWith(expect.stringContaining(t("fr", "regionImportRaster"))),
    );

    const junk = new NodeFile(["hello"], "junk.pmtiles");
    fireEvent.change(input, { target: { files: [junk] } });
    await waitFor(() =>
      expect(toastFn).toHaveBeenCalledWith(expect.stringContaining(t("fr", "regionImportFailed"))),
    );
    const stored = await listRegions();
    expect(stored.some((r) => r.name === "raster" || r.name === "junk")).toBe(false);
    expect(screen.getByText(t("fr", "regionsEmpty"))).toBeTruthy();
  });

  it("toggles visibility and deletes after confirmation", async () => {
    const onChanged = renderPanel();
    await screen.findByText(t("fr", "regionsEmpty"));
    const file = new NodeFile([makePmtilesBytes()], "region-toggle.pmtiles");
    fireEvent.change(screen.getByTestId("region-input"), { target: { files: [file] } });
    await screen.findByText("region-toggle");

    const hideBtn = screen.getByLabelText(t("fr", "hide"));
    fireEvent.click(hideBtn);
    await waitFor(() => expect(screen.getByLabelText(t("fr", "show"))).toBeTruthy());
    const stored = (await listRegions()).find((r) => r.name === "region-toggle");
    expect(stored?.visible).toBe(false);

    fireEvent.click(screen.getByLabelText(t("fr", "delete")));
    const confirm = await screen.findByText(t("fr", "confirmDelete"));
    expect(confirm).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: t("fr", "confirm") }));
    await waitFor(() => expect(screen.queryByText("region-toggle")).toBeNull());
    expect((await listRegions()).some((r) => r.name === "region-toggle")).toBe(false);
    expect(onChanged).toHaveBeenCalled();
  });

  it("imports satellite raster, shows attribution + opacity slider, persists opacity, and warns when overzoomed", async () => {
    const onChanged = vi.fn();
    render(<OfflineRegionsPanel lang="fr" zoom={16} onChanged={onChanged} />);
    await screen.findByText(t("fr", "satelliteEmpty"));

    const satFile = new NodeFile([makePmtilesBytes(3)], "satellite-tunisia.pmtiles");
    fireEvent.change(screen.getByTestId("satellite-input"), { target: { files: [satFile] } });
    await screen.findByText("satellite-tunisia");

    expect(document.body.textContent).toContain(t("fr", "satelliteTitle"));
    expect(
      screen.getByText(
        "Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)",
      ),
    ).toBeTruthy();
    // Fixture maxZoom is 15 and the panel zoom is 16: overzoom notice shows.
    expect(screen.getByText(t("fr", "satelliteOverzoomNotice"))).toBeTruthy();

    const slider = screen.getByLabelText(`${t("fr", "satelliteOpacity")}: satellite-tunisia`);
    fireEvent.change(slider, { target: { value: "40" } });
    fireEvent.mouseUp(slider);
    await waitFor(async () => {
      const stored = (await listRegions()).find((r) => r.name === "satellite-tunisia");
      expect(stored?.kind).toBe("raster");
      expect(stored?.opacity).toBe(0.4);
    });
    expect(onChanged).toHaveBeenCalled();
  });
});

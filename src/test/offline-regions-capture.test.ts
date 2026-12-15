import { describe, expect, it, vi } from "vitest";

import { captureLeafletBaseCanvas } from "@/lib/mapReportCapture";
import type { Map as LeafletMap } from "leaflet";

interface DrawCall {
  source: unknown;
}

function stubCanvas2d(calls: DrawCall[]) {
  const ctx = {
    scale: vi.fn(),
    drawImage: vi.fn((...args: unknown[]) => {
      calls.push({ source: args[0] });
    }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ctx as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(
    () => "data:image/png;base64,AAAA",
  );
  return ctx;
}

function fakeTileRect(tile: HTMLElement, left: number, top: number, width: number, height: number) {
  tile.getBoundingClientRect = () =>
    ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe("captureLeafletBaseCanvas with region canvas tiles", () => {
  it("stitches canvas.leaflet-tile regions over img tiles in DOM order", () => {
    const calls: DrawCall[] = [];
    stubCanvas2d(calls);

    const container = document.createElement("div");
    Object.defineProperty(container, "clientWidth", { value: 200 });
    Object.defineProperty(container, "clientHeight", { value: 100 });
    container.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 200,
        height: 100,
        right: 200,
        bottom: 100,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    const img = document.createElement("img");
    img.className = "leaflet-tile";
    fakeTileRect(img, 0, 0, 200, 100);
    Object.defineProperty(img, "complete", { value: true });
    Object.defineProperty(img, "naturalWidth", { value: 200 });
    Object.defineProperty(img, "naturalHeight", { value: 100 });

    const canvasTile = document.createElement("canvas");
    canvasTile.className = "leaflet-tile";
    canvasTile.width = 256;
    canvasTile.height = 256;
    fakeTileRect(canvasTile, 0, 0, 200, 100);

    container.appendChild(img);
    container.appendChild(canvasTile);
    document.body.appendChild(container);

    const canvas = captureLeafletBaseCanvas({} as LeafletMap, container);
    expect(canvas).toBeInstanceOf(HTMLCanvasElement);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.source).toBe(img);
    expect(calls[1]?.source).toBe(canvasTile);
    container.remove();
  });

  it("still rejects when no tiles are loaded", () => {
    stubCanvas2d([]);
    const container = document.createElement("div");
    Object.defineProperty(container, "clientWidth", { value: 100 });
    Object.defineProperty(container, "clientHeight", { value: 100 });
    expect(() => captureLeafletBaseCanvas({} as LeafletMap, container)).toThrow(/No map tiles/);
  });
});

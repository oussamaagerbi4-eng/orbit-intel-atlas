import { describe, expect, it, vi } from "vitest";

import {
  HEAT_MAX_POINTS,
  heatColor,
  heatMapLibreColorExpression,
  renderHeatToCanvas,
  sampleHeatPoints,
} from "@/lib/heat";

describe("heatColor ramp", () => {
  it("is transparent at 0 and full red at 1", () => {
    expect(heatColor(0)).toEqual([0, 0, 255, 0]);
    expect(heatColor(1)).toEqual([255, 0, 0, 255]);
  });

  it("interpolates between stops", () => {
    // 0.5 is halfway between cyan (0.4) and green (0.6).
    expect(heatColor(0.5)).toEqual([0, 255, 128, 153]);
    expect(heatColor(0.2)).toEqual([0, 0, 255, 140]);
  });

  it("clamps out-of-range input", () => {
    expect(heatColor(-3)).toEqual(heatColor(0));
    expect(heatColor(99)).toEqual(heatColor(1));
    expect(heatColor(Number.NaN)).toEqual(heatColor(0));
  });

  it("exports the same ramp as a MapLibre interpolate expression", () => {
    const expr = heatMapLibreColorExpression();
    expect(expr.slice(0, 3)).toEqual(["interpolate", ["linear"], ["heatmap-density"]]);
    expect(expr).toContain(1);
    expect(expr).toContain("rgba(255,0,0,1)");
  });
});

describe("sampleHeatPoints", () => {
  it("passes small lists through and caps large ones evenly", () => {
    const small = Array.from({ length: 10 }, (_, i) => ({ x: i, y: i }));
    expect(sampleHeatPoints(small)).toHaveLength(10);

    const big = Array.from({ length: 5000 }, (_, i) => ({ x: i, y: i }));
    const sampled = sampleHeatPoints(big);
    expect(sampled.length).toBeLessThanOrEqual(HEAT_MAX_POINTS);
    expect(sampled[0]).toEqual({ x: 0, y: 0 });
    // Even stride: consecutive samples are a constant distance apart.
    const step = sampled[1]!.x - sampled[0]!.x;
    expect(step).toBeGreaterThan(1);
    expect(sampled[1]!.x - sampled[0]!.x).toBe(sampled[2]!.x - sampled[1]!.x);
  });
});

describe("renderHeatToCanvas", () => {
  it("accumulates a radial gradient per point and draws the tinted layer", () => {
    interface StubCtx {
      gradients: number;
      drawn: number;
      put: number;
      fillStyle: string;
      globalCompositeOperation: string;
      createRadialGradient: () => { addColorStop: () => void };
      beginPath: () => void;
      arc: () => void;
      fill: () => void;
      getImageData: (x: number, y: number, w: number, h: number) => { data: Uint8ClampedArray };
      putImageData: () => void;
      drawImage: () => void;
    }
    const stub: StubCtx = {
      gradients: 0,
      drawn: 0,
      put: 0,
      fillStyle: "",
      globalCompositeOperation: "",
      createRadialGradient: () => {
        stub.gradients += 1;
        return { addColorStop: () => {} };
      },
      beginPath: () => {},
      arc: () => {},
      fill: () => {},
      getImageData: (_x, _y, w, h) => {
        const data = new Uint8ClampedArray(w * h * 4);
        data[3] = 255; // one hot pixel so normalization has a max
        return { data };
      },
      putImageData: () => {
        stub.put += 1;
      },
      drawImage: () => {
        stub.drawn += 1;
      },
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      stub as unknown as CanvasRenderingContext2D,
    );
    try {
      const main = document.createElement("canvas");
      const ctx = main.getContext("2d")!;
      renderHeatToCanvas(
        ctx,
        [
          { x: 10, y: 10 },
          { x: 30, y: 20 },
          { x: 50, y: 40 },
        ],
        100,
        80,
        20,
      );
      expect(stub.gradients).toBe(3);
      expect(stub.put).toBe(1);
      expect(stub.drawn).toBeGreaterThanOrEqual(1);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("is a no-op for empty point sets", () => {
    const ctx = document.createElement("canvas").getContext("2d");
    expect(() =>
      renderHeatToCanvas(ctx as CanvasRenderingContext2D, [], 100, 80, 20),
    ).not.toThrow();
  });
});

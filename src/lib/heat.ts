/**
 * Shared heatmap density math for Geo2D (canvas overlay) and Geo3D
 * (MapLibre native heatmap layer). Pure and offline: density is computed
 * locally from the currently visible bookmarks — no data is ever modified.
 *
 * Color ramp (relative density 0..1 → transparent blue → … → red), shared
 * verbatim by both renderers so the two screens always agree.
 */

export type HeatStop = readonly [number, readonly [number, number, number, number]];

export const HEAT_STOPS: readonly HeatStop[] = [
  [0, [0, 0, 255, 0]],
  [0.2, [0, 0, 255, 140]],
  [0.4, [0, 255, 255, 153]],
  [0.6, [0, 255, 0, 153]],
  [0.75, [255, 255, 0, 191]],
  [0.9, [255, 128, 0, 230]],
  [1, [255, 0, 0, 255]],
];

/** Interpolated RGBA color for a normalized density value in [0, 1]. */
export function heatColor(t: number): [number, number, number, number] {
  const x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0));
  for (let i = 1; i < HEAT_STOPS.length; i++) {
    const [t1, c1] = HEAT_STOPS[i]!;
    if (x <= t1) {
      const [t0, c0] = HEAT_STOPS[i - 1]!;
      const f = t1 === t0 ? 0 : (x - t0) / (t1 - t0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f),
        Math.round(c0[3] + (c1[3] - c0[3]) * f),
      ];
    }
  }
  return [...HEAT_STOPS[HEAT_STOPS.length - 1]![1]] as [number, number, number, number];
}

/** CSS rgba string for one ramp stop (MapLibre paint / canvas gradients). */
export function heatStopCss(stop: HeatStop): string {
  const [r, g, b, a] = stop[1];
  return `rgba(${r},${g},${b},${String(Number((a / 255).toFixed(3)))})`;
}

/** MapLibre `heatmap-color` interpolate expression built from the same ramp. */
export function heatMapLibreColorExpression(): unknown[] {
  const expr: unknown[] = ["interpolate", ["linear"], ["heatmap-density"]];
  for (const stop of HEAT_STOPS) {
    expr.push(stop[0], heatStopCss(stop));
  }
  return expr;
}

export const HEAT_MAX_POINTS = 2000;

/** Evenly strides a large point list down to at most `cap` samples. */
export function sampleHeatPoints<T>(points: readonly T[], cap = HEAT_MAX_POINTS): T[] {
  if (points.length <= cap) return [...points];
  const stride = Math.ceil(points.length / cap);
  const out: T[] = [];
  for (let i = 0; i < points.length && out.length < cap; i += stride) {
    out.push(points[i]!);
  }
  return out;
}

export interface HeatCanvasPoint {
  x: number;
  y: number;
}

/**
 * Renders a density heat layer into `ctx` (coordinates are in the target's
 * current transform units). Accumulates radial gradients on an offscreen
 * alpha canvas, normalizes by the maximum density, then colorizes through
 * the shared ramp. No-op when a 2D context is unavailable.
 */
export function renderHeatToCanvas(
  ctx: CanvasRenderingContext2D,
  points: readonly HeatCanvasPoint[],
  width: number,
  height: number,
  radius: number,
): void {
  if (!points.length || width <= 0 || height <= 0 || radius <= 0) return;
  const alpha = document.createElement("canvas");
  alpha.width = Math.ceil(width);
  alpha.height = Math.ceil(height);
  const actx = alpha.getContext("2d");
  if (!actx) return;

  actx.globalCompositeOperation = "lighter";
  for (const p of points) {
    const grad = actx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
    grad.addColorStop(0, "rgba(0,0,0,1)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    actx.fillStyle = grad;
    actx.beginPath();
    actx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    actx.fill();
  }

  const img = actx.getImageData(0, 0, alpha.width, alpha.height);
  const data = img.data;
  let max = 0;
  for (let i = 3; i < data.length; i += 4) {
    const a = data[i]!;
    if (a > max) max = a;
  }
  if (max === 0) return;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = heatColor(data[i + 3]! / max);
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  }
  const tinted = document.createElement("canvas");
  tinted.width = alpha.width;
  tinted.height = alpha.height;
  const tctx = tinted.getContext("2d");
  if (!tctx) return;
  tctx.putImageData(img, 0, 0);
  ctx.drawImage(tinted, 0, 0);
}

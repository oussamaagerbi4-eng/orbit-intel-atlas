import type {
  GeoCircle,
  GeoFolder,
  GeoPolygon,
  GeoRoute,
  MapBookmark,
  RouteLineStyle,
} from "@/lib/dataStore";

const EARTH_R = 6371008.8;
const RAD = Math.PI / 180;

/** Point at a bearing (degrees) and distance (meters) from [lat, lng]. */
export function destinationPoint(
  lat: number,
  lng: number,
  bearingDeg: number,
  meters: number,
): [number, number] {
  const d = meters / EARTH_R;
  const br = bearingDeg * RAD;
  const lat1 = lat * RAD;
  const lng1 = lng * RAD;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(br),
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(br) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2),
    );
  return [lat2 / RAD, ((lng2 / RAD + 540) % 360) - 180];
}

/** Geodesic circle as a closed [lat, lng] ring (first point repeated at the end). */
export function circleRing(
  center: [number, number],
  radius: number,
  steps = 72,
): Array<[number, number]> {
  const ring: Array<[number, number]> = [];
  for (let i = 0; i < steps; i++)
    ring.push(destinationPoint(center[0], center[1], (360 * i) / steps, radius));
  ring.push(ring[0]!);
  return ring;
}

export function circleArea(radius: number): number {
  return Math.PI * radius * radius;
}

export type FeatureKind = "marker" | "route" | "zone" | "circle";

export interface FeatureRef {
  kind: FeatureKind;
  id: string;
}

type Hideable = { hidden?: boolean; folderId?: string };

/**
 * A feature is shown when neither it nor its folder (or any ancestor
 * folder) is hidden. An orphan folderId (missing folder) stays visible,
 * matching the historical flat behavior.
 */
export function isVisible(item: Hideable, folders: GeoFolder[]): boolean {
  if (item.hidden) return false;
  if (!item.folderId) return true;
  const byId = new Map(folders.map((x) => [x.id, x]));
  const seen = new Set<string>();
  let cur = byId.get(item.folderId);
  while (cur && !seen.has(cur.id)) {
    if (cur.hidden) return false;
    seen.add(cur.id);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return true;
}

const VALID_ROUTE_STYLES: readonly RouteLineStyle[] = ["solid", "dashed", "dotted"];

/**
 * Rendering-only normalization: Geo3D layers filter on exact style values,
 * so a missing/unsupported style (legacy or hand-edited records) renders as
 * "solid" instead of disappearing. Stored routes are never mutated.
 */
export function normalizeRouteStyle(style: unknown): RouteLineStyle {
  return VALID_ROUTE_STYLES.includes(style as RouteLineStyle)
    ? (style as RouteLineStyle)
    : "solid";
}

export function buildGeoJson(params: {
  markers: MapBookmark[];
  routes: GeoRoute[];
  polygons: GeoPolygon[];
  circles: GeoCircle[];
  folders: GeoFolder[];
  selected: FeatureRef | null;
}) {
  const { folders, selected } = params;
  const sel = (kind: FeatureKind, id: string) =>
    selected?.kind === kind && selected.id === id ? 1 : 0;
  const lines = params.routes
    .filter((r) => isVisible(r, folders) && r.points.length >= 2)
    .map((r) => ({
      type: "Feature" as const,
      properties: {
        id: r.id,
        kind: "route",
        color: r.color,
        style: normalizeRouteStyle(r.style),
        selected: sel("route", r.id),
      },
      geometry: { type: "LineString" as const, coordinates: r.points.map(([la, ln]) => [ln, la]) },
    }));
  const zones = [
    ...params.polygons
      .filter((p) => isVisible(p, folders) && p.points.length >= 3)
      .map((p) => ({
        type: "Feature" as const,
        properties: { id: p.id, kind: "zone", color: p.color, selected: sel("zone", p.id) },
        geometry: {
          type: "Polygon" as const,
          coordinates: [
            [...p.points, p.points[0]!].map(([la, ln]) => [ln, la]),
            ...(p.holes ?? []).map((hole) =>
              [...hole, hole[0]!].map(([la, ln]) => [ln, la]),
            ),
          ].filter((ring) => ring.length >= 4),
        },
      })),
    ...params.circles
      .filter((c) => isVisible(c, folders))
      .map((c) => ({
        type: "Feature" as const,
        properties: { id: c.id, kind: "circle", color: c.color, selected: sel("circle", c.id) },
        geometry: {
          type: "Polygon" as const,
          coordinates: [circleRing(c.center, c.radius).map(([la, ln]) => [ln, la])],
        },
      })),
  ];
  return {
    lines: { type: "FeatureCollection" as const, features: lines },
    zones: { type: "FeatureCollection" as const, features: zones },
  };
}

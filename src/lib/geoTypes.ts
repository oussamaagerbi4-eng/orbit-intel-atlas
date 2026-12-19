/**
 * Shared geo types/constants with no imports of their own. Keeping these in
 * a leaf module breaks the former geo <-> dataStore <-> geoFolders cycle:
 * `geo.ts` and `geoFolders.ts` only need these types/helpers, and
 * `dataStore.ts` re-exports the types so existing imports keep working.
 */

export type GeoCategory =
  "hq" | "observation" | "checkpoint" | "target" | "logistics" | "hazard" | "general";

export type MarkerIconId = "crosshair" | "shield" | "eye" | "flag" | "radio" | "alert" | "pin";
export type RouteLineStyle = "solid" | "dashed" | "dotted";

export type DistanceUnitPreference = "auto" | "m" | "km";
export type AreaUnitPreference = "auto" | "m2" | "ha" | "km2";

export interface GeoFolder {
  id: string;
  name: string;
  hidden?: boolean;
  createdAt: number;
  /** Optional/additive: parent folder id; absent = root (older records are flat). */
  parentId?: string | undefined;
}

export const MARKER_ICONS: MarkerIconId[] = [
  "crosshair",
  "shield",
  "eye",
  "flag",
  "radio",
  "alert",
  "pin",
];

export const MARKER_DEFAULT_SIZE = 28;
export const MARKER_MIN_SIZE = 16;
export const MARKER_MAX_SIZE = 72;

export function sanitizeMarkerSize(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.min(MARKER_MAX_SIZE, Math.max(MARKER_MIN_SIZE, Math.round(value)));
}

import { getData, putData } from './fileStore';

/**
 * Offline administrative boundaries for Tunisia.
 *
 * Files in `public/geo/` are derived from the HDX COD-AB Tunisia dataset
 * (OCHA FISS; source: INS Tunisie via UNICEF), licensed CC BY-IGO 3.0 —
 * see `public/geo/SOURCES.md` for provenance and processing details.
 *
 * Loading strategy: serve from the persistent IndexedDB cache when present;
 * otherwise fetch the bundled asset once (online or via the PWA cache),
 * validate it, cache it, and reuse it offline from then on. Because the
 * cache lives in the `data` store, boundaries are included in TIU backups.
 */

export type AdminBoundaryLevel = 'governorates' | 'delegations';

const SOURCES: Record<AdminBoundaryLevel, { url: string; cacheKey: string }> = {
  governorates: {
    url: `${import.meta.env.BASE_URL}geo/tunisia-governorates.geojson`,
    cacheKey: 'geoBoundariesTnGovV1',
  },
  delegations: {
    url: `${import.meta.env.BASE_URL}geo/tunisia-delegations.geojson`,
    cacheKey: 'geoBoundariesTnDelV1',
  },
};

export function isFeatureCollection(value: unknown): value is { type: 'FeatureCollection'; features: unknown[] } {
  if (!value || typeof value !== 'object') return false;
  const v = value as { type?: unknown; features?: unknown };
  return v.type === 'FeatureCollection' && Array.isArray(v.features);
}

export async function loadAdminBoundaries(
  level: AdminBoundaryLevel,
  fetchFn: typeof fetch = fetch,
): Promise<unknown | null> {
  const source = SOURCES[level];
  const cached = await getData<unknown>(source.cacheKey).catch(() => null);
  if (isFeatureCollection(cached)) return cached;
  try {
    const res = await fetchFn(source.url);
    if (!res.ok) return null;
    const json: unknown = await res.json();
    if (!isFeatureCollection(json)) return null;
    await putData(source.cacheKey, json).catch(() => undefined);
    return json;
  } catch {
    return null;
  }
}

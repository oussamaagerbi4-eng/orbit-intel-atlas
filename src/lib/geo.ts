/** Tunisia's extent as [[south, west], [north, east]]; the map opens fitted to it. */
export const TUNISIA_BOUNDS: [[number, number], [number, number]] = [
  [30.23, 7.52],
  [37.55, 11.6],
];

export type MapDirection = 'rtl' | 'ltr';

/**
 * Leaflet places its own controls by physical corner, so they must follow the reading
 * direction: zoom sits at the top-start corner and the attribution at the bottom-end one,
 * leaving top-end for the layer switcher and bottom-start for the route buttons.
 */
export function controlCorners(dir: MapDirection): {
  zoom: 'topleft' | 'topright';
  attribution: 'bottomleft' | 'bottomright';
} {
  return dir === 'rtl'
    ? { zoom: 'topright', attribution: 'bottomleft' }
    : { zoom: 'topleft', attribution: 'bottomright' };
}

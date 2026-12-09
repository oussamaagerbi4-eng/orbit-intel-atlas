import { describe, expect, it } from 'vitest';
import { affectedModules, filterChanges, savedChanges } from '@/lib/changeHistory';
import { pageFromPath } from '@/lib/pages';

describe('saved change history', () => {
  it('keeps the actual Geo3D saved date and affected file paths', () => {
    const entry = savedChanges.find((change) => change.shortId === '9d14ecb');
    expect(entry?.date).toBe('2026-12-09T00:50:17+01:00');
    expect(entry?.files).toContain('src/screens/Geo3DScreen.tsx');
    expect(entry?.files).toContain('src/lib/dataStore.ts');
  });
  it('sorts saved changes newest first by instant, not by timezone string', () => {
    const dates = savedChanges.map((change) => Date.parse(change.date));
    expect(dates).toEqual([...dates].sort((a, b) => b - a));
  });
  it('identifies the map and storage modules from affected files', () => {
    expect(affectedModules(['src/screens/Geo3DScreen.tsx', 'src/lib/dataStore.ts'])).toEqual(['geo3d', 'geo', 'historyStorage']);
  });
  it('finds saved changes by file path and localized module name', () => {
    expect(filterChanges(savedChanges, 'Geo3DScreen.tsx', 'ar').some((change) => change.shortId === '9d14ecb')).toBe(true);
    expect(filterChanges(savedChanges, 'حفظ البيانات', 'ar').length).toBeGreaterThan(0);
    expect(filterChanges(savedChanges, 'Stockage et sauvegardes', 'fr').length).toBeGreaterThan(0);
    expect(filterChanges(savedChanges, 'nonexistent-file-123456', 'fr')).toEqual([]);
  });
  it('matches the history navigation page', () => {
    expect(pageFromPath('/history')).toBe('history');
  });
});
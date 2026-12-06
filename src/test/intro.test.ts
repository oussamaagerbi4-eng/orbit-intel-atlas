import { describe, it, expect, beforeEach } from 'vitest';
import { INTRO_DURATION_MS, shouldShowIntro, resetIntroForTests } from '@/lib/intro';

describe('startup intro gating', () => {
  beforeEach(() => {
    resetIntroForTests();
  });

  it('plays the intro once, then never again for the life of the tab', () => {
    expect(shouldShowIntro()).toBe(true);
    expect(shouldShowIntro()).toBe(false);
    expect(shouldShowIntro()).toBe(false);
  });

  it('re-arms after a full launch', () => {
    expect(shouldShowIntro()).toBe(true);
    resetIntroForTests();
    expect(shouldShowIntro()).toBe(true);
  });

  it('runs for 5.6 seconds (2 seconds longer than the initial 3.6s sequence)', () => {
    expect(INTRO_DURATION_MS).toBe(5600);
  });
});

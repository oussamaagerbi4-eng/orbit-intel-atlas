// Total startup intro duration in milliseconds (3.6s original + 2s requested by owner).
export const INTRO_DURATION_MS = 5600;

// The startup intro is a one-time flourish: it plays when the app is launched in a
// browser tab, and never again while that tab stays open (page-to-page navigation
// must not replay it). The flag lives at module scope so a full reload re-arms it.
let introSeen = false;

export function shouldShowIntro(): boolean {
  if (introSeen) return false;
  introSeen = true;
  return true;
}

// Test hook only: puts the intro back into its "not yet shown" state.
export function resetIntroForTests(): void {
  introSeen = false;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

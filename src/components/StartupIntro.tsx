import { useEffect, useRef, useState } from 'react';
import { GLOBE_LAND_PATH } from '@/lib/globePaths';
import { INTRO_DURATION_MS, prefersReducedMotion } from '@/lib/intro';
import { t, type Lang } from '@/lib/i18n';

// Sequence: black -> radar -> Earth -> scan beam -> logo -> titles -> fade into the app.
const REDUCED_MS = 900;
const OUT_MS = 450;
const SKIP_OUT_MS = 280;

interface Props {
  lang: Lang;
  onDone: () => void;
}

export function StartupIntro({ lang, onDone }: Props) {
  const [leaving, setLeaving] = useState(false);
  const fired = useRef(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const beginExit = (ms: number) => {
    if (fired.current) return;
    fired.current = true;
    setLeaving(true);
    window.setTimeout(() => doneRef.current(), ms);
  };

  useEffect(() => {
    const total = prefersReducedMotion() ? REDUCED_MS : INTRO_DURATION_MS;
    const id = window.setTimeout(() => beginExit(OUT_MS), Math.max(0, total - OUT_MS));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') beginExit(SKIP_OUT_MS);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="tiu-intro"
      data-testid="startup-intro"
      data-leaving={leaving ? '1' : '0'}
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      {/* Radar: concentric rings with a slow rotating sweep. */}
      <div className="tiu-radar" aria-hidden="true" />

      {/* Digital Earth: land strip drifting behind a spherical graticule. */}
      <div className="tiu-globe" aria-hidden="true">
        <svg viewBox="0 0 400 400" className="tiu-globe-svg">
          <defs>
            <clipPath id="tiu-globe-clip">
              <circle cx="200" cy="200" r="150" />
            </clipPath>
            <radialGradient id="tiu-sea" cx="38%" cy="32%" r="78%">
              <stop offset="0%" stopColor="var(--tiu-sea-a)" />
              <stop offset="58%" stopColor="var(--tiu-sea-b)" />
              <stop offset="100%" stopColor="var(--tiu-sea-c)" />
            </radialGradient>
            <radialGradient id="tiu-vig" cx="38%" cy="32%" r="78%">
              <stop offset="52%" stopColor="var(--tiu-vig)" stopOpacity="0" />
              <stop offset="100%" stopColor="var(--tiu-vig)" stopOpacity="0.82" />
            </radialGradient>
          </defs>

          <circle cx="200" cy="200" r="150" fill="url(#tiu-sea)" />

          <g clipPath="url(#tiu-globe-clip)">
            <g transform="translate(50,50) scale(1.667)">
              <g className="tiu-land">
                <path
                  d={GLOBE_LAND_PATH}
                  fill="var(--tiu-land)"
                  fillOpacity="0.30"
                  stroke="var(--tiu-line)"
                  strokeOpacity="0.5"
                  strokeWidth="0.4"
                />
                <path
                  transform="translate(360,0)"
                  d={GLOBE_LAND_PATH}
                  fill="var(--tiu-land)"
                  fillOpacity="0.30"
                  stroke="var(--tiu-line)"
                  strokeOpacity="0.5"
                  strokeWidth="0.4"
                />
              </g>
            </g>

            {/* Graticule: latitude ellipses and longitude ellipses. */}
            <g fill="none" stroke="var(--tiu-line)" strokeOpacity="0.24" strokeWidth="0.9">
              <ellipse cx="200" cy="200" rx="150" ry="27" />
              <ellipse cx="200" cy="141" rx="131" ry="21" />
              <ellipse cx="200" cy="259" rx="131" ry="21" />
              <ellipse cx="200" cy="92" rx="94" ry="14" />
              <ellipse cx="200" cy="308" rx="94" ry="14" />
              <ellipse cx="200" cy="200" rx="50" ry="150" />
              <ellipse cx="200" cy="200" rx="100" ry="150" />
            </g>

            {/* Coordinate crosshair over the centre. */}
            <g stroke="var(--tiu-rim)" strokeOpacity="0.45" strokeWidth="0.9">
              <line x1="200" y1="176" x2="200" y2="192" />
              <line x1="200" y1="208" x2="200" y2="224" />
              <line x1="176" y1="200" x2="192" y2="200" />
              <line x1="208" y1="200" x2="224" y2="200" />
              <circle cx="200" cy="200" r="3.5" fill="none" />
            </g>

            <rect x="40" y="40" width="320" height="320" fill="url(#tiu-vig)" />
          </g>

          {/* Rim and coordinate ticks. */}
          <circle cx="200" cy="200" r="150" fill="none" stroke="var(--tiu-rim)" strokeOpacity="0.55" strokeWidth="1.2" />
          <circle cx="200" cy="200" r="157" fill="none" stroke="var(--tiu-rim)" strokeOpacity="0.13" strokeWidth="7" />
          <g
            fill="var(--tiu-rim)"
            fillOpacity="0.6"
            style={{ fontSize: '9px', letterSpacing: '0.08em' }}
            textAnchor="middle"
          >
            <text x="200" y="36">37°30′N</text>
            <text x="200" y="374">30°10′N</text>
            <text x="24" y="204">07°30′E</text>
            <text x="376" y="204">11°36′E</text>
          </g>
        </svg>

        {/* Scan beam sweeping down the globe. */}
        <div className="tiu-beam" />
      </div>

      {/* Logo, titles, skip. */}
      <div className="tiu-center">
        <div className="tiu-mark">
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <rect width="64" height="64" rx="14" fill="var(--tiu-plate)" />
            <circle cx="32" cy="32" r="17" fill="none" stroke="var(--tiu-rim)" strokeWidth="2.5" />
            <circle cx="32" cy="32" r="9" fill="none" stroke="var(--tiu-rim)" strokeWidth="1.5" opacity="0.6" />
            <circle cx="32" cy="32" r="3" fill="var(--tiu-rim)" />
            <line x1="32" y1="8" x2="32" y2="16" stroke="var(--tiu-rim)" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="32" y1="48" x2="32" y2="56" stroke="var(--tiu-rim)" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="8" y1="32" x2="16" y2="32" stroke="var(--tiu-rim)" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="48" y1="32" x2="56" y2="32" stroke="var(--tiu-rim)" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
          <span className="tiu-mark-sheen" aria-hidden="true" />
        </div>

        <div className="tiu-title" lang="en">
          TIU
        </div>
        <div className="tiu-sub" lang="en">
          TACTICAL INTELLIGENCE UNIT
        </div>
        <div className="tiu-sub-ar" lang="ar" dir="rtl">
          وحدة الاستعلامات التكتيكية
        </div>
      </div>

      <button
        type="button"
        className="tiu-skip"
        onClick={() => beginExit(SKIP_OUT_MS)}
        data-testid="startup-intro-skip"
      >
        {t(lang, 'skipIntro')}
      </button>
    </div>
  );
}

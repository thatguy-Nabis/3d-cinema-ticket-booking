'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { INTRO } from '@/config/intro.config';
import { MOVIE } from '@/config/showtimes.config';
import { runEnterTransition } from '@/lib/enterTransition';
import { jobScheduler } from '@/lib/jobScheduler';
import {
  getLoadSnapshot,
  notifyLeaderPainted,
  subscribeLoadManager,
} from '@/lib/loadManager';
import { registerLeaderElement } from '@/lib/reelController';
import { useBookingStore } from '@/store/useBookingStore';

const SPRITE_FRAMES = 12;
const TILE_SIZE = 128;
const SPROCKET_HOLE_COUNT = 6; // 4 visible + 2 extra for seamless pull-down step

type SubtitleTuple = readonly string[];

function getSubtitlesForCount(count: number): SubtitleTuple {
  if (count === 3) return INTRO.subtitles[3];
  if (count === 2) return INTRO.subtitles[2];
  return INTRO.subtitles[1];
}

/**
 * Generates ONE horizontal 12-frame sprite sheet (1536x128) of film grain,
 * dust specks, and vertical scratch hairlines across 3 frame-budget slices
 * (<= 4 ms per slice), then returns an Object URL animated exclusively on the
 * CSS GPU compositor (`transform: translate3d` + `steps(12)`).
 */
async function buildGrainSpriteSheetUrl(): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  const totalW = TILE_SIZE * SPRITE_FRAMES;
  const canvas = document.createElement('canvas');
  canvas.width = totalW;
  canvas.height = TILE_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) return null;

  let seed = 48271;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Paint in 3 slices of 4 tiles (<= 4 ms per frame under CPU throttling)
  const chunkFrames = 4;
  const chunkW = TILE_SIZE * chunkFrames;
  const chunkImg = ctx.createImageData(chunkW, TILE_SIZE);
  const chunkPixels = new Uint32Array(chunkImg.data.buffer);

  for (let startFrame = 0; startFrame < SPRITE_FRAMES; startFrame += chunkFrames) {
    await jobScheduler.schedule(() => {
      for (let i = 0; i < chunkPixels.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const n = (((seed >>> 24) & 0xff) / 255 - 0.5) * 22;
        const v = Math.max(0, Math.min(255, (128 + n) | 0));
        chunkPixels[i] = (255 << 24) | (v << 16) | (v << 8) | v;
      }
      ctx.putImageData(chunkImg, startFrame * TILE_SIZE, 0);

      for (let f = 0; f < chunkFrames; f++) {
        const frame = startFrame + f;
        const ox = frame * TILE_SIZE;
        const dustCount = 8 + Math.floor(nextRand() * 6);
        for (let i = 0; i < dustCount; i++) {
          const dx = ox + nextRand() * TILE_SIZE;
          const dy = nextRand() * TILE_SIZE;
          const sz = 1 + Math.floor(nextRand() * 2);
          ctx.fillStyle =
            nextRand() > 0.42
              ? `rgba(245, 245, 245, ${(0.25 + nextRand() * 0.4).toFixed(2)})`
              : `rgba(18, 18, 18, ${(0.35 + nextRand() * 0.35).toFixed(2)})`;
          ctx.fillRect(dx, dy, sz, sz);
        }
        if (frame % 3 === 0 || nextRand() < 0.45) {
          const sx = ox + Math.round(nextRand() * TILE_SIZE);
          ctx.fillStyle = `rgba(255, 255, 255, ${(0.2 + nextRand() * 0.14).toFixed(2)})`;
          ctx.fillRect(sx, 0, 1, TILE_SIZE);
        }
      }
    }, 'high');
  }

  return new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(
        (blob) => {
          resolve(blob ? URL.createObjectURL(blob) : null);
        },
        'image/png',
      );
    } else {
      resolve(canvas.toDataURL('image/png'));
    }
  });
}

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

function useSkipIntroFlag(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('intro') === '0',
    () => false,
  );
}

export function IntroLeader() {
  const isClient = useIsClient();
  const skipIntroFlag = useSkipIntroFlag();

  const appState = useBookingStore((s) => s.appState);
  const introPhase = useBookingStore((s) => s.introPhase);
  const leaderDismissed = useBookingStore((s) => s.leaderDismissed);
  const sceneReady = useBookingStore((s) => s.sceneReady);
  const webglOk = useBookingStore((s) => s.webglOk);
  const softwareRenderer = useBookingStore((s) => s.softwareRenderer);
  const quality = useBookingStore((s) => s.quality);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const setIntroPhase = useBookingStore((s) => s.setIntroPhase);

  const [currentCount, setCurrentCount] = useState<number>(INTRO.countdownFrom);
  const [readyTimedOut, setReadyTimedOut] = useState<boolean>(false);
  const [buttonPressed, setButtonPressed] = useState<boolean>(false);
  const [grainUrl, setGrainUrl] = useState<string | null>(null);
  const [loadProgress, setLoadProgress] = useState<number>(() =>
    getLoadSnapshot().progress,
  );

  const rootRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const leftSprocketRef = useRef<HTMLDivElement | null>(null);
  const rightSprocketRef = useRef<HTMLDivElement | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);
  const enterButtonRef = useRef<HTMLButtonElement | null>(null);
  const enteringRef = useRef<boolean>(false);
  const transitionAbortRef = useRef<AbortController | null>(null);

  const active =
    isClient && appState === 'LEADER' && !skipIntroFlag && !leaderDismissed;
  const enterEnabled = sceneReady || !webglOk;
  const showGrain = active && !reducedMotion && quality !== 'low';

  // Hide static SSR shell cleanly as soon as client leader mounts or is skipped
  useLayoutEffect(() => {
    const shell = document.getElementById('leader-static-shell');
    if (!shell) return;
    if (active) {
      shell.style.display = 'none';
    } else if (!webglOk || skipIntroFlag || appState !== 'LEADER' || leaderDismissed) {
      shell.style.display = 'none';
    }
  }, [active, appState, leaderDismissed, skipIntroFlag, webglOk]);

  useEffect(() => {
    if (!active) {
      registerLeaderElement(null);
      return;
    }
    registerLeaderElement(rootRef.current);
    return () => {
      registerLeaderElement(null);
    };
  }, [active]);

  useEffect(() => {
    return () => {
      transitionAbortRef.current?.abort();
    };
  }, []);

  // Pre-render the 12-frame grain sprite sheet once on mount (disabled on low tier / reduced motion)
  useEffect(() => {
    if (!showGrain) {
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;

    void buildGrainSpriteSheetUrl().then((url) => {
      if (cancelled) {
        if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
        return;
      }
      objectUrl = url;
      setGrainUrl(url);
    });

    return () => {
      cancelled = true;
      setGrainUrl(null);
      if (objectUrl && objectUrl.startsWith('blob:')) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [showGrain]);

  // Subscribe to <= 10 Hz load orchestrator progress for the 10-block bar
  useEffect(() => {
    if (!active) return;
    return subscribeLoadManager((snap) => {
      setLoadProgress(snap.progress);
    });
  }, [active]);

  const triggerTransition = useCallback(
    (force2D = false) => {
      if (enteringRef.current) return;
      enteringRef.current = true;
      transitionAbortRef.current?.abort();
      const controller = new AbortController();
      transitionAbortRef.current = controller;

      void runEnterTransition({
        leaderEl: rootRef.current,
        reducedMotion,
        force2D,
        onPressed: () => setButtonPressed(true),
        signal: controller.signal,
      });
    },
    [reducedMotion],
  );

  const finishIntroFade = useCallback(() => {
    triggerTransition(false);
  }, [triggerTransition]);

  const triggerPullDown = useCallback(() => {
    if (reducedMotion) return;
    if (stripRef.current && typeof stripRef.current.animate === 'function') {
      stripRef.current.animate(
        [
          { transform: 'translate3d(0, 9px, 0)' },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        { duration: 140, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    }
    for (const col of [leftSprocketRef.current, rightSprocketRef.current]) {
      if (!col || typeof col.animate !== 'function') continue;
      col.animate(
        [
          { transform: 'translate3d(0, -25%, 0)' },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        { duration: 140, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    }
    if (flashRef.current && typeof flashRef.current.animate === 'function') {
      flashRef.current.animate([{ opacity: 0.12 }, { opacity: 0 }], {
        duration: 70,
        easing: 'ease-out',
      });
    }
  }, [reducedMotion]);

  // Unskippable countdown 3 -> 2 -> 1 driven by one performance.now() timer clock (zero per-frame JS work)
  useEffect(() => {
    if (!active) return;

    let cancelled = false;
    let stepTimer = 0;

    // Notify loadManager after leader shell first paint + 2 rAF
    notifyLeaderPainted();

    const perSecMs = INTRO.secondsPerNumber * 1000;
    const totalSteps = INTRO.countdownFrom;

    const startClock = () => {
      if (cancelled) return;
      const t0 = performance.now();
      let stepIndex = 0;
      setCurrentCount(totalSteps);
      triggerPullDown();

      const scheduleNextStep = () => {
        if (cancelled) return;
        stepIndex += 1;
        const targetTime = t0 + stepIndex * perSecMs;
        const delay = Math.max(0, targetTime - performance.now());

        stepTimer = window.setTimeout(() => {
          if (cancelled || useBookingStore.getState().introPhase === 'entering') {
            return;
          }
          if (stepIndex < totalSteps) {
            setCurrentCount(totalSteps - stepIndex);
            triggerPullDown();
            scheduleNextStep();
          } else {
            setIntroPhase('ready');
          }
        }, delay);
      };

      scheduleNextStep();
    };

    const fontReady =
      typeof document !== 'undefined' && document.fonts?.ready
        ? document.fonts.ready
        : Promise.resolve();

    void fontReady.then(() => {
      if (!cancelled) {
        window.requestAnimationFrame(startClock);
      }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(stepTimer);
    };
  }, [active, setIntroPhase, triggerPullDown]);

  // 12 s scene-readiness timeout fallback ("Continue in 2D")
  useEffect(() => {
    if (!active || enterEnabled) return;
    const timer = window.setTimeout(() => {
      setReadyTimedOut(true);
    }, INTRO.readyTimeoutMs);
    return () => window.clearTimeout(timer);
  }, [active, enterEnabled]);

  // Focus Enter button when ready & enabled
  useEffect(() => {
    if (active && introPhase === 'ready' && enterEnabled) {
      enterButtonRef.current?.focus();
    }
  }, [active, enterEnabled, introPhase]);

  // Enter activates Enter Experience ONLY when visible, ready, and enabled
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (
        event.key === 'Enter' &&
        introPhase === 'ready' &&
        enterEnabled &&
        document.activeElement !== enterButtonRef.current
      ) {
        event.preventDefault();
        finishIntroFade();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, enterEnabled, finishIntroFade, introPhase]);

  if (!active) {
    return null;
  }

  const subtitles = getSubtitlesForCount(currentCount);
  const renderLine = (text: string) => {
    const isCue = text.startsWith('[') && text.endsWith(']');
    return <span className={isCue ? 'italic opacity-85' : ''}>{text}</span>;
  };
  const filledBlocks = enterEnabled
    ? 10
    : Math.max(1, Math.min(10, Math.round(loadProgress * 10)));

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label="Film countdown leader"
      data-leader-count={currentCount}
      data-scene-ready={enterEnabled ? 'true' : 'false'}
      className="fixed inset-0 z-[55] flex select-none items-center justify-center overflow-hidden bg-black"
    >
      {/* Pre-rendered 12-frame film grain / dust / scratches sprite sheet (compositor-only steps) */}
      {showGrain && grainUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 overflow-hidden opacity-85 mix-blend-soft-light"
        >
          <div
            className="leader-grain-track"
            style={{
              backgroundImage: `url(${grainUrl})`,
              backgroundRepeat: 'no-repeat',
              backgroundSize: '100% 100%',
            }}
          />
        </div>
      )}

      {/* Persistent 16:9 film frame (remains on "1" when Enter Experience appears) */}
      <div
        ref={stripRef}
        className="relative z-10 flex aspect-video w-[min(94vw,calc(94dvh*16/9))] items-stretch justify-between overflow-hidden"
      >
        {/* Left sprocket column */}
        <div className="relative w-[10.8%] shrink-0 overflow-hidden bg-black px-[1.3%] py-[2%]">
          <div
            ref={leftSprocketRef}
            className="flex h-[150%] flex-col justify-between"
          >
            {Array.from({ length: SPROCKET_HOLE_COUNT }, (_, idx) => (
              <div
                key={`sp-l-${idx}`}
                className="h-[11.2%] w-full rounded-[14%] bg-[#e9e9e9] shadow-[inset_0_2px_4px_rgba(0,0,0,0.45)]"
              />
            ))}
          </div>
        </div>

        {/* Central mid-grey film frame */}
        <div
          className={`relative my-[1.8%] flex-1 overflow-hidden rounded-[3.4%] shadow-[inset_0_0_28px_rgba(0,0,0,0.55)] ${
            reducedMotion ? '' : 'leader-gate-weave'
          }`}
          style={{
            background:
              'radial-gradient(ellipse at center, #747474 0%, #636363 58%, #4d4d4d 100%)',
          }}
        >
          {/* Analog crosshair hairlines */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-[calc(50%-1px)] w-[1.5px] bg-[#222]/70"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-[calc(50%+1px)] h-[1.5px] bg-[#222]/70"
          />

          {/* Two concentric white rings & centered large dark number */}
          <svg
            viewBox="0 0 1200 900"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <g style={{ filter: 'blur(0.3px)' }}>
              <circle
                cx="600"
                cy="450"
                r="369"
                fill="none"
                stroke="#f4f4f4"
                strokeWidth="6.5"
              />
              <circle
                cx="600"
                cy="450"
                r="297"
                fill="none"
                stroke="#f4f4f4"
                strokeWidth="6.5"
              />
              <text
                x="600"
                y="458"
                textAnchor="middle"
                dominantBaseline="central"
                fill="#161616"
                fillOpacity="0.92"
                fontSize="370"
                fontWeight="800"
                style={{ fontFamily: 'var(--font-sans), Inter, sans-serif' }}
              >
                {currentCount}
              </text>
            </g>
          </svg>

          {/* Compositor-only clockwise 1s radar sweep wipe (counting only) */}
          {!reducedMotion && introPhase === 'counting' && (
            <div
              key={`sweep-${currentCount}`}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden"
            >
              {/* Right half reveal (0..180 deg) */}
              <div className="absolute inset-y-0 left-1/2 w-1/2 overflow-hidden">
                <div className="leader-sweep-r h-full w-full bg-black/20" />
              </div>
              {/* Left half reveal (180..360 deg) */}
              <div className="absolute inset-y-0 left-0 w-1/2 overflow-hidden">
                <div className="leader-sweep-l h-full w-full bg-black/20" />
              </div>
              {/* Rotating bright leading sweep arm */}
              <div className="leader-sweep-arm absolute inset-[-35%]">
                <div className="mx-auto h-1/2 w-[2px] bg-gradient-to-t from-white/40 via-white/25 to-transparent" />
              </div>
            </div>
          )}
        </div>

        {/* Right sprocket column */}
        <div className="relative w-[10.8%] shrink-0 overflow-hidden bg-black px-[1.3%] py-[2%]">
          <div
            ref={rightSprocketRef}
            className="flex h-[150%] flex-col justify-between"
          >
            {Array.from({ length: SPROCKET_HOLE_COUNT }, (_, idx) => (
              <div
                key={`sp-r-${idx}`}
                className="h-[11.2%] w-full rounded-[14%] bg-[#e9e9e9] shadow-[inset_0_2px_4px_rgba(0,0,0,0.45)]"
              />
            ))}
          </div>
        </div>
      </div>

      {/* Subtle pull-down flash on count transitions */}
      <div
        ref={flashRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-30 bg-white opacity-0"
      />

      {/* Cinema subtitles at bottom-center during 3 -> 2 -> 1 (CSS opacity keyframes only) */}
      {introPhase === 'counting' && (
        <div
          key={`subs-${currentCount}`}
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 bottom-8 z-30 flex flex-col items-center px-4 text-center"
        >
          <div className="leader-text max-w-[70vw] space-y-1 text-[clamp(1.2rem,2.2vw,1.95rem)] leading-snug font-medium">
            <p className="leader-sub-line1">{renderLine(subtitles[0] ?? '')}</p>
            {subtitles[1] && (
              <p className="leader-sub-line2">{renderLine(subtitles[1])}</p>
            )}
          </div>
        </div>
      )}

      {/* Retro title-card ENTER EXPERIENCE button replacing subtitles at bottom-center on frame "1" */}
      {(introPhase === 'ready' || introPhase === 'entering') && (
        <div className="leader-enter-reveal fixed inset-x-0 bottom-8 z-30 flex flex-col items-center px-4 text-center">
          <button
            ref={enterButtonRef}
            type="button"
            disabled={!enterEnabled || buttonPressed}
            onClick={finishIntroFade}
            className={`leader-text leader-enter-btn ${
              buttonPressed ? 'leader-enter-btn--pressed' : ''
            }`}
          >
            {enterEnabled ? (
              <>
                <svg
                  width="12"
                  height="14"
                  viewBox="0 0 12 14"
                  fill="currentColor"
                  aria-hidden="true"
                  className="shrink-0"
                >
                  <polygon points="0,0 12,7 0,14" />
                </svg>
                <span>{INTRO.buttonLabel}</span>
              </>
            ) : (
              <span>PREPARING…</span>
            )}
          </button>

          {/* Fixed reserved slot below button so readiness transition causes zero layout shift */}
          <div className="mt-3 flex min-h-[44px] flex-col items-center gap-2">
            {!enterEnabled && (
              <>
                <div
                  role="progressbar"
                  aria-label="Preparing auditorium"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(loadProgress * 100)}
                  className="leader-seg-bar"
                >
                  {Array.from({ length: 10 }, (_, idx) => (
                    <span
                      key={`seg-${idx}`}
                      className={`leader-seg-square ${
                        idx < filledBlocks ? 'leader-seg-square--filled' : ''
                      }`}
                    />
                  ))}
                </div>
                <span className="leader-text text-[11px] font-medium tracking-wide opacity-80">
                  Preparing the auditorium…
                </span>
                {(readyTimedOut || softwareRenderer) && (
                  <div className="leader-text flex flex-col items-center gap-1 text-xs font-medium">
                    <span>
                      {softwareRenderer
                        ? 'Software 3D detected'
                        : 'Taking longer than usual…'}
                    </span>
                    <button
                      type="button"
                      onClick={() => triggerTransition(true)}
                      className="leader-text cursor-pointer underline underline-offset-4 hover:text-white"
                    >
                      Continue in 2D
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Screen reader live subtitle announcements */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {introPhase === 'counting'
          ? `${currentCount}. ${subtitles.join(' ')}`
          : introPhase === 'ready'
            ? `${MOVIE.title}. Ready to enter experience.`
            : ''}
      </div>
    </div>
  );
}

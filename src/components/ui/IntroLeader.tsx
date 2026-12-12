'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import gsap from 'gsap';
import { motion } from 'motion/react';
import { INTRO } from '@/config/intro.config';
import { MOVIE } from '@/config/showtimes.config';
import { runEnterTransition } from '@/lib/enterTransition';
import { registerLeaderElement } from '@/lib/reelController';
import { useBookingStore } from '@/store/useBookingStore';

const FILM_W = 640;
const FILM_H = 360;
const SPROCKET_HOLE_COUNT = 6; // 4 visible + 2 extra for seamless pull-down step

type SubtitleTuple = readonly string[];

function getSubtitlesForCount(count: number): SubtitleTuple {
  if (count === 3) return INTRO.subtitles[3];
  if (count === 2) return INTRO.subtitles[2];
  return INTRO.subtitles[1];
}

function drawFilmArtifacts(
  ctx: CanvasRenderingContext2D,
  imgData: ImageData,
  pixels32: Uint32Array,
  seed: number,
  scratches: Array<{ x: number; ttl: number; alpha: number }>,
): number {
  let state = seed >>> 0 || 1;
  const nextRand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };

  // Fill soft mid-grey base + +-6% luminance grain (zero per-frame allocation)
  for (let i = 0; i < pixels32.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const n = (((state >>> 24) & 0xff) / 255 - 0.5) * 22;
    const v = Math.max(0, Math.min(255, (128 + n) | 0));
    pixels32[i] = (255 << 24) | (v << 16) | (v << 8) | v;
  }
  ctx.putImageData(imgData, 0, 0);

  // 12-20 dark & light dust specks (1-3 px)
  const dustCount = 12 + Math.floor(nextRand() * 9);
  for (let i = 0; i < dustCount; i++) {
    const dx = nextRand() * FILM_W;
    const dy = nextRand() * FILM_H;
    const size = 1 + Math.floor(nextRand() * 2.4);
    const bright = nextRand() > 0.42;
    ctx.fillStyle = bright
      ? `rgba(245, 245, 245, ${(0.25 + nextRand() * 0.45).toFixed(2)})`
      : `rgba(18, 18, 18, ${(0.35 + nextRand() * 0.4).toFixed(2)})`;
    ctx.fillRect(dx, dy, size, size);
  }

  // Persistent vertical scratch hairlines (1-2 lines, 3-6 frames each, 20-35% opacity)
  for (let i = scratches.length - 1; i >= 0; i--) {
    scratches[i].ttl -= 1;
    if (scratches[i].ttl <= 0) {
      scratches.splice(i, 1);
    }
  }
  while (scratches.length < 1 || (scratches.length < 2 && nextRand() < 0.35)) {
    scratches.push({
      x: Math.round(nextRand() * FILM_W),
      ttl: 3 + Math.floor(nextRand() * 4),
      alpha: 0.2 + nextRand() * 0.15,
    });
  }
  for (const s of scratches) {
    ctx.fillStyle = `rgba(255, 255, 255, ${s.alpha.toFixed(2)})`;
    ctx.fillRect(s.x + (nextRand() - 0.5) * 1.2, 0, 1, FILM_H);
  }

  // Occasional small organic hair / fiber curve near frame border
  if (nextRand() < 0.22) {
    const hx = nextRand() < 0.5 ? nextRand() * 70 : FILM_W - nextRand() * 70;
    const hy = nextRand() * FILM_H;
    ctx.strokeStyle = 'rgba(22, 22, 22, 0.38)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo(
      hx + (nextRand() - 0.5) * 26,
      hy + (nextRand() - 0.5) * 22,
      hx + (nextRand() - 0.5) * 32,
      hy + (nextRand() - 0.5) * 28,
    );
    ctx.stroke();
  }

  // Subtle corner vignette
  const vig = ctx.createRadialGradient(
    FILM_W / 2,
    FILM_H / 2,
    FILM_W * 0.25,
    FILM_W / 2,
    FILM_H / 2,
    FILM_W * 0.65,
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, FILM_W, FILM_H);

  return state;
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
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const setIntroPhase = useBookingStore((s) => s.setIntroPhase);

  const [currentCount, setCurrentCount] = useState<number>(INTRO.countdownFrom);
  const [filmVisible, setFilmVisible] = useState<boolean>(false);
  const [readyTimedOut, setReadyTimedOut] = useState<boolean>(false);
  const [buttonPressed, setButtonPressed] = useState<boolean>(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const leftSprocketRef = useRef<HTMLDivElement | null>(null);
  const rightSprocketRef = useRef<HTMLDivElement | null>(null);
  const sweepRef = useRef<HTMLDivElement | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);
  const subLine1Ref = useRef<HTMLParagraphElement | null>(null);
  const subLine2Ref = useRef<HTMLParagraphElement | null>(null);
  const grainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const enterButtonRef = useRef<HTMLButtonElement | null>(null);
  const enteringRef = useRef<boolean>(false);
  const transitionAbortRef = useRef<AbortController | null>(null);

  const active =
    isClient && appState === 'LEADER' && !skipIntroFlag && !leaderDismissed;
  const enterEnabled = sceneReady || !webglOk;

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

  // Unskippable countdown 3 -> 2 -> 1; frame stays on "1" when Enter Experience fades in
  useEffect(() => {
    if (!active) return;

    let cancelled = false;
    let rafId = 0;
    let blackTimer = 0;
    let joltTween: gsap.core.Tween | null = null;
    let sprocketTweenL: gsap.core.Tween | null = null;
    let sprocketTweenR: gsap.core.Tween | null = null;

    const canvas = grainCanvasRef.current;
    const ctx = canvas?.getContext('2d', { willReadFrequently: false }) ?? null;
    const imgData = ctx ? ctx.createImageData(FILM_W, FILM_H) : null;
    const pixels32 = imgData ? new Uint32Array(imgData.data.buffer) : null;
    const scratches: Array<{ x: number; ttl: number; alpha: number }> = [];

    const drawStaticGrain = () => {
      if (ctx && imgData && pixels32) {
        drawFilmArtifacts(ctx, imgData, pixels32, 9137, scratches);
      }
    };

    const triggerPullDown = () => {
      if (reducedMotion) return;
      if (stripRef.current) {
        joltTween?.kill();
        gsap.set(stripRef.current, { y: 9 });
        joltTween = gsap.to(stripRef.current, {
          y: 0,
          duration: 0.14,
          ease: 'power2.out',
        });
      }
      for (const col of [leftSprocketRef.current, rightSprocketRef.current]) {
        if (!col) continue;
        gsap.set(col, { yPercent: -25 });
      }
      if (leftSprocketRef.current) {
        sprocketTweenL?.kill();
        sprocketTweenL = gsap.to(leftSprocketRef.current, {
          yPercent: 0,
          duration: 0.14,
          ease: 'power2.out',
        });
      }
      if (rightSprocketRef.current) {
        sprocketTweenR?.kill();
        sprocketTweenR = gsap.to(rightSprocketRef.current, {
          yPercent: 0,
          duration: 0.14,
          ease: 'power2.out',
        });
      }
      if (flashRef.current) {
        flashRef.current.style.opacity = '0.12';
        window.setTimeout(() => {
          if (flashRef.current && !cancelled) {
            flashRef.current.style.opacity = '0';
          }
        }, 34);
      }
    };

    const startCountdown = () => {
      if (cancelled) return;

      blackTimer = window.setTimeout(() => {
        if (cancelled) return;
        setFilmVisible(true);
        setCurrentCount(INTRO.countdownFrom);
        triggerPullDown();
        if (reducedMotion) {
          drawStaticGrain();
        }

        const totalNumbers = INTRO.countdownFrom;
        const perSecMs = INTRO.secondsPerNumber * 1000;
        const totalDurationMs = totalNumbers * perSecMs;
        const t0 = performance.now();
        let lastSecondIndex = 0;
        let lastGrainMs = 0;
        let seed = 48271;
        let weaveX = 0;
        let weaveY = 0;
        let weaveRot = 0;
        let completedCountdown = false;

        const frameLoop = (now: number) => {
          if (cancelled || useBookingStore.getState().introPhase === 'entering') {
            return;
          }

          // Keep 24 fps film grain / dust / scratches active on frame "1"
          if (!reducedMotion && now - lastGrainMs >= 41.67) {
            lastGrainMs = now;
            if (ctx && imgData && pixels32) {
              seed = drawFilmArtifacts(ctx, imgData, pixels32, seed, scratches);
            }
          }

          if (!completedCountdown) {
            const elapsedMs = now - t0;
            if (elapsedMs >= totalDurationMs) {
              completedCountdown = true;
              if (subLine1Ref.current) subLine1Ref.current.style.opacity = '0';
              if (subLine2Ref.current) subLine2Ref.current.style.opacity = '0';
              if (sweepRef.current) sweepRef.current.style.background = 'none';
              if (frameRef.current) frameRef.current.style.opacity = '1';
              setIntroPhase('ready');
            } else {
              const stepIdx = Math.min(
                totalNumbers - 1,
                Math.floor(elapsedMs / perSecMs),
              );
              const countVal = totalNumbers - stepIdx;
              if (stepIdx !== lastSecondIndex) {
                lastSecondIndex = stepIdx;
                setCurrentCount(countVal);
                triggerPullDown();
              }

              const inStepSec = (elapsedMs - stepIdx * perSecMs) / 1000;
              const frac = Math.min(1, inStepSec / INTRO.secondsPerNumber);
              const subLines = getSubtitlesForCount(countVal);

              // Subtitles envelope: line 1 @ 0.05s, line 2 @ 0.45s, fade out last 0.15s
              if (subLine1Ref.current) {
                if (reducedMotion) {
                  subLine1Ref.current.style.opacity = '1';
                } else {
                  const fadeIn = Math.min(1, Math.max(0, (inStepSec - 0.05) / 0.12));
                  const fadeOut = Math.min(
                    1,
                    Math.max(0, (INTRO.secondsPerNumber - inStepSec) / 0.15),
                  );
                  subLine1Ref.current.style.opacity = String(Math.min(fadeIn, fadeOut));
                }
              }
              if (subLine2Ref.current) {
                if (subLines.length < 2) {
                  subLine2Ref.current.style.opacity = '0';
                } else if (reducedMotion) {
                  subLine2Ref.current.style.opacity = '1';
                } else {
                  const fadeIn2 = Math.min(1, Math.max(0, (inStepSec - 0.45) / 0.12));
                  const fadeOut2 = Math.min(
                    1,
                    Math.max(0, (INTRO.secondsPerNumber - inStepSec) / 0.15),
                  );
                  subLine2Ref.current.style.opacity = String(Math.min(fadeIn2, fadeOut2));
                }
              }

              // Clockwise 1s radar sweep during countdown only
              if (!reducedMotion && sweepRef.current) {
                const deg = (frac * 360).toFixed(2);
                const degLead = (frac * 360 + 0.9).toFixed(2);
                const degTrail = (frac * 360 + 2.4).toFixed(2);
                sweepRef.current.style.background = `conic-gradient(from 0deg, rgba(0,0,0,0.20) 0deg, rgba(0,0,0,0.16) ${deg}deg, rgba(255,255,255,0.12) ${degLead}deg, transparent ${degTrail}deg)`;
              }
            }
          }

          // Continuous subtle gate weave continues on "1" (steady brightness, zero flicker)
          if (!reducedMotion && frameRef.current) {
            const targetX = Math.sin(now * 0.017) * 0.9 + Math.cos(now * 0.043) * 0.6;
            const targetY = Math.cos(now * 0.021) * 0.9 + Math.sin(now * 0.037) * 0.6;
            const targetR = Math.sin(now * 0.013) * 0.14;
            weaveX += (targetX - weaveX) * 0.35;
            weaveY += (targetY - weaveY) * 0.35;
            weaveRot += (targetR - weaveRot) * 0.35;
            frameRef.current.style.transform = `translate3d(${weaveX.toFixed(2)}px, ${weaveY.toFixed(2)}px, 0) rotate(${weaveRot.toFixed(3)}deg)`;
          }

          if (!reducedMotion || !completedCountdown) {
            rafId = window.requestAnimationFrame(frameLoop);
          }
        };

        rafId = window.requestAnimationFrame(frameLoop);
      }, 250);
    };

    const fontReady =
      typeof document !== 'undefined' && document.fonts?.ready
        ? document.fonts.ready
        : Promise.resolve();

    void fontReady.then(() => {
      if (!cancelled) {
        window.requestAnimationFrame(startCountdown);
      }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(blackTimer);
      window.cancelAnimationFrame(rafId);
      joltTween?.kill();
      sprocketTweenL?.kill();
      sprocketTweenR?.kill();
    };
  }, [active, reducedMotion, setIntroPhase]);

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

  // Enter activates Enter Experience ONLY when visible, ready, and enabled (never skips countdown)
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

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label="Film countdown leader"
      className="fixed inset-0 z-[55] flex select-none items-center justify-center overflow-hidden bg-black"
    >
      {/* 24fps generated film grain / dust / scratches overlay (fades with whole leader during dissolve) */}
      <canvas
        ref={grainCanvasRef}
        width={FILM_W}
        height={FILM_H}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-20 h-full w-full object-cover mix-blend-soft-light transition-opacity duration-150 ${
          filmVisible ? 'opacity-85' : 'opacity-0'
        }`}
      />

      {/* Persistent 16:9 film frame (remains on "1" when Enter Experience appears) */}
      {filmVisible && (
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
            ref={frameRef}
            className="relative my-[1.8%] flex-1 overflow-hidden rounded-[3.4%] shadow-[inset_0_0_28px_rgba(0,0,0,0.55)]"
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

            {/* Clockwise 1s radar sweep wipe (counting only) */}
            {!reducedMotion && introPhase === 'counting' && (
              <div
                ref={sweepRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
              />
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
      )}

      {/* Subtle 2-frame pull-down flash on count transitions */}
      <div
        ref={flashRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-30 bg-white opacity-0 transition-opacity duration-75"
      />

      {/* Cinema subtitles at bottom-center during 3 -> 2 -> 1 (shared .leader-text style) */}
      {introPhase === 'counting' && filmVisible && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 bottom-8 z-30 flex flex-col items-center px-4 text-center"
        >
          <div className="leader-text max-w-[70vw] space-y-1 text-[clamp(1.2rem,2.2vw,1.95rem)] leading-snug font-medium">
            <p ref={subLine1Ref} style={{ opacity: reducedMotion ? 1 : 0 }}>
              {renderLine(subtitles[0] ?? '')}
            </p>
            {subtitles[1] && (
              <p ref={subLine2Ref} style={{ opacity: reducedMotion ? 1 : 0 }}>
                {renderLine(subtitles[1])}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Retro title-card ENTER EXPERIENCE button replacing subtitles at bottom-center on frame "1" */}
      {(introPhase === 'ready' || introPhase === 'entering') && (
        <motion.div
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: reducedMotion ? 0 : 0.25,
            ease: [0.2, 0.8, 0.2, 1],
          }}
          className="fixed inset-x-0 bottom-8 z-30 flex flex-col items-center px-4 text-center"
        >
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
                  className="leader-seg-bar"
                >
                  {Array.from({ length: 10 }, (_, idx) => (
                    <span
                      key={`seg-${idx}`}
                      className="leader-seg-square"
                      style={{
                        animationDelay: reducedMotion
                          ? undefined
                          : `${idx * 0.1}s`,
                      }}
                    />
                  ))}
                </div>
                {readyTimedOut && (
                  <div className="leader-text flex flex-col items-center gap-1 text-xs font-medium">
                    <span>Taking longer than usual…</span>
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
        </motion.div>
      )}

      {/* Screen reader live subtitle announcements */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {introPhase === 'counting' && filmVisible
          ? `${currentCount}. ${subtitles.join(' ')}`
          : introPhase === 'ready'
            ? `${MOVIE.title}. Ready to enter experience.`
            : ''}
      </div>
    </div>
  );
}

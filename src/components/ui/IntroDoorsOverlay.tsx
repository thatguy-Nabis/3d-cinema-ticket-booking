'use client';

import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { INTRO } from '@/config/intro.config';
import { useIntroScroll } from '@/hooks/useIntroScroll';
import {
  getIntroProgress,
  setIntroTarget,
  subscribeIntroProgress,
} from '@/lib/introProgress';
import { useBookingStore } from '@/store/useBookingStore';

export function IntroDoorsOverlay() {
  const appState = useBookingStore((s) => s.appState);
  const doorsInputEnabled = useBookingStore((s) => s.doorsInputEnabled);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const active = appState === 'DOORS';

  const hintRef = useRef<HTMLDivElement | null>(null);
  const barFillRef = useRef<HTMLDivElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const skipTweenRef = useRef<gsap.core.Tween | null>(null);

  // Only enable virtual scroll after ScreenCurtain reveal + 400 ms settle (Step 6)
  useIntroScroll(active && doorsInputEnabled);

  useEffect(() => {
    return () => {
      skipTweenRef.current?.kill();
    };
  }, []);

  // DOM-ref-only updates during scroll (zero React state updates)
  useEffect(() => {
    if (!active) return;

    const clearIdleTimer = () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };

    const syncUi = (p: number) => {
      if (barFillRef.current) {
        barFillRef.current.style.transform = `scaleY(${p.toFixed(4)})`;
      }
      if (hintRef.current) {
        if (!doorsInputEnabled) {
          hintRef.current.style.opacity = '0';
          clearIdleTimer();
          return;
        }
        if (p > 0.04) {
          hintRef.current.style.opacity = '0';
          clearIdleTimer();
          if (p < 0.1) {
            idleTimerRef.current = window.setTimeout(() => {
              if (hintRef.current && getIntroProgress() < 0.1) {
                hintRef.current.style.opacity = '1';
              }
            }, 4000);
          }
        } else {
          hintRef.current.style.opacity = '1';
          clearIdleTimer();
        }
      }
    };

    syncUi(getIntroProgress());
    const unsub = subscribeIntroProgress(syncUi);
    return () => {
      clearIdleTimer();
      unsub();
    };
  }, [active, doorsInputEnabled]);

  if (!active) {
    return null;
  }

  const handleSkipDoors = () => {
    if (!doorsInputEnabled) return;
    skipTweenRef.current?.kill();
    if (reducedMotion) {
      setIntroTarget(1);
      return;
    }
    const proxy = { t: getIntroProgress() };
    skipTweenRef.current = gsap.to(proxy, {
      t: 1,
      duration: 0.9,
      ease: 'power2.inOut',
      onUpdate: () => {
        setIntroTarget(proxy.t);
      },
      onComplete: () => {
        setIntroTarget(1);
      },
    });
  };

  return (
    <div
      role="region"
      aria-label="Auditorium entrance doors"
      className="pointer-events-none fixed inset-0 z-30"
    >
      {/* Bottom-center scroll hint (fades in over 300 ms once Step 6 enables scroll) */}
      <div
        ref={hintRef}
        className="fixed inset-x-0 bottom-8 flex flex-col items-center gap-2 transition-opacity duration-300"
        style={{ opacity: 0 }}
      >
        <span className="leader-text text-xs font-medium tracking-[0.2em] uppercase">
          {INTRO.doorsHint}
        </span>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#f4f4f4"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={reducedMotion ? 'opacity-85' : 'animate-bounce opacity-85'}
          style={{ filter: 'drop-shadow(0 1px 4px rgba(0,0,0,0.9))' }}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </div>

      {/* Minimal right-edge vertical progress line */}
      <div
        aria-hidden="true"
        className="fixed top-1/2 right-5 h-32 w-[2px] -translate-y-1/2 overflow-hidden rounded-full bg-white/15"
      >
        <div
          ref={barFillRef}
          className="h-full w-full origin-top bg-[#f4f4f4]"
          style={{ transform: 'scaleY(0)' }}
        />
      </div>

      {/* Unobtrusive DOORS-only Skip button */}
      <button
        type="button"
        onClick={handleSkipDoors}
        disabled={!doorsInputEnabled}
        aria-label="Skip door intro"
        className={`pointer-events-auto fixed right-5 bottom-6 cursor-pointer rounded border border-white/25 bg-black/55 px-3 py-1.5 text-[11px] font-medium tracking-[0.14em] text-white/85 uppercase transition-opacity duration-300 hover:border-white/60 hover:text-white disabled:pointer-events-none ${
          doorsInputEnabled ? 'opacity-100' : 'opacity-0'
        }`}
      >
        Skip
      </button>
    </div>
  );
}

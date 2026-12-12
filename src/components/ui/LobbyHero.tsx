'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { INTRO } from '@/config/intro.config';
import { MOVIE, SHOWTIMES } from '@/config/showtimes.config';
import {
  getIntroProgress,
  subscribeIntroProgress,
} from '@/lib/introProgress';
import { useBookingStore } from '@/store/useBookingStore';

export function LobbyHero() {
  const appState = useBookingStore((s) => s.appState);
  const viewMode = useBookingStore((s) => s.viewMode);
  const webglOk = useBookingStore((s) => s.webglOk);
  const showtimeId = useBookingStore((s) => s.showtimeId);
  const heroRevealState = useBookingStore((s) => s.heroRevealState);
  const introComplete = useBookingStore((s) => s.introComplete);
  const vestibuleMounted = useBookingStore((s) => s.vestibuleMounted);
  const isTransitioning = useBookingStore((s) => s.isTransitioning);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const setShowtime = useBookingStore((s) => s.setShowtime);
  const setHeroRevealState = useBookingStore((s) => s.setHeroRevealState);
  const setVestibuleMounted = useBookingStore((s) => s.setVestibuleMounted);
  const completeIntro = useBookingStore((s) => s.completeIntro);
  const goToMap = useBookingStore((s) => s.goToMap);
  const setViewMode = useBookingStore((s) => s.setViewMode);

  const plateRef = useRef<HTMLElement | null>(null);
  const badgeRowRef = useRef<HTMLDivElement | null>(null);
  const titleBlockRef = useRef<HTMLDivElement | null>(null);
  const showtimeLabelRef = useRef<HTMLDivElement | null>(null);
  const pillRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const chooseBtnRef = useRef<HTMLButtonElement | null>(null);
  const chartBtnRef = useRef<HTMLButtonElement | null>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const hideTweenRef = useRef<gsap.core.Timeline | null>(null);
  const prevStateRef = useRef<string>(heroRevealState);
  const focusedOnRevealRef = useRef<boolean>(false);
  const [doorsReadyForHero, setDoorsReadyForHero] = useState<boolean>(
    () => getIntroProgress() >= 0.5,
  );

  // Mount early at DOORS progress >= 0.5 (never during Enter->DOORS curtain reveal),
  // staying mounted monotonically until leaving LOBBY so 0.90 reveal has zero mount hitch.
  useEffect(() => {
    if (appState !== 'DOORS') {
      return;
    }
    if (getIntroProgress() >= 0.5) {
      return;
    }
    return subscribeIntroProgress((p) => {
      if (p >= 0.5) {
        setDoorsReadyForHero(true);
      }
    });
  }, [appState]);

  const shouldMount =
    webglOk &&
    viewMode === '3d' &&
    (appState === 'LOBBY' || (appState === 'DOORS' && doorsReadyForHero));

  // Threshold trigger with hysteresis while scrolling DOORS (zero React renders per scroll tick)
  useEffect(() => {
    if (appState !== 'DOORS') return;

    const evaluate = (p: number) => {
      const state = useBookingStore.getState();
      if (state.appState !== 'DOORS') return;
      if (p >= INTRO.heroRevealAt && state.heroRevealState === 'hidden') {
        setHeroRevealState('revealing');
      } else if (
        p < INTRO.heroHideBelow &&
        state.heroRevealState !== 'hidden'
      ) {
        setHeroRevealState('hidden');
      }
    };

    evaluate(getIntroProgress());
    return subscribeIntroProgress(evaluate);
  }, [appState, setHeroRevealState]);

  // Deferred disposal of Vestibule/OuterDoubleDoors only AFTER hero reveal completes
  // and introComplete is true (prevents frame spike during the reveal animation).
  useEffect(() => {
    if (!introComplete || !vestibuleMounted || heroRevealState !== 'shown') {
      return;
    }

    const win = window as Window & {
      requestIdleCallback?: (
        cb: () => void,
        opts?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(
        () => {
          setVestibuleMounted(false);
        },
        { timeout: 1500 },
      );
      return () => {
        win.cancelIdleCallback?.(idleId);
      };
    }

    const timerId = window.setTimeout(() => {
      setVestibuleMounted(false);
    }, 120);
    return () => window.clearTimeout(timerId);
  }, [heroRevealState, introComplete, setVestibuleMounted, vestibuleMounted]);

  const interactive =
    heroRevealState === 'shown' &&
    (appState === 'LOBBY' || appState === 'DOORS');

  // Move focus to Choose Seats AFTER React removes `disabled` when interactive becomes true
  useEffect(() => {
    if (interactive) {
      if (!focusedOnRevealRef.current) {
        focusedOnRevealRef.current = true;
        chooseBtnRef.current?.focus({ preventScroll: true });
      }
    } else if (heroRevealState === 'hidden') {
      focusedOnRevealRef.current = false;
    }
  }, [heroRevealState, interactive]);

  // Helper to gather animated non-glass elements cleanly
  const applyInitialPose = (shown: boolean) => {
    const plate = plateRef.current;
    if (!plate) return;

    const items = [
      badgeRowRef.current,
      titleBlockRef.current,
      showtimeLabelRef.current,
      ...pillRefs.current,
      chartBtnRef.current,
      chooseBtnRef.current,
    ].filter((el): el is HTMLDivElement | HTMLButtonElement => el !== null);

    if (shown) {
      gsap.set(plate, {
        xPercent: 0,
        x: 0,
        y: 0,
        scale: 1,
        force3D: true,
        clearProps: 'willChange,clipPath',
      });
      gsap.set(items, {
        opacity: 1,
        x: 0,
        y: 0,
        clearProps: 'willChange',
      });
      if (chooseBtnRef.current) {
        chooseBtnRef.current.style.setProperty('--cta-glow', '1');
      }
    } else {
      gsap.set(plate, {
        xPercent: -125,
        x: 0,
        y: 0,
        scale: 1,
        force3D: true,
        clearProps: 'willChange,clipPath',
      });
      gsap.set(items, {
        opacity: 0,
        x: -20,
        y: 0,
        clearProps: 'willChange',
      });
      if (chooseBtnRef.current) {
        chooseBtnRef.current.style.setProperty('--cta-glow', '0');
      }
    }
  };

  // Initialize pose once when mounted (never restarts across DOORS -> LOBBY)
  useLayoutEffect(() => {
    if (!shouldMount) {
      timelineRef.current?.kill();
      hideTweenRef.current?.kill();
      prevStateRef.current = heroRevealState;
      return;
    }
    applyInitialPose(heroRevealState === 'shown');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldMount]);

  // Run one-shot ~1.8s GSAP timeline on 'revealing', or 0.5s reverse on 'hidden'
  useEffect(() => {
    if (!shouldMount) return;
    const prev = prevStateRef.current;
    prevStateRef.current = heroRevealState;

    const plate = plateRef.current;
    if (!plate) return;

    const badgeRow = badgeRowRef.current;
    const titleBlock = titleBlockRef.current;
    const showtimeLabel = showtimeLabelRef.current;
    const pills = pillRefs.current.filter(
      (el): el is HTMLButtonElement => el !== null,
    );
    const chartBtn = chartBtnRef.current;
    const chooseBtn = chooseBtnRef.current;
    const contentGroups = [badgeRow, titleBlock, showtimeLabel].filter(
      (el): el is HTMLDivElement => el !== null,
    );
    const allItems: Array<HTMLDivElement | HTMLButtonElement> = [
      ...contentGroups,
      ...pills,
      ...(chartBtn ? [chartBtn] : []),
      ...(chooseBtn ? [chooseBtn] : []),
    ];

    if (heroRevealState === 'revealing' && prev !== 'revealing') {
      hideTweenRef.current?.kill();
      timelineRef.current?.kill();
      gsap.ticker.tick();

      if (reducedMotion) {
        gsap.set(allItems, { opacity: 1, x: 0, y: 0 });
        if (chooseBtn) chooseBtn.style.setProperty('--cta-glow', '1');
        timelineRef.current = gsap.timeline({
          onComplete: () => {
            setHeroRevealState('shown');
          },
        });
        timelineRef.current.fromTo(
          plate,
          { xPercent: -125, x: 0, y: 0, scale: 1, force3D: true },
          {
            xPercent: 0,
            x: 0,
            y: 0,
            scale: 1,
            force3D: true,
            duration: 0.2,
            ease: 'power2.out',
          },
        );
        return;
      }

      plate.style.willChange = 'transform';
      for (const el of allItems) {
        el.style.willChange = 'transform, opacity';
      }

      gsap.set(plate, {
        xPercent: -125,
        x: 0,
        y: 0,
        scale: 1,
        force3D: true,
        clearProps: 'clipPath',
      });
      if (contentGroups.length > 0) {
        gsap.set(contentGroups, { opacity: 0, x: -20, y: 0 });
      }
      if (pills.length > 0) {
        gsap.set(pills, { opacity: 0, x: -14, y: 0 });
      }
      if (chartBtn) {
        gsap.set(chartBtn, { opacity: 0, x: -14, y: 0 });
      }
      if (chooseBtn) {
        gsap.set(chooseBtn, { opacity: 0, x: -14, y: 0 });
        chooseBtn.style.setProperty('--cta-glow', '0');
      }

      const tl = gsap.timeline({
        onComplete: () => {
          plate.style.willChange = 'auto';
          for (const el of allItems) {
            el.style.willChange = 'auto';
          }
          setHeroRevealState('shown');
        },
      });

      // Glass plate: pure GPU-composited slide from left edge (zero clip-path/opacity on .glass)
      tl.to(
        plate,
        {
          xPercent: 0,
          duration: 1.15,
          ease: 'power3.out',
          force3D: true,
        },
        0,
      );

      // Content groups: badge+duration, title+desc, showtime label
      if (contentGroups.length > 0) {
        tl.to(
          contentGroups,
          {
            opacity: 1,
            x: 0,
            duration: 0.7,
            ease: 'power3.out',
            stagger: 0.06,
          },
          0.12,
        );
      }

      // Showtime pills: 40 ms stagger each
      if (pills.length > 0) {
        tl.to(
          pills,
          {
            opacity: 1,
            x: 0,
            duration: 0.65,
            ease: 'power3.out',
            stagger: 0.04,
          },
          0.3,
        );
      }

      // Secondary 2D Chart button
      if (chartBtn) {
        tl.to(
          chartBtn,
          {
            opacity: 1,
            x: 0,
            duration: 0.7,
            ease: 'power3.out',
          },
          0.42,
        );
      }

      // Become clickable as soon as plate + button finish sliding in (~0.85s); glow finishes cleanly at ~1.25s
      tl.call(
        () => {
          if (useBookingStore.getState().heroRevealState === 'revealing') {
            setHeroRevealState('shown');
          }
        },
        undefined,
        0.85,
      );

      // Primary Choose Seats button + soft glow-in
      if (chooseBtn) {
        tl.to(
          chooseBtn,
          {
            opacity: 1,
            x: 0,
            duration: 0.7,
            ease: 'power3.out',
          },
          0.5,
        );
        const glowProxy = { v: 0 };
        tl.to(
          glowProxy,
          {
            v: 1,
            duration: 0.5,
            ease: 'power2.out',
            onUpdate: () => {
              chooseBtn.style.setProperty('--cta-glow', glowProxy.v.toFixed(3));
            },
          },
          0.75,
        );
      }

      timelineRef.current = tl;
    } else if (
      heroRevealState === 'hidden' &&
      (prev === 'revealing' || prev === 'shown')
    ) {
      timelineRef.current?.kill();
      hideTweenRef.current?.kill();
      gsap.ticker.tick();

      if (reducedMotion) {
        applyInitialPose(false);
        return;
      }

      plate.style.willChange = 'transform';
      for (const el of allItems) {
        el.style.willChange = 'transform, opacity';
      }

      const hideTl = gsap.timeline({
        onComplete: () => {
          plate.style.willChange = 'auto';
          for (const el of allItems) {
            el.style.willChange = 'auto';
          }
        },
      });

      if (chooseBtn) {
        chooseBtn.style.setProperty('--cta-glow', '0');
      }
      hideTl
        .to(
          allItems,
          {
            opacity: 0,
            x: -12,
            duration: 0.22,
            ease: 'power2.in',
          },
          0,
        )
        .to(
          plate,
          {
            xPercent: -125,
            duration: 0.45,
            ease: 'power2.in',
            force3D: true,
          },
          0,
        );

      hideTweenRef.current = hideTl;
    } else if (heroRevealState === 'shown' && prev !== 'revealing') {
      timelineRef.current?.kill();
      hideTweenRef.current?.kill();
      applyInitialPose(true);
    }
  }, [heroRevealState, reducedMotion, setHeroRevealState, shouldMount]);

  useEffect(() => {
    return () => {
      timelineRef.current?.kill();
      hideTweenRef.current?.kill();
    };
  }, []);

  if (!shouldMount) {
    return null;
  }

  const ensureIntroCompleted = () => {
    if (useBookingStore.getState().appState === 'DOORS') {
      completeIntro();
    }
  };

  return (
    <div
      aria-hidden={!interactive}
      className="pointer-events-none fixed inset-y-0 left-0 z-20 flex items-center px-6 sm:px-10"
    >
      <section
        ref={plateRef}
        aria-label="Movie showcase"
        className={`glass glass-noise w-full max-w-sm p-6 [--r:20px] ${
          interactive ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        <div ref={badgeRowRef} className="mb-3 flex items-center gap-2.5">
          <span className="rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-[var(--accent)]">
            {MOVIE.format}
          </span>
          <span className="text-xs text-[var(--text-dim)]">
            {MOVIE.duration}
          </span>
        </div>

        <div ref={titleBlockRef}>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text)]">
            {MOVIE.title}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-dim)]">
            Explore the 150-seat laser auditorium and preview the exact view
            from any seat before booking.
          </p>
        </div>

        <div className="mt-5">
          <div
            ref={showtimeLabelRef}
            className="mb-2 text-[11px] font-medium tracking-wider text-[var(--text-dim)] uppercase"
          >
            Showtime
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SHOWTIMES.map((st, idx) => {
              const active = st.id === showtimeId;
              return (
                <button
                  key={st.id}
                  ref={(el) => {
                    pillRefs.current[idx] = el;
                  }}
                  type="button"
                  aria-pressed={active}
                  disabled={!interactive || isTransitioning}
                  onClick={() => {
                    ensureIntroCompleted();
                    setShowtime(st.id);
                  }}
                  className={`glass-interactive cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium disabled:cursor-default ${
                    active
                      ? 'border border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--accent)]'
                      : 'glass-inset text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-6 flex items-center gap-2.5">
          <button
            ref={chooseBtnRef}
            type="button"
            disabled={!interactive || isTransitioning}
            onClick={() => {
              ensureIntroCompleted();
              goToMap();
            }}
            className="hero-cta-glow flex-1 cursor-pointer rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--bg-deep)] shadow-lg transition-all duration-150 hover:opacity-92 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Choose Seats
          </button>
          <button
            ref={chartBtnRef}
            type="button"
            disabled={!interactive || isTransitioning}
            onClick={() => {
              ensureIntroCompleted();
              setViewMode('2d');
            }}
            className="glass-inset glass-interactive cursor-pointer rounded-xl px-3.5 py-2.5 text-xs font-medium text-[var(--text)]"
          >
            2D Chart
          </button>
        </div>
      </section>
    </div>
  );
}

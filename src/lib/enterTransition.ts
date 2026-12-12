import gsap from 'gsap';
import { INTRO } from '@/config/intro.config';
import { useBookingStore } from '@/store/useBookingStore';
import {
  animateCurtainOpacity,
  closeCurtainImmediate,
  waitForPaintedFrame,
} from './curtainController';
import { logDebugEvent } from './debugInstrumentation';
import { startReelTransition } from './reelController';

export type EnterTransitionOptions = {
  leaderEl: HTMLElement | null;
  reducedMotion: boolean;
  force2D?: boolean;
  onPressed?: () => void;
  signal: AbortSignal;
};

function waitMs(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const id = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(id);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function tweenAsync(
  target: gsap.TweenTarget,
  vars: gsap.TweenVars,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    let settled = false;
    let tween: gsap.core.Tween | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      resolve();
    };
    const onAbort = () => {
      tween?.kill();
      finish();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    gsap.ticker.tick();
    tween = gsap.to(target, {
      ...vars,
      onComplete: finish,
    });
  });
}

/**
 * Explicit sequencer for Enter Experience -> DOORS (or reduced motion / 2D fallback).
 * Standard WebGL uses the procedural Canvas 2D film-reel match-cut transition (`ReelTransition`).
 * Reduced motion & 2D fallback use the fast `ScreenCurtain` fade path.
 */
export async function runEnterTransition({
  leaderEl,
  reducedMotion,
  force2D = false,
  onPressed,
  signal,
}: EnterTransitionOptions): Promise<void> {
  gsap.ticker.lagSmoothing(0);
  const store = useBookingStore.getState();
  const is2D = force2D || !store.webglOk;

  store.setIntroPhase('entering');
  onPressed?.();
  logDebugEvent('enter-step', '1-press');

  if (reducedMotion || is2D) {
    closeCurtainImmediate();
    await waitMs(reducedMotion ? 60 : 120, signal);
    if (signal.aborted) return;

    logDebugEvent('enter-step', '2-curtain-fade');
    if (leaderEl) {
      await tweenAsync(
        leaderEl,
        { opacity: 0, duration: 0.2, ease: 'power2.inOut' },
        signal,
      );
    }
    if (signal.aborted) return;

    logDebugEvent('enter-step', '3-unmount-leader');
    if (force2D) {
      useBookingStore.getState().setWebglOk(false);
      useBookingStore.getState().completeIntro();
    } else {
      useBookingStore.getState().beginDoors();
    }

    if (is2D) {
      await waitMs(150, signal);
    } else {
      await Promise.all([
        waitMs(150, signal),
        waitForPaintedFrame(1, signal),
      ]);
    }
    if (signal.aborted) return;
    logDebugEvent('enter-step', '4-painted');

    const revealDuration = is2D ? 0.4 : 0.3;
    await animateCurtainOpacity(0, revealDuration, 'power2.out', signal);
    if (signal.aborted) return;
    logDebugEvent('enter-step', '5-revealed');
    return;
  }

  // Standard WebGL path: run time-based Film Reel Transition -> 3D door match-cut
  await startReelTransition(signal);
  if (signal.aborted) return;

  if (useBookingStore.getState().appState === 'DOORS') {
    await waitMs(INTRO.reel.scrollEnableDelay * 1000, signal);
    if (signal.aborted) return;
    useBookingStore.getState().setDoorsInputEnabled(true);
    logDebugEvent('enter-step', '6-scroll-enabled');
  }
}

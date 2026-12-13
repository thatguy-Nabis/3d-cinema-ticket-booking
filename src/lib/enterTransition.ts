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

function fadeOutElementWaapi(
  target: HTMLElement,
  durationMs: number,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted || typeof target.animate !== 'function') {
      target.style.opacity = '0';
      resolve();
      return;
    }
    let settled = false;
    const anim = target.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: durationMs,
      easing: 'ease-in-out',
      fill: 'none',
    });
    const finish = () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      target.style.opacity = '0';
      resolve();
    };
    const onAbort = () => {
      try {
        anim.cancel();
      } catch {
        // ignore
      }
      finish();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    anim.onfinish = finish;
    anim.oncancel = finish;
  });
}

/**
 * Explicit sequencer for Enter Experience -> DOORS (or reduced motion / 2D fallback).
 * Uses compositor WAAPI for fast fades so GSAP is not required in the initial bundle.
 */
export async function runEnterTransition({
  leaderEl,
  reducedMotion,
  force2D = false,
  onPressed,
  signal,
}: EnterTransitionOptions): Promise<void> {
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
      await fadeOutElementWaapi(leaderEl, 200, signal);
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

import { useBookingStore } from '@/store/useBookingStore';
import { logDebugEvent } from './debugInstrumentation';

let curtainElement: HTMLDivElement | null = null;
let curtainAnimation: Animation | null = null;
let failsafeTimer: number | null = null;

type FrameWaiter = {
  targetFrame: number;
  rafLeft: number;
  resolve: () => void;
};

let currentRenderFrame = 0;
let requestInvalidate: (() => void) | null = null;
const frameWaiters = new Set<FrameWaiter>();

const EASE_MAP: Record<string, string> = {
  'power2.out': 'cubic-bezier(0.22, 1, 0.36, 1)',
  'power2.inOut': 'cubic-bezier(0.65, 0, 0.35, 1)',
  'power1.inOut': 'cubic-bezier(0.45, 0, 0.55, 1)',
};

export function registerCurtainElement(el: HTMLDivElement | null): void {
  curtainElement = el;
}

export function registerSceneFrameBridge(
  invalidateFn: () => void,
  initialFrame: number,
): () => void {
  requestInvalidate = invalidateFn;
  currentRenderFrame = initialFrame;
  return () => {
    if (requestInvalidate === invalidateFn) {
      requestInvalidate = null;
    }
  };
}

export function notifySceneRenderedFrame(renderFrame: number): void {
  currentRenderFrame = renderFrame;
  for (const waiter of Array.from(frameWaiters)) {
    if (renderFrame >= waiter.targetFrame) {
      frameWaiters.delete(waiter);
      const tickRaf = () => {
        waiter.rafLeft -= 1;
        if (waiter.rafLeft <= 0) {
          waiter.resolve();
        } else if (typeof window !== 'undefined') {
          window.requestAnimationFrame(tickRaf);
        } else {
          waiter.resolve();
        }
      };
      if (waiter.rafLeft <= 0) {
        waiter.resolve();
      } else if (typeof window !== 'undefined') {
        window.requestAnimationFrame(tickRaf);
      } else {
        waiter.resolve();
      }
    }
  }
}

/**
 * Waits until WebGL `renderer.info.render.frame` advances at least once AND
 * `rafCount` browser animation frames complete, guaranteeing the new pose is
 * genuinely painted before ScreenCurtain opens.
 */
export function waitForPaintedFrame(
  rafCount = 2,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }

    const startFrame = currentRenderFrame;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(fallbackTimer);
      frameWaiters.delete(waiter);
      signal?.removeEventListener('abort', finish);
      resolve();
    };

    const waiter: FrameWaiter = {
      targetFrame: startFrame + 1,
      rafLeft: rafCount,
      resolve: finish,
    };
    frameWaiters.add(waiter);
    signal?.addEventListener('abort', finish, { once: true });

    requestInvalidate?.();

    const fallbackTimer = window.setTimeout(finish, 900);
  });
}

function cancelActiveCurtainAnimation(): void {
  if (curtainAnimation) {
    try {
      curtainAnimation.cancel();
    } catch {
      // ignore if already finished
    }
    curtainAnimation = null;
  }
}

export function setCurtainOpacityImmediate(opacity: number): void {
  cancelActiveCurtainAnimation();
  const clamped = Math.max(0, Math.min(1, opacity));
  if (curtainElement) {
    curtainElement.style.opacity = String(clamped);
    curtainElement.style.pointerEvents = clamped > 0.05 ? 'auto' : 'none';
  }
  useBookingStore.getState().setCurtain(clamped > 0.5 ? 'closed' : 'open');
}

export function closeCurtainImmediate(): void {
  setCurtainOpacityImmediate(1);
}

export function animateCurtainOpacity(
  targetOpacity: number,
  durationSec: number,
  ease = 'power2.out',
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted || !curtainElement) {
      setCurtainOpacityImmediate(targetOpacity);
      resolve();
      return;
    }

    cancelActiveCurtainAnimation();
    const clamped = Math.max(0, Math.min(1, targetOpacity));
    if (clamped > 0.05) {
      curtainElement.style.pointerEvents = 'auto';
      useBookingStore.getState().setCurtain('closed');
    }

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      signal?.removeEventListener('abort', onAbort);
      curtainAnimation = null;
      if (curtainElement) {
        curtainElement.style.opacity = String(clamped);
        curtainElement.style.pointerEvents = clamped > 0.05 ? 'auto' : 'none';
      }
      useBookingStore.getState().setCurtain(clamped > 0.5 ? 'closed' : 'open');
      resolve();
    };

    const onAbort = () => {
      cancelActiveCurtainAnimation();
      finish();
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    if (durationSec <= 0.01 || typeof curtainElement.animate !== 'function') {
      curtainElement.style.opacity = String(clamped);
      finish();
      return;
    }

    const startOpacity = Number.parseFloat(
      getComputedStyle(curtainElement).opacity || curtainElement.style.opacity || '1',
    );
    const anim = curtainElement.animate(
      [
        { opacity: Number.isFinite(startOpacity) ? startOpacity : 1 },
        { opacity: clamped },
      ],
      {
        duration: Math.round(durationSec * 1000),
        easing: EASE_MAP[ease] ?? 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'none',
      },
    );
    curtainAnimation = anim;
    anim.onfinish = () => finish();
    anim.oncancel = () => finish();
  });
}

/**
 * Production-safe failsafe: closes dark curtain briefly (<= 400 ms total)
 * while triggering a clean re-render instead of ever exposing a white frame.
 */
export function triggerDarkFailsafe(onRerender?: () => void): void {
  if (typeof window === 'undefined') return;
  if (failsafeTimer !== null) {
    window.clearTimeout(failsafeTimer);
  }
  logDebugEvent('dark-failsafe', 'triggered');
  closeCurtainImmediate();
  onRerender?.();
  requestInvalidate?.();
  failsafeTimer = window.setTimeout(() => {
    failsafeTimer = null;
    void animateCurtainOpacity(0, 0.25, 'power2.out');
  }, 150);
}

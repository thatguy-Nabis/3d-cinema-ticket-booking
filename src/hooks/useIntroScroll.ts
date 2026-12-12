'use client';

import { useEffect } from 'react';
import { INTRO } from '@/config/intro.config';
import {
  getIntroProgress,
  getIntroTarget,
  setIntroProgress,
  setIntroTarget,
  subscribeIntroTarget,
} from '@/lib/introProgress';
import { useBookingStore } from '@/store/useBookingStore';

const TOUCH_DRAG_MULTIPLIER = 1.5;

let activeIntroListenerSets = 0;

export function getActiveIntroListenerCount(): number {
  return activeIntroListenerSets;
}

function normalizeWheelDeltaY(event: WheelEvent): number {
  if (event.deltaMode === 1) {
    return event.deltaY * 16;
  }
  if (event.deltaMode === 2) {
    return event.deltaY * (typeof window !== 'undefined' ? window.innerHeight : 800);
  }
  return event.deltaY;
}

/**
 * Virtual scroll driver for DOORS (replaces native document scroll / ScrollTrigger).
 * Strictly zero React state updates during scroll; rAF smoothing stops when settled.
 */
export function useIntroScroll(active: boolean): void {
  useEffect(() => {
    if (!active) return;

    activeIntroListenerSets += 1;
    let rafId: number | null = null;
    let lastTime = 0;
    let touchLastY: number | null = null;
    let disposed = false;

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTime = 0;
    };

    const tick = (now: number) => {
      if (disposed) {
        rafId = null;
        return;
      }
      const prev = lastTime || now;
      lastTime = now;
      const dt = Math.min(Math.max((now - prev) / 1000, 0), 0.05);

      const target = getIntroTarget();
      const current = getIntroProgress();
      const diff = target - current;

      if (Math.abs(diff) <= 0.0005) {
        setIntroProgress(target);
        stopLoop();
        if (target >= 0.999) {
          useBookingStore.getState().completeIntro();
        }
        return;
      }

      const alpha = dt === 0 ? 0 : 1 - Math.exp(-7 * dt);
      const next = current + diff * alpha;
      setIntroProgress(next);

      if (next >= 0.999 && target >= 0.999) {
        setIntroProgress(1);
        stopLoop();
        useBookingStore.getState().completeIntro();
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const ensureLoop = () => {
      if (disposed || rafId !== null) return;
      if (Math.abs(getIntroTarget() - getIntroProgress()) > 0.0005) {
        lastTime = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const setSnappedIntroTarget = (rawTarget: number) => {
      const snapped = rawTarget >= 0.985 ? 1 : rawTarget;
      setIntroTarget(snapped);
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const deltaPx = normalizeWheelDeltaY(event);
      if (deltaPx === 0) return;
      setSnappedIntroTarget(getIntroTarget() + deltaPx / INTRO.scrollDistancePx);
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length > 0) {
        touchLastY = event.touches[0].clientY;
      }
    };

    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length === 0 || touchLastY === null) return;
      const currentY = event.touches[0].clientY;
      const dy = touchLastY - currentY; // swipe up = forward (+progress)
      touchLastY = currentY;
      event.preventDefault();
      if (Math.abs(dy) > 0) {
        setSnappedIntroTarget(
          getIntroTarget() + (dy * TOUCH_DRAG_MULTIPLIER) / INTRO.scrollDistancePx,
        );
      }
    };

    const onTouchEnd = () => {
      touchLastY = null;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const targetEl = event.target as HTMLElement | null;
      if (
        targetEl &&
        (targetEl.tagName === 'INPUT' ||
          targetEl.tagName === 'TEXTAREA' ||
          targetEl.tagName === 'SELECT' ||
          targetEl.isContentEditable)
      ) {
        return;
      }

      let nextTarget: number | null = null;
      if (event.key === 'ArrowDown') {
        nextTarget = getIntroTarget() + 0.06;
      } else if (event.key === 'ArrowUp') {
        nextTarget = getIntroTarget() - 0.06;
      } else if (event.key === 'PageDown') {
        nextTarget = getIntroTarget() + 0.2;
      } else if (event.key === 'PageUp') {
        nextTarget = getIntroTarget() - 0.2;
      } else if (event.key === ' ' || event.code === 'Space') {
        nextTarget = getIntroTarget() + (event.shiftKey ? -0.2 : 0.2);
      } else if (event.key === 'Home') {
        nextTarget = 0;
      } else if (event.key === 'End') {
        nextTarget = 1;
      }

      if (nextTarget !== null) {
        event.preventDefault();
        setSnappedIntroTarget(nextTarget);
      }
    };

    const unsubTarget = subscribeIntroTarget(() => {
      ensureLoop();
    });

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    window.addEventListener('keydown', onKeyDown);

    ensureLoop();

    return () => {
      disposed = true;
      activeIntroListenerSets = Math.max(0, activeIntroListenerSets - 1);
      stopLoop();
      unsubTarget();
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [active]);
}

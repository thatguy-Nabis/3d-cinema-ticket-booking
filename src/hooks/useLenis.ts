'use client';

import { useEffect } from 'react';

/**
 * Smooth wheel scrolling via Lenis for the 2D seat chart view.
 * Dynamically imports Lenis only when the 2D chart actually mounts so the
 * initial countdown leader bundle stays lean.
 */
export function useLenis(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    let cancelled = false;
    let rafId = 0;
    let instance: { raf: (t: number) => void; destroy: () => void } | null = null;

    void import('lenis').then(({ default: Lenis }) => {
      if (cancelled) return;
      const lenis = new Lenis({
        lerp: 0.065,
        smoothWheel: true,
        wheelMultiplier: 0.85,
      });
      instance = lenis;

      const raf = (time: number) => {
        if (cancelled) return;
        lenis.raf(time);
        rafId = window.requestAnimationFrame(raf);
      };
      rafId = window.requestAnimationFrame(raf);
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      instance?.destroy();
      instance = null;
    };
  }, [enabled]);
}

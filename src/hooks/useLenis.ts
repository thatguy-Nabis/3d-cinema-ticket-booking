'use client';

import { useEffect } from 'react';
import Lenis from 'lenis';

/**
 * Smooth wheel scrolling via Lenis for the 2D seat chart view.
 * Automatically disabled in 3D view (so OrbitControls wheel zoom works freely),
 * when modals are open, or when prefers-reduced-motion is enabled.
 */
export function useLenis(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const lenis = new Lenis({
      lerp: 0.065,
      smoothWheel: true,
      wheelMultiplier: 0.85,
    });

    let rafId = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = window.requestAnimationFrame(raf);
    };
    rafId = window.requestAnimationFrame(raf);

    return () => {
      window.cancelAnimationFrame(rafId);
      lenis.destroy();
    };
  }, [enabled]);
}

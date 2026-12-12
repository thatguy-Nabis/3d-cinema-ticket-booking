'use client';

import { useEffect } from 'react';
import { useBookingStore } from '@/store/useBookingStore';

export function useReducedMotion(): boolean {
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const setReducedMotion = useBookingStore((s) => s.setReducedMotion);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;

    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mql.matches);

    const onChange = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches);
    };

    mql.addEventListener('change', onChange);
    return () => {
      mql.removeEventListener('change', onChange);
    };
  }, [setReducedMotion]);

  return reducedMotion;
}

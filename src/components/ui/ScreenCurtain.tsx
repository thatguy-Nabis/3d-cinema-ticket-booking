'use client';

import { useEffect, useRef } from 'react';
import { registerCurtainElement } from '@/lib/curtainController';

/**
 * Single persistent opaque black transition curtain mounted once at the app root.
 * Independent from IntroLeader and IntroDoorsOverlay lifecycles; never unmounts,
 * never toggles visibility, and never uses backdrop-filter.
 */
export function ScreenCurtain() {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    registerCurtainElement(el);
    return () => {
      registerCurtainElement(null);
    };
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-testid="screen-curtain"
      className="pointer-events-none fixed inset-0 z-50 bg-black"
      style={{ opacity: 0 }}
    />
  );
}

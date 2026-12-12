'use client';

import { useSyncExternalStore } from 'react';
import type { QualityTier } from '@/store/useBookingStore';

export type DebugFlags = {
  debug: boolean;
  glassDisabled: boolean;
  bloomDisabled: boolean;
  videoDisabled: boolean;
  forceDpr1: boolean;
  pinnedQuality: QualityTier | null;
  driftDisabled: boolean;
};

const DEFAULT_FLAGS: DebugFlags = {
  debug: false,
  glassDisabled: false,
  bloomDisabled: false,
  videoDisabled: false,
  forceDpr1: false,
  pinnedQuality: null,
  driftDisabled: false,
};

let cachedSearch = '';
let cachedFlags: DebugFlags = DEFAULT_FLAGS;

function parseQuality(raw: string | null): QualityTier | null {
  if (raw === 'high' || raw === 'medium' || raw === 'low') {
    return raw;
  }
  return null;
}

/**
 * Reads URL query-parameter switches ONLY when `?debug=1` is present.
 * Outside `?debug=1`, all toggles remain at production defaults.
 */
export function getDebugFlags(): DebugFlags {
  if (typeof window === 'undefined') {
    return DEFAULT_FLAGS;
  }
  const search = window.location.search;
  if (search === cachedSearch) {
    return cachedFlags;
  }
  cachedSearch = search;

  const params = new URLSearchParams(search);
  if (params.get('debug') !== '1') {
    cachedFlags = DEFAULT_FLAGS;
    return cachedFlags;
  }

  cachedFlags = {
    debug: true,
    glassDisabled: params.get('glass') === '0',
    bloomDisabled: params.get('bloom') === '0',
    videoDisabled: params.get('video') === '0',
    forceDpr1: params.get('dpr') === '1',
    pinnedQuality: parseQuality(params.get('quality')),
    driftDisabled: params.get('drift') === '0',
  };
  return cachedFlags;
}

const emptySubscribe = () => () => {};

export function useDebugFlags(): DebugFlags {
  return useSyncExternalStore(
    emptySubscribe,
    getDebugFlags,
    () => DEFAULT_FLAGS,
  );
}

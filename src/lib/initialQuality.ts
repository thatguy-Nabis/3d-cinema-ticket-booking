import { QUALITY_CONFIG } from './quality';
import type { QualityTier } from '@/store/useBookingStore';

export type DeviceClass = 'phone' | 'tablet' | 'desktop';

export type NetworkHints = {
  saveData: boolean;
  effectiveType: string | null;
  isSlowConnection: boolean;
};

export type InitialQualitySignals = {
  viewportWidth: number;
  coarsePointer: boolean;
  maxTouchPoints: number;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  saveData: boolean;
  effectiveType?: string | null;
};

const MAX_PIXELS_DESKTOP = 2_400_000;
const MAX_PIXELS_PHONE = 1_200_000;
const SLOW_NETWORK_TYPES = new Set(['slow-2g', '2g', '3g']);

export function getNetworkHints(): NetworkHints {
  if (typeof navigator === 'undefined') {
    return { saveData: false, effectiveType: null, isSlowConnection: false };
  }
  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
    mozConnection?: { saveData?: boolean; effectiveType?: string };
    webkitConnection?: { saveData?: boolean; effectiveType?: string };
  };
  const conn = nav.connection ?? nav.mozConnection ?? nav.webkitConnection;
  const saveData = Boolean(conn?.saveData);
  const effectiveType = conn?.effectiveType ?? null;
  const isSlowConnection =
    saveData || (effectiveType !== null && SLOW_NETWORK_TYPES.has(effectiveType));
  return { saveData, effectiveType, isSlowConnection };
}

export function detectDeviceClassFromSignals(
  viewportWidth: number,
  coarsePointer: boolean,
  maxTouchPoints: number,
): DeviceClass {
  if (coarsePointer && viewportWidth < 768) {
    return 'phone';
  }
  if (
    (coarsePointer && viewportWidth >= 768) ||
    (viewportWidth >= 768 && viewportWidth < 1024 && maxTouchPoints > 0)
  ) {
    return 'tablet';
  }
  return 'desktop';
}

export function detectDeviceClass(): DeviceClass {
  if (typeof window === 'undefined') return 'desktop';
  const width = window.innerWidth || 1280;
  const coarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const touchPoints =
    typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;
  return detectDeviceClassFromSignals(width, coarsePointer, touchPoints);
}

/**
 * Pure starting-tier heuristic (A5) so low-end / mobile / save-data devices
 * never boot at `high` blindly.
 */
export function selectInitialQualityTier(
  signals: InitialQualitySignals,
): QualityTier {
  const device = detectDeviceClassFromSignals(
    signals.viewportWidth,
    signals.coarsePointer,
    signals.maxTouchPoints,
  );
  if (device === 'phone') return 'low';
  if (
    signals.saveData ||
    (signals.effectiveType && SLOW_NETWORK_TYPES.has(signals.effectiveType))
  ) {
    return 'low';
  }
  if (device === 'tablet') return 'medium';

  const cores = signals.hardwareConcurrency;
  const mem = signals.deviceMemory;
  if ((cores !== undefined && cores <= 4) || (mem !== undefined && mem <= 4)) {
    return 'medium';
  }
  return 'high';
}

export function detectInitialQuality(): QualityTier {
  if (typeof window === 'undefined') return 'high';
  const net = getNetworkHints();
  const nav = navigator as Navigator & { deviceMemory?: number };
  const coarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  return selectInitialQualityTier({
    viewportWidth: window.innerWidth || 1280,
    coarsePointer,
    maxTouchPoints: nav.maxTouchPoints || 0,
    hardwareConcurrency: nav.hardwareConcurrency,
    deviceMemory: nav.deviceMemory,
    saveData: net.saveData,
    effectiveType: net.effectiveType,
  });
}

export function detectSoftwareWebGL(
  gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined,
): { isSoftware: boolean; renderer: string } {
  if (!gl) return { isSoftware: false, renderer: 'unknown' };
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const raw = ext
      ? (gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) as string | null)
      : (gl.getParameter(gl.RENDERER) as string | null);
    const renderer = raw || 'unknown';
    const isSoftware =
      /swiftshader|llvmpipe|software|mesa offscreen|microsoft basic render/i.test(
        renderer,
      );
    return { isSoftware, renderer };
  } catch {
    return { isSoftware: false, renderer: 'unknown' };
  }
}

/**
 * Caps canvas pixel count to <= 2.4 MP on desktop or <= 1.2 MP on phones
 * regardless of hardware DPR.
 */
export function computeCappedDpr(
  quality: QualityTier,
  viewportW: number,
  viewportH: number,
  deviceClass: DeviceClass,
  nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  forceDpr1 = false,
): number {
  if (forceDpr1) return 1;
  const presetDpr = QUALITY_CONFIG[quality].dpr;
  let targetDpr: number;
  if (Array.isArray(presetDpr)) {
    targetDpr = Math.max(presetDpr[0], Math.min(presetDpr[1], nativeDpr));
  } else {
    targetDpr = Math.min(presetDpr, nativeDpr > 0 ? Math.max(presetDpr, 0.5) : presetDpr);
    if (quality === 'low') targetDpr = Math.min(nativeDpr, presetDpr);
  }

  const w = Math.max(1, viewportW);
  const h = Math.max(1, viewportH);
  const maxPixels =
    deviceClass === 'phone' ? MAX_PIXELS_PHONE : MAX_PIXELS_DESKTOP;
  const maxDprForPixels = Math.sqrt(maxPixels / (w * h));
  const capped = Math.min(targetDpr, maxDprForPixels);
  return Math.floor(Math.max(0.5, capped) * 1000) / 1000;
}

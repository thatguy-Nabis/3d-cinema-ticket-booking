'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { getDoorScreenRect } from '@/lib/doorScreenRectStore';
import {
  disposeCachedReelAssets,
  getOrBuildReelAssetsSync,
} from '@/lib/reelAssetsCache';
import {
  getReelCurrentTime,
  registerReelCanvasBridge,
  type ReelCanvasBridge,
} from '@/lib/reelController';
import { buildStaticBackground, drawTransition } from '@/lib/reelRenderer';
import { reelTimeline } from '@/lib/reelTimeline';
import { useBookingStore, type QualityTier } from '@/store/useBookingStore';

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

function useSkipIntroFlag(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('intro') === '0',
    () => false,
  );
}

function getEffectiveDpr(quality: QualityTier): number {
  if (quality === 'low') return 1;
  const raw = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  return Math.min(raw, 1.5);
}

function sizeCanvasToViewport(
  canvas: HTMLCanvasElement,
  quality: QualityTier,
): { width: number; height: number; dpr: number } {
  const width = Math.max(1, window.innerWidth || 1280);
  const height = Math.max(1, window.innerHeight || 720);
  const dpr = getEffectiveDpr(quality);
  const targetW = Math.round(width * dpr);
  const targetH = Math.round(height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  return { width, height, dpr };
}

/**
 * Procedural Canvas 2D film-reel transition overlay.
 * Consumes pre-warmed sprites from `reelAssetsCache` (built during LoadManager S4)
 * so Enter click has zero setup spike and drawTransition stays <= 4 ms/frame.
 */
export function ReelTransition() {
  const isClient = useIsClient();
  const skipIntroFlag = useSkipIntroFlag();

  const reelMounted = useBookingStore((s) => s.reelMounted);
  const webglOk = useBookingStore((s) => s.webglOk);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const active =
    isClient && reelMounted && webglOk && !reducedMotion && !skipIntroFlag;

  useEffect(() => {
    if (!active) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let cancelled = false;

    const renderAtTime = (t: number) => {
      if (cancelled) return null;
      const curQuality = useBookingStore.getState().quality;
      const assets = getOrBuildReelAssetsSync();
      const vp = sizeCanvasToViewport(canvas, curQuality);
      const aspectKey = `${Math.round(vp.width)}x${Math.round(vp.height)}`;
      if (assets.bgAspectKey !== aspectKey) {
        assets.bgCanvas.width = 0;
        assets.bgCanvas.height = 0;
        assets.bgCanvas = buildStaticBackground(vp.width, vp.height);
        assets.bgAspectKey = aspectKey;
      }

      const state = reelTimeline(t, { width: vp.width, height: vp.height });
      const doorRect = getDoorScreenRect();
      const t0 = performance.now();
      drawTransition(ctx, state, assets, vp, doorRect, curQuality);
      const drawMs = performance.now() - t0;
      return { state, drawMs };
    };

    const bridge: ReelCanvasBridge = {
      renderAtTime,
      setCanvasOpacity: (opacity: number) => {
        canvas.style.opacity = String(Math.max(0, Math.min(1, opacity)));
      },
      dispose: () => {
        disposeCachedReelAssets();
        canvas.width = 0;
        canvas.height = 0;
      },
    };
    registerReelCanvasBridge(bridge);

    // Paint solid black immediately so alpha:false canvas never shows uninitialized flash
    sizeCanvasToViewport(canvas, useBookingStore.getState().quality);
    ctx.fillStyle = '#070605';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const onResize = () => {
      renderAtTime(getReelCurrentTime());
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelled = true;
      window.removeEventListener('resize', onResize);
      registerReelCanvasBridge(null);
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [active]);

  if (!active) {
    return null;
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="reel-transition"
      className="pointer-events-none fixed inset-0 z-[45] h-dvh w-screen"
      style={{ opacity: 1 }}
    />
  );
}

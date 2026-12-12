'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { getDoorScreenRect } from '@/lib/doorScreenRect';
import {
  getReelCurrentTime,
  registerReelCanvasBridge,
  type ReelCanvasBridge,
} from '@/lib/reelController';
import {
  buildDustParticles,
  buildGrainTile,
  buildReelAlbedoSprite,
  buildStaticBackground,
  disposeReelAssets,
  drawTransition,
  type ReelAssets,
} from '@/lib/reelRenderer';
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
 * Pre-rendered procedural Canvas 2D film-reel transition overlay.
 * Pre-warms offscreen sprites in idle chunks during LEADER so click-time has zero spike.
 */
export function ReelTransition() {
  const isClient = useIsClient();
  const skipIntroFlag = useSkipIntroFlag();

  const reelMounted = useBookingStore((s) => s.reelMounted);
  const webglOk = useBookingStore((s) => s.webglOk);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const assetsRef = useRef<ReelAssets | null>(null);

  const active =
    isClient && reelMounted && webglOk && !reducedMotion && !skipIntroFlag;

  useEffect(() => {
    if (!active) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let cancelled = false;
    let chunkTimer = 0;

    let grainCanvas: HTMLCanvasElement | null = null;
    let bgCanvas: HTMLCanvasElement | null = null;
    let reelAlbedoCanvas: HTMLCanvasElement | null = null;
    let reelScratchCanvas: HTMLCanvasElement | null = null;

    const finalizeAssetsSynchronously = () => {
      if (assetsRef.current && !assetsRef.current.disposed) {
        return assetsRef.current;
      }
      const W = Math.max(1, window.innerWidth || 1280);
      const H = Math.max(1, window.innerHeight || 720);
      if (!grainCanvas) grainCanvas = buildGrainTile();
      if (!bgCanvas) bgCanvas = buildStaticBackground(W, H);
      if (!reelAlbedoCanvas) reelAlbedoCanvas = buildReelAlbedoSprite();
      if (!reelScratchCanvas) {
        reelScratchCanvas = document.createElement('canvas');
        reelScratchCanvas.width = 640;
        reelScratchCanvas.height = 640;
      }
      const created: ReelAssets = {
        grainCanvas,
        grainPattern: null,
        bgCanvas,
        bgAspectKey: `${Math.round(W)}x${Math.round(H)}`,
        reelAlbedoCanvas,
        reelScratchCanvas,
        dustParticles: buildDustParticles(),
        disposed: false,
      };
      assetsRef.current = created;
      return created;
    };

    const renderAtTime = (t: number) => {
      if (cancelled) return null;
      const curQuality = useBookingStore.getState().quality;
      const assets = finalizeAssetsSynchronously();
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
        if (assetsRef.current) {
          disposeReelAssets(assetsRef.current);
          assetsRef.current = null;
        }
        canvas.width = 0;
        canvas.height = 0;
      },
    };
    registerReelCanvasBridge(bridge);

    // Paint solid black immediately so alpha:false canvas never shows uninitialized flash
    sizeCanvasToViewport(canvas, useBookingStore.getState().quality);
    ctx.fillStyle = '#070605';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Pre-build sprites in 4 small idle slices during LEADER so countdown stays 60fps
    const buildSteps: Array<() => void> = [
      () => {
        grainCanvas = buildGrainTile();
      },
      () => {
        bgCanvas = buildStaticBackground(
          window.innerWidth || 1280,
          window.innerHeight || 720,
        );
      },
      () => {
        reelAlbedoCanvas = buildReelAlbedoSprite();
      },
      () => {
        finalizeAssetsSynchronously();
        renderAtTime(0);
      },
    ];

    let stepIdx = 0;
    const scheduleNextChunk = () => {
      if (cancelled || stepIdx >= buildSteps.length) return;
      const runStep = () => {
        if (cancelled) return;
        buildSteps[stepIdx]();
        stepIdx += 1;
        scheduleNextChunk();
      };
      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      };
      if (typeof win.requestIdleCallback === 'function') {
        chunkTimer = win.requestIdleCallback(runStep, { timeout: 250 });
      } else {
        chunkTimer = window.setTimeout(runStep, 16);
      }
    };
    scheduleNextChunk();

    const onResize = () => {
      renderAtTime(getReelCurrentTime());
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelled = true;
      window.removeEventListener('resize', onResize);
      const win = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(chunkTimer);
      } else {
        window.clearTimeout(chunkTimer);
      }
      registerReelCanvasBridge(null);
      if (assetsRef.current) {
        disposeReelAssets(assetsRef.current);
        assetsRef.current = null;
      }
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

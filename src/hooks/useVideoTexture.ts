'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { VIDEO_SRC } from '@/config/media.config';
import { logDebugEvent } from '@/lib/debugInstrumentation';
import type { QualityTier } from '@/store/useBookingStore';

const CANVAS_WIDTH = 1024;
const CANVAS_HEIGHT = 428; // ~2.39:1 widescreen aspect

type LightLeak = {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  freqX: number;
  freqY: number;
  phase: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
};

type GrainSpeck = {
  x: number;
  y: number;
  size: number;
  alpha: number;
};

type FrameVisuals = {
  leaks: LightLeak[];
  grain: GrainSpeck[];
};

function createParticles(): FrameVisuals {
  const leaks: LightLeak[] = [
    {
      cx: 0.42,
      cy: 0.48,
      rx: 0.24,
      ry: 0.16,
      freqX: 0.21,
      freqY: 0.17,
      phase: 0.4,
      r: 224,
      g: 214,
      b: 198,
      alpha: 0.42,
    },
    {
      cx: 0.6,
      cy: 0.46,
      rx: 0.26,
      ry: 0.18,
      freqX: 0.16,
      freqY: 0.23,
      phase: 2.1,
      r: 204,
      g: 186,
      b: 164,
      alpha: 0.34,
    },
    {
      cx: 0.5,
      cy: 0.54,
      rx: 0.22,
      ry: 0.14,
      freqX: 0.27,
      freqY: 0.15,
      phase: 4.0,
      r: 216,
      g: 218,
      b: 222,
      alpha: 0.28,
    },
    {
      cx: 0.36,
      cy: 0.56,
      rx: 0.2,
      ry: 0.14,
      freqX: 0.14,
      freqY: 0.2,
      phase: 5.2,
      r: 178,
      g: 170,
      b: 160,
      alpha: 0.26,
    },
  ];

  const grain: GrainSpeck[] = [];
  for (let i = 0; i < 120; i++) {
    const h = ((i + 1) * 2654435761) >>> 0;
    grain.push({
      x: (h % 1000) / 1000,
      y: ((h >>> 10) % 1000) / 1000,
      size: 1 + ((h >>> 20) % 2),
      alpha: 0.025 + ((h >>> 22) % 4) * 0.01,
    });
  }

  return { leaks, grain };
}

function drawCinematicFrame(
  ctx: CanvasRenderingContext2D,
  rawT: number,
  visuals: FrameVisuals,
): void {
  const t = Number.isFinite(rawT) ? rawT : 0;
  const w = CANVAS_WIDTH;
  const h = CANVAS_HEIGHT;

  // Deep neutral-charcoal film backdrop with balanced warm-silver tonal gradient
  const drift = 0.5 + 0.5 * Math.sin(t * 0.22);
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#09090a');
  bg.addColorStop(
    0.5,
    `rgb(${Math.round(28 + drift * 14)}, ${Math.round(27 + drift * 10)}, ${Math.round(26 + (1 - drift) * 10)})`,
  );
  bg.addColorStop(1, '#080809');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Slow-moving warm/neutral atmospheric light leaks (zero saturated blue, zero text)
  for (const leak of visuals.leaks) {
    const lx = w * (leak.cx + leak.rx * Math.sin(t * leak.freqX + leak.phase));
    const ly = h * (leak.cy + leak.ry * Math.cos(t * leak.freqY + leak.phase * 0.8));
    const radius = w * 0.44;
    const grad = ctx.createRadialGradient(lx, ly, 6, lx, ly, radius);
    grad.addColorStop(
      0,
      `rgba(${leak.r}, ${leak.g}, ${leak.b}, ${leak.alpha.toFixed(3)})`,
    );
    grad.addColorStop(
      0.45,
      `rgba(${Math.round(leak.r * 0.5)}, ${Math.round(leak.g * 0.5)}, ${Math.round(leak.b * 0.5)}, ${(leak.alpha * 0.35).toFixed(3)})`,
    );
    grad.addColorStop(1, 'rgba(10, 10, 11, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  // Soft anamorphic neutral flare band across mid-frame
  const flareHalf = Math.round(h * 0.11);
  const flareY = h * (0.5 + 0.05 * Math.sin(t * 0.31));
  const flare = ctx.createLinearGradient(0, flareY - flareHalf, 0, flareY + flareHalf);
  flare.addColorStop(0, 'rgba(220, 216, 210, 0)');
  flare.addColorStop(0.5, 'rgba(232, 226, 218, 0.14)');
  flare.addColorStop(1, 'rgba(220, 216, 210, 0)');
  ctx.fillStyle = flare;
  ctx.fillRect(0, flareY - flareHalf, w, flareHalf * 2);

  // Subtle neutral film grain flecks
  const grainOffset = Math.floor(t * 12) * 0.073;
  for (let i = 0; i < visuals.grain.length; i++) {
    const g = visuals.grain[i];
    const gx = (((g.x + grainOffset * (i % 3 === 0 ? 1 : -1)) % 1) + 1) % 1 * w;
    const gy = (((g.y + grainOffset * 0.5) % 1) + 1) % 1 * h;
    ctx.fillStyle = `rgba(225, 222, 216, ${g.alpha})`;
    ctx.fillRect(gx, gy, g.size, g.size);
  }

  // Soft corner vignette inside picture area
  const vig = ctx.createRadialGradient(
    w * 0.5,
    h * 0.5,
    w * 0.22,
    w * 0.5,
    h * 0.5,
    w * 0.62,
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
}

export type UseVideoTextureOptions = {
  materialRef: RefObject<THREE.MeshBasicMaterial | null>;
  hasVideoFile: boolean;
  quality: QualityTier;
  active: boolean;
  muted?: boolean;
  videoDisabled?: boolean;
};

type CanvasBundle = {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  texture: THREE.CanvasTexture;
};

type VideoBundle = {
  video: HTMLVideoElement;
  texture: THREE.VideoTexture;
};

export function useVideoTexture({
  materialRef,
  hasVideoFile,
  quality,
  active,
  muted = true,
  videoDisabled = false,
}: UseVideoTextureOptions) {
  const invalidate = useThree((s) => s.invalidate);
  const [useVideo, setUseVideo] = useState(hasVideoFile && !videoDisabled);

  const mediaSourceRef = useRef<HTMLVideoElement | HTMLCanvasElement | null>(
    null,
  );
  const particlesRef = useRef<FrameVisuals | null>(null);
  const canvasBundleRef = useRef<CanvasBundle | null>(null);
  const videoBundleRef = useRef<VideoBundle | null>(null);

  // Create and dispose Canvas fallback texture cleanly in effect
  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    const ctx = canvas.getContext('2d');
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;

    canvasBundleRef.current = { canvas, ctx, texture };
    if (!useVideo && materialRef.current) {
      materialRef.current.map = texture;
      materialRef.current.needsUpdate = true;
      invalidate();
    }

    return () => {
      texture.dispose();
      canvasBundleRef.current = null;
    };
  }, [invalidate, materialRef, useVideo]);

  // Create and dispose Video element + VideoTexture only when useVideo is true
  useEffect(() => {
    if (!useVideo) {
      videoBundleRef.current = null;
      return;
    }

    const video = document.createElement('video');
    video.src = VIDEO_SRC;
    video.muted = muted;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';

    const texture = new THREE.VideoTexture(video);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;

    videoBundleRef.current = { video, texture };
    if (materialRef.current) {
      materialRef.current.map = texture;
      materialRef.current.needsUpdate = true;
      invalidate();
    }

    return () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
      texture.dispose();
      videoBundleRef.current = null;
    };
    // `muted` is synced in its own effect without recreating VideoTexture
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invalidate, materialRef, useVideo]);

  // Sync muted state without recreating VideoTexture
  useEffect(() => {
    if (videoBundleRef.current) {
      videoBundleRef.current.video.muted = muted;
    }
  }, [muted]);

  // Drive playback & demand-render invalidation
  useEffect(() => {
    if (!particlesRef.current) {
      particlesRef.current = createParticles();
    }
    const particles = particlesRef.current;

    const isPageVisible = () =>
      typeof document === 'undefined' || !document.hidden;

    const videoBundle = videoBundleRef.current;
    if (useVideo && videoBundle) {
      const { video, texture } = videoBundle;
      mediaSourceRef.current = video;

      let rvfcId: number | null = null;
      let fallbackTimer: number | null = null;
      let cancelled = false;

      const onError = () => {
        logDebugEvent('video-error', 'fallback-to-canvas');
        if (!cancelled) {
          setUseVideo(false);
        }
      };
      const onWaiting = () => logDebugEvent('video', 'waiting');
      const onStalled = () => logDebugEvent('video', 'stalled');
      const onSeeking = () => logDebugEvent('video', 'seeking');
      const onSeeked = () => logDebugEvent('video', 'seeked');
      const onEnded = () => logDebugEvent('video', 'ended');

      video.addEventListener('error', onError);
      video.addEventListener('waiting', onWaiting);
      video.addEventListener('stalled', onStalled);
      video.addEventListener('seeking', onSeeking);
      video.addEventListener('seeked', onSeeked);
      video.addEventListener('ended', onEnded);

      const syncPlayback = () => {
        const shouldPlay =
          active && !videoDisabled && quality !== 'low' && isPageVisible();
        if (shouldPlay) {
          void video.play().catch(() => {
            // Autoplay fallback handled silently; canvas fallback covers errors
          });
        } else {
          video.pause();
        }
      };

      const hasRvfc =
        typeof (
          video as HTMLVideoElement & {
            requestVideoFrameCallback?: unknown;
          }
        ).requestVideoFrameCallback === 'function';

      const pumpVideoFrames = () => {
        if (cancelled) return;
        if (hasRvfc) {
          const v = video as HTMLVideoElement & {
            requestVideoFrameCallback: (cb: () => void) => number;
          };
          rvfcId = v.requestVideoFrameCallback(() => {
            if (cancelled) return;
            // Preserve last valid frame across loop seams / seeks (never upload uninitialized frames)
            if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
              texture.needsUpdate = true;
              invalidate();
            }
            pumpVideoFrames();
          });
        }
      };

      if (hasRvfc) {
        pumpVideoFrames();
      } else {
        fallbackTimer = window.setInterval(() => {
          if (
            active &&
            !videoDisabled &&
            quality !== 'low' &&
            isPageVisible() &&
            !video.paused &&
            video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
            video.videoWidth > 0
          ) {
            texture.needsUpdate = true;
            invalidate();
          }
        }, 1000 / 24);
      }

      syncPlayback();
      document.addEventListener('visibilitychange', syncPlayback);

      return () => {
        cancelled = true;
        document.removeEventListener('visibilitychange', syncPlayback);
        video.removeEventListener('error', onError);
        video.removeEventListener('waiting', onWaiting);
        video.removeEventListener('stalled', onStalled);
        video.removeEventListener('seeking', onSeeking);
        video.removeEventListener('seeked', onSeeked);
        video.removeEventListener('ended', onEnded);
        if (
          rvfcId !== null &&
          typeof (
            video as HTMLVideoElement & {
              cancelVideoFrameCallback?: (id: number) => void;
            }
          ).cancelVideoFrameCallback === 'function'
        ) {
          (
            video as HTMLVideoElement & {
              cancelVideoFrameCallback: (id: number) => void;
            }
          ).cancelVideoFrameCallback(rvfcId);
        }
        if (fallbackTimer !== null) {
          window.clearInterval(fallbackTimer);
        }
        video.pause();
      };
    }

    const canvasBundle = canvasBundleRef.current;
    if (!canvasBundle) return;

    const { canvas, ctx, texture } = canvasBundle;
    mediaSourceRef.current = canvas;
    if (!ctx) return;

    const startTime = performance.now();
    drawCinematicFrame(ctx, 0, particles);
    texture.needsUpdate = true;
    invalidate();

    if (!active || videoDisabled || quality === 'low') {
      return;
    }

    let timerId: number | null = null;

    const tick = () => {
      if (!isPageVisible()) return;
      const elapsed = (performance.now() - startTime) / 1000;
      drawCinematicFrame(ctx, elapsed, particles);
      texture.needsUpdate = true;
      invalidate();
    };

    const startLoop = () => {
      if (timerId !== null) return;
      timerId = window.setInterval(tick, 1000 / 24);
    };

    const stopLoop = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };

    const onVisibility = () => {
      if (isPageVisible()) {
        tick();
        startLoop();
      } else {
        stopLoop();
      }
    };

    if (isPageVisible()) {
      startLoop();
    }
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active, invalidate, quality, useVideo, videoDisabled]);

  return { mediaSourceRef };
}

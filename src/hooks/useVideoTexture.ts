import { useEffect, useRef, useState, type RefObject } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  MEDIA_MANIFEST,
  VIDEO_SRC,
  VIDEO_SRC_LOW,
} from '@/config/media.config';
import { logDebugEvent } from '@/lib/debugInstrumentation';
import { getNetworkHints } from '@/lib/initialQuality';
import { getIntroProgress, subscribeIntroProgress } from '@/lib/introProgress';
import { onS1Complete } from '@/lib/loadManager';
import { useBookingStore, type QualityTier } from '@/store/useBookingStore';

const CANVAS_WIDTH = 1024;
const CANVAS_HEIGHT = 428; // ~2.39:1 widescreen aspect
const CROSSFADE_DURATION_MS = 600;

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

  const flareHalf = Math.round(h * 0.11);
  const flareY = h * (0.5 + 0.05 * Math.sin(t * 0.31));
  const flare = ctx.createLinearGradient(0, flareY - flareHalf, 0, flareY + flareHalf);
  flare.addColorStop(0, 'rgba(220, 216, 210, 0)');
  flare.addColorStop(0.5, 'rgba(232, 226, 218, 0.14)');
  flare.addColorStop(1, 'rgba(220, 216, 210, 0)');
  ctx.fillStyle = flare;
  ctx.fillRect(0, flareY - flareHalf, w, flareHalf * 2);

  const grainOffset = Math.floor(t * 12) * 0.073;
  for (let i = 0; i < visuals.grain.length; i++) {
    const g = visuals.grain[i];
    const gx = (((g.x + grainOffset * (i % 3 === 0 ? 1 : -1)) % 1) + 1) % 1 * w;
    const gy = (((g.y + grainOffset * 0.5) % 1) + 1) % 1 * h;
    ctx.fillStyle = `rgba(225, 222, 216, ${g.alpha})`;
    ctx.fillRect(gx, gy, g.size, g.size);
  }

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

function selectVideoSource(quality: QualityTier): {
  src: string | null;
  deferUntilHall: boolean;
} {
  const net = getNetworkHints();
  if (net.saveData || net.effectiveType === '2g' || net.effectiveType === 'slow-2g') {
    return { src: null, deferUntilHall: true };
  }
  const preferLow = quality === 'low' || net.effectiveType === '3g';
  if (preferLow) {
    return {
      src: MEDIA_MANIFEST.hasLowVideo ? VIDEO_SRC_LOW : null,
      deferUntilHall: true,
    };
  }
  if (MEDIA_MANIFEST.hasDesktopVideo) {
    return { src: VIDEO_SRC, deferUntilHall: false };
  }
  if (MEDIA_MANIFEST.hasLowVideo) {
    return { src: VIDEO_SRC_LOW, deferUntilHall: false };
  }
  return { src: null, deferUntilHall: false };
}

export function useVideoTexture({
  materialRef,
  hasVideoFile,
  quality,
  active,
  muted = true,
  videoDisabled = false,
}: UseVideoTextureOptions) {
  const invalidate = useThree((s) => s.invalidate);
  const appState = useBookingStore((s) => s.appState);
  const viewMode = useBookingStore((s) => s.viewMode);

  const [s1Ready, setS1Ready] = useState(false);
  const [doorsDecodeReached, setDoorsDecodeReached] = useState(
    () => getIntroProgress() >= 0.6,
  );
  const [videoFailed, setVideoFailed] = useState(false);

  const mediaSourceRef = useRef<HTMLVideoElement | HTMLCanvasElement | null>(
    null,
  );
  const particlesRef = useRef<FrameVisuals | null>(null);
  const canvasBundleRef = useRef<CanvasBundle | null>(null);
  const videoBundleRef = useRef<VideoBundle | null>(null);
  const crossfadeStartedRef = useRef<boolean>(false);

  useEffect(() => {
    return onS1Complete(() => {
      setS1Ready(true);
    });
  }, []);

  useEffect(() => {
    if (appState !== 'DOORS') return;
    const sync = (p: number) => {
      if (p >= 0.6) {
        setDoorsDecodeReached(true);
      }
    };
    sync(getIntroProgress());
    return subscribeIntroProgress(sync);
  }, [appState]);

  const hallReached =
    appState === 'LOBBY' || appState === 'MAP' || appState === 'SEAT_POV';
  const decodeAllowed =
    viewMode === '3d' &&
    !videoDisabled &&
    appState !== 'LEADER' &&
    appState !== 'PASS' &&
    (hallReached || (appState === 'DOORS' && doorsDecodeReached));

  const chosen =
    hasVideoFile && !videoDisabled && !videoFailed && s1Ready
      ? selectVideoSource(quality)
      : { src: null, deferUntilHall: false };
  const videoSrcToLoad =
    chosen.src && (!chosen.deferUntilHall || hallReached) ? chosen.src : null;
  const usingVideo = Boolean(videoSrcToLoad);

  // Always keep procedural CanvasTexture bound to `mat.map` so screen never pops blank
  // and video cross-fades cleanly via Screen.tsx `uVideoMap` / `uVideoMix`.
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
    if (materialRef.current) {
      materialRef.current.map = texture;
      materialRef.current.needsUpdate = true;
      invalidate();
    }

    return () => {
      texture.dispose();
      canvasBundleRef.current = null;
    };
  }, [invalidate, materialRef]);

  // Create & prefetch `<video fetchpriority="low">` ONLY after S1 completes (A4.4)
  useEffect(() => {
    if (!videoSrcToLoad) {
      videoBundleRef.current = null;
      crossfadeStartedRef.current = false;
      const mat = materialRef.current;
      if (mat?.userData.videoMixUniform) {
        (mat.userData.videoMixUniform as { value: number }).value = 0;
      }
      return;
    }

    const video = document.createElement('video');
    video.src = videoSrcToLoad;
    video.muted = muted;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.setAttribute('fetchpriority', 'low');

    const texture = new THREE.VideoTexture(video);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;

    videoBundleRef.current = { video, texture };
    crossfadeStartedRef.current = false;
    const mat = materialRef.current;
    if (mat?.userData.videoMapUniform) {
      (mat.userData.videoMapUniform as { value: THREE.Texture | null }).value =
        texture;
    }

    return () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
      texture.dispose();
      videoBundleRef.current = null;
      crossfadeStartedRef.current = false;
      if (mat?.userData.videoMapUniform) {
        (mat.userData.videoMapUniform as { value: THREE.Texture | null }).value =
          null;
      }
      if (mat?.userData.videoMixUniform) {
        (mat.userData.videoMixUniform as { value: number }).value = 0;
      }
    };
    // `muted` synced independently below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [materialRef, videoSrcToLoad]);

  // Sync muted state without recreating VideoTexture
  useEffect(() => {
    if (videoBundleRef.current) {
      videoBundleRef.current.video.muted = muted;
    }
  }, [muted]);

  // Drive playback, 0.6 s smooth cross-fade on video readiness, and procedural fallback
  useEffect(() => {
    if (!particlesRef.current) {
      particlesRef.current = createParticles();
    }
    const particles = particlesRef.current;

    const isPageVisible = () =>
      typeof document === 'undefined' || !document.hidden;

    const cleanups: Array<() => void> = [];

    const videoBundle = videoBundleRef.current;
    if (usingVideo && videoBundle) {
      const { video, texture } = videoBundle;
      mediaSourceRef.current = video;

      let rvfcId: number | null = null;
      let fallbackTimer: number | null = null;
      let fadeRaf = 0;
      let cancelled = false;

      const startCrossfade = () => {
        if (crossfadeStartedRef.current || cancelled) return;
        crossfadeStartedRef.current = true;
        const mixUniform = materialRef.current?.userData.videoMixUniform as
          | { value: number }
          | undefined;
        if (!mixUniform) return;

        const fadeStart = performance.now();
        const stepFade = (now: number) => {
          if (cancelled) return;
          const u = Math.min(1, (now - fadeStart) / CROSSFADE_DURATION_MS);
          mixUniform.value = u * u * (3 - 2 * u);
          invalidate();
          if (u < 1) {
            fadeRaf = window.requestAnimationFrame(stepFade);
          }
        };
        fadeRaf = window.requestAnimationFrame(stepFade);
      };

      const onError = () => {
        logDebugEvent('video-error', 'fallback-to-canvas');
        if (!cancelled) {
          setVideoFailed(true);
        }
      };
      const onWaiting = () => logDebugEvent('video', 'waiting');
      const onStalled = () => logDebugEvent('video', 'stalled');
      const onSeeking = () => logDebugEvent('video', 'seeking');
      const onSeeked = () => logDebugEvent('video', 'seeked');
      const onEnded = () => logDebugEvent('video', 'ended');
      const onCanPlay = () => {
        if (video.videoWidth > 0 && decodeAllowed) {
          startCrossfade();
        }
      };

      video.addEventListener('error', onError);
      video.addEventListener('waiting', onWaiting);
      video.addEventListener('stalled', onStalled);
      video.addEventListener('seeking', onSeeking);
      video.addEventListener('seeked', onSeeked);
      video.addEventListener('ended', onEnded);
      video.addEventListener('canplay', onCanPlay);

      const syncPlayback = () => {
        const shouldPlay =
          decodeAllowed && quality !== 'low' && isPageVisible();
        if (shouldPlay) {
          void video
            .play()
            .then(() => {
              if (
                video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
                video.videoWidth > 0
              ) {
                startCrossfade();
              }
            })
            .catch(() => {
              // Autoplay blocked silently; procedural canvas covers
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
        const v = video as HTMLVideoElement & {
          requestVideoFrameCallback: (cb: () => void) => number;
        };
        rvfcId = v.requestVideoFrameCallback(() => {
          if (cancelled) return;
          if (
            video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
            video.videoWidth > 0
          ) {
            texture.needsUpdate = true;
            if (decodeAllowed) startCrossfade();
            invalidate();
          }
          pumpVideoFrames();
        });
      };

      if (hasRvfc) {
        pumpVideoFrames();
      } else {
        fallbackTimer = window.setInterval(() => {
          if (
            decodeAllowed &&
            quality !== 'low' &&
            isPageVisible() &&
            !video.paused &&
            video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
            video.videoWidth > 0
          ) {
            texture.needsUpdate = true;
            startCrossfade();
            invalidate();
          }
        }, 1000 / 24);
      }

      syncPlayback();
      document.addEventListener('visibilitychange', syncPlayback);

      cleanups.push(() => {
        cancelled = true;
        window.cancelAnimationFrame(fadeRaf);
        document.removeEventListener('visibilitychange', syncPlayback);
        video.removeEventListener('error', onError);
        video.removeEventListener('waiting', onWaiting);
        video.removeEventListener('stalled', onStalled);
        video.removeEventListener('seeking', onSeeking);
        video.removeEventListener('seeked', onSeeked);
        video.removeEventListener('ended', onEnded);
        video.removeEventListener('canplay', onCanPlay);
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
      });
    }

    // Keep procedural Canvas projection alive until video crossfade finishes
    const canvasBundle = canvasBundleRef.current;
    if (canvasBundle) {
      const { canvas, ctx, texture } = canvasBundle;
      if (!usingVideo) {
        mediaSourceRef.current = canvas;
      }
      if (ctx) {
        const startTime = performance.now();
        drawCinematicFrame(ctx, 0, particles);
        texture.needsUpdate = true;
        if (appState !== 'LEADER') {
          invalidate();
        }

        const shouldAnimateCanvas =
          (active || (appState === 'DOORS' && doorsDecodeReached)) &&
          !videoDisabled &&
          quality !== 'low';

        if (shouldAnimateCanvas) {
          let timerId: number | null = null;
          const tick = () => {
            if (!isPageVisible()) return;
            const mixVal =
              (
                materialRef.current?.userData.videoMixUniform as
                  | { value: number }
                  | undefined
              )?.value ?? 0;
            if (mixVal >= 0.99) return;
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
          if (isPageVisible()) startLoop();
          document.addEventListener('visibilitychange', onVisibility);
          cleanups.push(() => {
            stopLoop();
            document.removeEventListener('visibilitychange', onVisibility);
          });
        }
      }
    }

    return () => {
      for (const fn of cleanups) fn();
    };
  }, [
    active,
    appState,
    decodeAllowed,
    doorsDecodeReached,
    invalidate,
    materialRef,
    quality,
    usingVideo,
    videoDisabled,
  ]);

  return { mediaSourceRef };
}

import { getDebugFlags } from './debugFlags';

export type RendererMemoryStats = {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
};

export type PerfRecordResult = {
  avgFps: number;
  p95FrameMs: number;
  p99FrameMs: number;
  worstFrameMs: number;
  droppedFramePct: number;
  longTasks: number;
  rendererInfo: RendererMemoryStats;
  usedJSHeapSize: number | null;
};

export type FlashBufferEntry = {
  t: number;
  kind: 'frame' | 'event';
  luminance?: number;
  event?: string;
  detail?: string;
};

export type FlashIncident = {
  timestamp: number;
  peakLuminance: number;
  spikeDelta: number;
  dropDelta: number;
  entries: FlashBufferEntry[];
};

type PerfDebugApi = {
  record: (seconds?: number) => Promise<PerfRecordResult>;
};

type FlashDebugApi = {
  getBuffer: () => FlashBufferEntry[];
  lastIncident: FlashIncident | null;
  incidentCount: number;
  nonFiniteWarnings: number;
  logEvent: (event: string, detail?: string) => void;
  reset: () => void;
};

declare global {
  interface Window {
    __perf?: PerfDebugApi;
    __flash?: FlashDebugApi;
  }
}

const BUFFER_WINDOW_MS = 3000;
const SPIKE_THRESHOLD = 0.35;
const RECOVERY_DROP = 0.25;
const FLASH_WINDOW_MS = 500;

let rendererProvider: () => RendererMemoryStats = () => ({
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,
});

const buffer: FlashBufferEntry[] = [];
let sampleCanvas2d: HTMLCanvasElement | null = null;
let sampleCtx2d: CanvasRenderingContext2D | null = null;
let prevLum1 = 0;
let prevLum2 = 0;
let lumCount = 0;
let pendingSpike: { peakLum: number; baseLum: number; peakT: number } | null = null;
let lastIncident: FlashIncident | null = null;
let incidentCount = 0;
let nonFiniteWarnings = 0;
let installed = false;

function pruneBuffer(now: number): void {
  const cutoff = now - BUFFER_WINDOW_MS;
  while (buffer.length > 0 && buffer[0].t < cutoff) {
    buffer.shift();
  }
}

function pushEntry(entry: FlashBufferEntry): void {
  buffer.push(entry);
  pruneBuffer(entry.t);
}

/**
 * Samples an 8x8 downscaled copy of the WebGL canvas after a rendered frame
 * and flags white-flash incidents (luminance rise > 35% in <=2 frames followed
 * by a drop within 500ms). Active ONLY when `?debug=1`.
 */
export function sampleFlashCanvas(canvas: HTMLCanvasElement): void {
  if (!installed || !getDebugFlags().debug) return;

  if (!sampleCanvas2d) {
    sampleCanvas2d = document.createElement('canvas');
    sampleCanvas2d.width = 8;
    sampleCanvas2d.height = 8;
    sampleCtx2d = sampleCanvas2d.getContext('2d', { willReadFrequently: true });
  }
  const ctx = sampleCtx2d;
  if (!ctx || canvas.width === 0 || canvas.height === 0) return;

  try {
    ctx.drawImage(canvas, 0, 0, 8, 8);
    const data = ctx.getImageData(0, 0, 8, 8).data;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      // Relative luminance normalized to 0..1
      sum +=
        (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    }
    const lum = sum / 64;
    const now = performance.now();
    pushEntry({ t: Number(now.toFixed(2)), kind: 'frame', luminance: Number(lum.toFixed(4)) });

    if (lumCount >= 2) {
      const recentMin = Math.min(prevLum1, prevLum2);
      const rise = lum - recentMin;

      if (rise > SPIKE_THRESHOLD) {
        if (!pendingSpike || lum >= pendingSpike.peakLum) {
          pendingSpike = {
            peakLum: lum,
            baseLum: recentMin,
            peakT: now,
          };
        }
      } else if (pendingSpike) {
        if (now - pendingSpike.peakT > FLASH_WINDOW_MS) {
          pendingSpike = null;
        } else if (pendingSpike.peakLum - lum >= RECOVERY_DROP || lum <= pendingSpike.baseLum + 0.1) {
          const snapshot = buffer.slice();
          lastIncident = {
            timestamp: now,
            peakLuminance: Number(pendingSpike.peakLum.toFixed(4)),
            spikeDelta: Number((pendingSpike.peakLum - pendingSpike.baseLum).toFixed(4)),
            dropDelta: Number((pendingSpike.peakLum - lum).toFixed(4)),
            entries: snapshot,
          };
          incidentCount += 1;
          pendingSpike = null;
          console.warn(
            `[__flash] White-flash incident #${incidentCount} detected (peak=${lastIncident.peakLuminance}, spike=+${lastIncident.spikeDelta})`,
          );
          if (typeof console.table === 'function') {
            console.table(snapshot.slice(-30));
          }
        }
      }
    }

    prevLum2 = prevLum1;
    prevLum1 = lum;
    lumCount += 1;
  } catch {
    // Ignore transient context loss read errors
  }
}

export function logDebugEvent(event: string, detail?: string): void {
  if (!installed || !getDebugFlags().debug) return;
  if (event === 'non-finite') {
    nonFiniteWarnings += 1;
  }
  pushEntry({
    t: Number(performance.now().toFixed(2)),
    kind: 'event',
    event,
    ...(detail !== undefined ? { detail } : {}),
  });
}

export function registerRendererStatsProvider(
  provider: () => RendererMemoryStats,
): () => void {
  rendererProvider = provider;
  return () => {
    rendererProvider = () => ({
      drawCalls: 0,
      triangles: 0,
      geometries: 0,
      textures: 0,
    });
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(sorted.length * p) - 1),
  );
  return sorted[idx];
}

/**
 * Installs `window.__perf` and `window.__flash` strictly when `?debug=1`.
 */
export function ensureDebugInstrumentation(): () => void {
  if (typeof window === 'undefined' || !getDebugFlags().debug) {
    return () => {};
  }

  installed = true;

  const perfApi: PerfDebugApi = {
    record(seconds = 5): Promise<PerfRecordResult> {
      const durationMs = Math.max(250, seconds * 1000);
      return new Promise((resolve) => {
        const deltas: number[] = [];
        let longTasks = 0;
        let observer: PerformanceObserver | null = null;

        try {
          if (
            typeof PerformanceObserver !== 'undefined' &&
            PerformanceObserver.supportedEntryTypes?.includes('longtask')
          ) {
            observer = new PerformanceObserver((list) => {
              longTasks += list.getEntries().length;
            });
            observer.observe({ entryTypes: ['longtask'] });
          }
        } catch {
          observer = null;
        }

        const t0 = performance.now();
        let lastT = t0;
        let rafId = 0;

        const step = (now: number) => {
          const dt = now - lastT;
          lastT = now;
          if (deltas.length > 0 || dt > 0) {
            deltas.push(dt);
          }

          if (now - t0 >= durationMs) {
            observer?.disconnect();
            const valid = deltas.slice(1); // skip first warm frame delta
            const totalMs = valid.reduce((a, b) => a + b, 0);
            const avgMs = valid.length > 0 ? totalMs / valid.length : 16.67;
            const sorted = [...valid].sort((a, b) => a - b);
            const droppedCount = valid.filter((d) => d > 22).length;
            const perfMem = (
              performance as Performance & {
                memory?: { usedJSHeapSize?: number };
              }
            ).memory;

            resolve({
              avgFps: Number((1000 / Math.max(avgMs, 0.1)).toFixed(1)),
              p95FrameMs: Number(percentile(sorted, 0.95).toFixed(2)),
              p99FrameMs: Number(percentile(sorted, 0.99).toFixed(2)),
              worstFrameMs: Number(
                (sorted[sorted.length - 1] ?? 0).toFixed(2),
              ),
              droppedFramePct: Number(
                (valid.length > 0 ? (droppedCount / valid.length) * 100 : 0).toFixed(2),
              ),
              longTasks,
              rendererInfo: rendererProvider(),
              usedJSHeapSize:
                typeof perfMem?.usedJSHeapSize === 'number'
                  ? perfMem.usedJSHeapSize
                  : null,
            });
            return;
          }
          rafId = window.requestAnimationFrame(step);
        };

        rafId = window.requestAnimationFrame(step);
        // Safety cleanup isn't needed since Promise resolves at durationMs, keep ref typed cleanly
        void rafId;
      });
    },
  };

  const flashApi: FlashDebugApi = {
    getBuffer: () => buffer.slice(),
    get lastIncident() {
      return lastIncident;
    },
    get incidentCount() {
      return incidentCount;
    },
    get nonFiniteWarnings() {
      return nonFiniteWarnings;
    },
    logEvent(event: string, detail?: string) {
      logDebugEvent(event, detail);
    },
    reset() {
      buffer.length = 0;
      prevLum1 = 0;
      prevLum2 = 0;
      lumCount = 0;
      pendingSpike = null;
      lastIncident = null;
      incidentCount = 0;
      nonFiniteWarnings = 0;
    },
  };

  window.__perf = perfApi;
  window.__flash = flashApi;

  return () => {
    installed = false;
    if (window.__perf === perfApi) {
      delete window.__perf;
    }
    if (window.__flash === flashApi) {
      delete window.__flash;
    }
  };
}

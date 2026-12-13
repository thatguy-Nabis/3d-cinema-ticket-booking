import { useBookingStore } from '@/store/useBookingStore';
import { jobScheduler } from './jobScheduler';

export type LoadStageName = 'S0' | 'S1' | 'S2' | 'S3' | 'S4';
export type LoadStageState = 'pending' | 'running' | 'done';

export const STAGE_WEIGHTS: Record<LoadStageName, number> = {
  S0: 0,
  S1: 0.25,
  S2: 0.25,
  S3: 0.35,
  S4: 0.15,
};

type StageRecord = {
  status: LoadStageState;
  fraction: number; // 0..1
};

export type LoadSnapshot = {
  progress: number; // 0..1
  stages: Record<LoadStageName, LoadStageState>;
  s1Complete: boolean;
  sceneMountAllowed: boolean;
  sceneReady: boolean;
};

type ProgressListener = (snapshot: LoadSnapshot) => void;
type IdleListener = () => void;

const stageState: Record<LoadStageName, StageRecord> = {
  S0: { status: 'done', fraction: 1 },
  S1: { status: 'pending', fraction: 0 },
  S2: { status: 'pending', fraction: 0 },
  S3: { status: 'pending', fraction: 0 },
  S4: { status: 'pending', fraction: 0 },
};

let currentProgress = 0;
let started = false;
let s1Complete = false;
let sceneMountAllowed = false;
let lastAssetsMode = 'pending';

const timings: Record<string, number> = {};
const listeners = new Set<ProgressListener>();
const s1Listeners = new Set<IdleListener>();
const sceneMountListeners = new Set<IdleListener>();

let emitTimer: number | null = null;
let lastEmitMs = 0;
const EMIT_MIN_INTERVAL_MS = 100; // <= 10 Hz push to UI

function computeWeightedProgress(): number {
  let sum = 0;
  for (const name of ['S1', 'S2', 'S3', 'S4'] as const) {
    sum += STAGE_WEIGHTS[name] * stageState[name].fraction;
  }
  return Math.max(0, Math.min(1, sum));
}

export function getLoadSnapshot(): LoadSnapshot {
  return {
    progress: currentProgress,
    stages: {
      S0: stageState.S0.status,
      S1: stageState.S1.status,
      S2: stageState.S2.status,
      S3: stageState.S3.status,
      S4: stageState.S4.status,
    },
    s1Complete,
    sceneMountAllowed,
    sceneReady: stageState.S4.status === 'done',
  };
}

function flushEmit(): void {
  if (emitTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(emitTimer);
    emitTimer = null;
  }
  lastEmitMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const snap = getLoadSnapshot();
  for (const listener of listeners) {
    listener(snap);
  }
}

function scheduleEmit(forceImmediate = false): void {
  if (forceImmediate || currentProgress >= 1) {
    flushEmit();
    return;
  }
  if (typeof window === 'undefined') {
    flushEmit();
    return;
  }
  const now = performance.now();
  const elapsed = now - lastEmitMs;
  if (elapsed >= EMIT_MIN_INTERVAL_MS && emitTimer === null) {
    flushEmit();
  } else if (emitTimer === null) {
    emitTimer = window.setTimeout(
      flushEmit,
      Math.max(16, EMIT_MIN_INTERVAL_MS - elapsed),
    );
  }
}

function setStageProgress(
  stage: LoadStageName,
  fraction: number,
  status: LoadStageState,
): void {
  const clamped = Math.max(stageState[stage].fraction, Math.min(1, fraction));
  stageState[stage] = {
    status: stageState[stage].status === 'done' ? 'done' : status,
    fraction: clamped,
  };
  const next = computeWeightedProgress();
  if (next > currentProgress) {
    currentProgress = next;
  }
  scheduleEmit(status === 'done' && stage === 'S4');
}

export function subscribeLoadManager(listener: ProgressListener): () => void {
  listeners.add(listener);
  listener(getLoadSnapshot());
  return () => {
    listeners.delete(listener);
  };
}

export function getLoadProgress(): number {
  return currentProgress;
}

export function isS1Complete(): boolean {
  return s1Complete;
}

export function isSceneMountAllowed(): boolean {
  return sceneMountAllowed;
}

export function onS1Complete(cb: IdleListener): () => void {
  if (s1Complete) {
    cb();
    return () => {};
  }
  s1Listeners.add(cb);
  return () => {
    s1Listeners.delete(cb);
  };
}

export function onSceneMountAllowed(cb: IdleListener): () => void {
  if (sceneMountAllowed) {
    cb();
    return () => {};
  }
  sceneMountListeners.add(cb);
  return () => {
    sceneMountListeners.delete(cb);
  };
}

function runInIdle(fn: () => void): void {
  if (typeof globalThis === 'undefined') {
    fn();
    return;
  }
  const g = globalThis as typeof globalThis & {
    scheduler?: { postTask?: (cb: () => void, opts?: { priority: string }) => void };
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof g.scheduler?.postTask === 'function') {
    g.scheduler.postTask(fn, { priority: 'background' });
    return;
  }
  if (typeof g.requestIdleCallback === 'function') {
    g.requestIdleCallback(fn, { timeout: 150 });
    return;
  }
  setTimeout(fn, 0);
}

async function executeS1ToS2Pipeline(): Promise<void> {
  if (typeof window === 'undefined') return;

  timings.s1Start = performance.now();
  setStageProgress('S1', 0.05, 'running');

  // Strict A3 prefetch order (10 granular slices yield cleanly between chunks under 4x CPU):
  const steps: Array<() => Promise<unknown>> = [
    () => import('three'),
    () => import('@react-three/fiber'),
    () => import('@/components/scene/Scene'),
    () => import('gsap'),
    () => import('motion/react'),
    () =>
      Promise.all([
        import('@/components/ui/TopBar'),
        import('@/components/ui/LobbyHero'),
        import('@/components/ui/CartBar'),
        import('@/components/ui/PovHud'),
        import('@/components/ui/IntroDoorsOverlay'),
        import('@/components/ui/ReelTransition'),
      ]),
    () => import('@/components/scene/ScenePostprocessing'),
    () => import('@/components/ui/SeatChart2D'),
    () => import('@/components/ui/CheckoutPanel'),
    () => import('@/components/ui/TicketPass'),
  ];

  for (let i = 0; i < steps.length; i++) {
    await jobScheduler.schedule(async () => {
      await steps[i]();
      setStageProgress('S1', (i + 1) / steps.length, 'running');
    });
  }

  setStageProgress('S1', 1, 'done');
  s1Complete = true;
  timings.s1End = performance.now();
  for (const cb of s1Listeners) {
    cb();
  }
  s1Listeners.clear();

  // S2: Procedural textures & heavy geometries (Web Worker OffscreenCanvas or <= 4 ms slices)
  timings.s2Start = performance.now();
  setStageProgress('S2', 0.05, 'running');

  const cacheMod = await import('./sceneAssetsCache');
  await cacheMod.buildAllSceneAssets((fraction) => {
    setStageProgress('S2', fraction, 'running');
  });
  lastAssetsMode = cacheMod.getAssetsBuildMode();
  setStageProgress('S2', 1, 'done');
  timings.s2End = performance.now();

  // S3 begins: permit hidden <DynamicScene> mount behind leader
  timings.s3Start = performance.now();
  setStageProgress('S3', 0.05, 'running');
  sceneMountAllowed = true;
  for (const cb of sceneMountListeners) {
    cb();
  }
  sceneMountListeners.clear();
}

/**
 * Called by IntroLeader right after first paint + 2 rAF so S1/S2 never block
 * initial FCP/countdown start.
 */
export function notifyLeaderPainted(): void {
  if (started) return;
  started = true;
  timings.leaderPainted =
    typeof performance !== 'undefined' ? performance.now() : 0;

  // After leader's first paint + 2 rAF, kick off S1 in background/idle
  const kick = () => {
    runInIdle(() => {
      void executeS1ToS2Pipeline();
    });
  };
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(kick);
    });
  } else {
    kick();
  }
}

/**
 * Used when ?intro=0 skips the leader immediately.
 */
export function startImmediateLoadPipeline(): void {
  if (started) return;
  started = true;
  sceneMountAllowed = true;
  void executeS1ToS2Pipeline();
}

/**
 * Used by Scene.tsx S3 texture upload & compileAsync progress.
 */
export function updateS3Progress(fraction: number): void {
  setStageProgress('S3', fraction, fraction >= 1 ? 'done' : 'running');
  if (fraction >= 1 && timings.s3End === undefined && typeof performance !== 'undefined') {
    timings.s3End = performance.now();
  }
}

/**
 * Used by Scene.tsx S4 warm-up renders & reel asset prebuild.
 */
export function updateS4Progress(fraction: number): void {
  if (timings.s4Start === undefined && typeof performance !== 'undefined') {
    timings.s4Start = performance.now();
  }
  const done = fraction >= 1;
  setStageProgress('S4', fraction, done ? 'done' : 'running');
  if (done) {
    if (typeof performance !== 'undefined') {
      timings.s4End = performance.now();
    }
    useBookingStore.getState().setSceneReady(true);
  }
}

export function attachLoadManagerDebugApi(): () => void {
  if (typeof window === 'undefined') return () => {};
  const api = {
    getProgress: () => getLoadProgress(),
    getStageStatus: () => getLoadSnapshot().stages,
    getAssetsBuildMode: () => lastAssetsMode,
    isS1Complete: () => s1Complete,
    getTimings: () => ({ ...timings }),
  };
  (
    window as Window & { __loadManager?: typeof api }
  ).__loadManager = api;
  return () => {
    const w = window as Window & { __loadManager?: typeof api };
    if (w.__loadManager === api) {
      delete w.__loadManager;
    }
  };
}

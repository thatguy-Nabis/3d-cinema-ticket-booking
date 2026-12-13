import { INTRO } from '@/config/intro.config';
import { useBookingStore } from '@/store/useBookingStore';
import { waitForPaintedFrame } from './curtainController';
import { logDebugEvent } from './debugInstrumentation';
import { jobScheduler } from './jobScheduler';
import { reelTimeline, type ReelTimelineState } from './reelTimeline';

export type ReelCanvasBridge = {
  renderAtTime: (t: number) => {
    state: ReelTimelineState;
    drawMs: number;
  } | null;
  setCanvasOpacity: (opacity: number) => void;
  dispose: () => void;
};

let canvasBridge: ReelCanvasBridge | null = null;
let leaderElement: HTMLElement | null = null;

let transitionActive = false;
let doorsFirstFramePainted = false;
let doorsPrepareStarted = false;
let overlayOpacityBeforePainted = false;
let currentTimeSec = 0;

let activeRafId = 0;
let activeCancelLoop: (() => void) | null = null;

let drawMsTotal = 0;
let drawMsMax = 0;
let drawMsCount = 0;
let lastStateSnapshot: ReelTimelineState | null = null;

export function registerReelCanvasBridge(bridge: ReelCanvasBridge | null): void {
  canvasBridge = bridge;
}

export function registerLeaderElement(el: HTMLElement | null): void {
  leaderElement = el;
}

export function getReelCurrentTime(): number {
  return currentTimeSec;
}

export function isDoorsFirstFramePainted(): boolean {
  return doorsFirstFramePainted;
}

export function getReelDebugStats() {
  return {
    k: lastStateSnapshot?.targetFrameIndex ?? INTRO.reel.frameCount,
    omegaEff: Number((lastStateSnapshot?.omegaEff ?? INTRO.reel.omegaMax).toFixed(4)),
    sTotal: Number((lastStateSnapshot?.sTotal ?? 0).toFixed(2)),
    sF: Number((lastStateSnapshot?.sF ?? 0).toFixed(2)),
    avgDrawMs:
      drawMsCount > 0 ? Number((drawMsTotal / drawMsCount).toFixed(3)) : 0,
    maxDrawMs: Number(drawMsMax.toFixed(3)),
    drawSampleCount: drawMsCount,
    overlayOpacityBeforePainted,
  };
}

function recordDrawStats(drawMs: number, state: ReelTimelineState): void {
  drawMsTotal += drawMs;
  if (drawMs > drawMsMax) drawMsMax = drawMs;
  drawMsCount += 1;
  lastStateSnapshot = state;
  if (state.overlayOpacity < 0.999 && !doorsFirstFramePainted) {
    overlayOpacityBeforePainted = true;
  }
}

async function prepareDoorsUnderOverlay(signal?: AbortSignal): Promise<void> {
  if (doorsPrepareStarted) return;
  doorsPrepareStarted = true;
  logDebugEvent('reel-step', 'prepare-doors-start');

  const store = useBookingStore.getState();
  if (store.appState === 'LEADER') {
    store.beginDoors();
  }

  await waitForPaintedFrame(2, signal);
  if (signal?.aborted) return;

  doorsFirstFramePainted = true;
  logDebugEvent('reel-step', 'doors-first-frame-painted');
}

/**
 * Debug helper (`window.__introDebug.setTransitionTime(t)`):
 * Deterministically stops any running playback and renders exact transition time `t`.
 */
export function scrubReelTransitionTime(t: number): void {
  activeCancelLoop?.();
  transitionActive = false;

  const cfg = INTRO.reel;
  const tTotal =
    cfg.leaderDissolve +
    cfg.spinUp +
    cfg.steady +
    cfg.settle +
    cfg.pushIn +
    cfg.minHold +
    cfg.crossFade;
  const clampedT = Math.max(0, Math.min(tTotal, t));
  currentTimeSec = clampedT;

  const store = useBookingStore.getState();
  if (!store.reelMounted) {
    store.setReelMounted(true);
  }

  const width = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const height = typeof window !== 'undefined' ? window.innerHeight : 720;
  const previewState = reelTimeline(clampedT, { width, height });
  lastStateSnapshot = previewState;

  if (leaderElement) {
    leaderElement.style.opacity = String(previewState.leaderOpacity);
    leaderElement.style.pointerEvents =
      previewState.leaderOpacity > 0.05 ? 'auto' : 'none';
  }

  const tSettleStart = cfg.leaderDissolve + cfg.spinUp + cfg.steady;
  if (clampedT >= tSettleStart && store.appState === 'LEADER') {
    void prepareDoorsUnderOverlay();
  }

  const renderResult = canvasBridge?.renderAtTime(clampedT);
  if (renderResult) {
    recordDrawStats(renderResult.drawMs, renderResult.state);
    canvasBridge?.setCanvasOpacity(renderResult.state.overlayOpacity);
  } else {
    canvasBridge?.setCanvasOpacity(previewState.overlayOpacity);
  }
}

/**
 * Runs the procedural time-based film reel transition from Enter click until the
 * 3D door scene is fully revealed and cross-faded in. Unskippable, visibility-aware,
 * and gated on `doorsFirstFramePainted === true`.
 */
export function startReelTransition(signal: AbortSignal): Promise<void> {
  if (transitionActive) {
    return Promise.resolve();
  }
  transitionActive = true;
  doorsFirstFramePainted = false;
  doorsPrepareStarted = false;
  overlayOpacityBeforePainted = false;
  currentTimeSec = 0;
  drawMsTotal = 0;
  drawMsMax = 0;
  drawMsCount = 0;

  const cfg = INTRO.reel;
  const tSettleStart = cfg.leaderDissolve + cfg.spinUp + cfg.steady;
  const tPushInEnd = tSettleStart + cfg.settle + cfg.pushIn;
  const tHoldEnd = tPushInEnd + cfg.minHold;
  const tEnd = tHoldEnd + cfg.crossFade;

  return new Promise((resolve) => {
    let settled = false;
    let leaderUnmounted = false;
    let pausedByVisibility =
      typeof document !== 'undefined' ? document.hidden : false;
    let lastFrameTs = performance.now();
    let elapsedSec = 0;
    let holdWaitSec = 0;
    let lastHoldFrameDrawn = false;

    const cleanup = () => {
      if (activeRafId) {
        window.cancelAnimationFrame(activeRafId);
        activeRafId = 0;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      signal.removeEventListener('abort', onAbort);
      activeCancelLoop = null;
      transitionActive = false;
      jobScheduler.setPaused(false);
    };

    const finish = (disposeOverlay: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (disposeOverlay) {
        canvasBridge?.dispose();
        useBookingStore.getState().setReelMounted(false);
        logDebugEvent('reel-step', 'unmounted-and-freed');
      }
      resolve();
    };

    const onAbort = () => {
      finish(false);
    };

    const onVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden) {
        pausedByVisibility = true;
      } else {
        pausedByVisibility = false;
        lastFrameTs = performance.now();
      }
    };

    activeCancelLoop = () => {
      cleanup();
      settled = true;
      resolve();
    };

    if (signal.aborted) {
      finish(false);
      return;
    }

    signal.addEventListener('abort', onAbort, { once: true });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    logDebugEvent('reel-step', '1-dissolve-start');
    jobScheduler.setPaused(true);

    const step = (now: number) => {
      if (settled || signal.aborted) return;

      if (!pausedByVisibility) {
        const dt = Math.min(0.1, Math.max(0, (now - lastFrameTs) / 1000));
        lastFrameTs = now;

        // If waiting for 3D DOORS frame to paint at end of hold, pin elapsedSec at tHoldEnd
        if (elapsedSec >= tHoldEnd && !doorsFirstFramePainted) {
          holdWaitSec += dt;
          if (holdWaitSec >= cfg.maxHoldWaitSec) {
            doorsFirstFramePainted = true;
            elapsedSec = Math.min(tEnd, elapsedSec + dt);
          } else {
            elapsedSec = tHoldEnd;
          }
        } else {
          elapsedSec = Math.min(tEnd, elapsedSec + dt);
        }
      } else {
        lastFrameTs = now;
      }

      currentTimeSec = elapsedSec;

      // Prepare live 3D door scene once during settle phase
      if (elapsedSec >= tSettleStart && !doorsPrepareStarted) {
        void prepareDoorsUnderOverlay(signal);
      }

      // Apply leader dissolve opacity directly without React re-render
      if (leaderElement && !leaderUnmounted) {
        const dissolveRatio = Math.max(
          0,
          Math.min(1, elapsedSec / cfg.leaderDissolve),
        );
        const leaderOp = 0.5 * (1 + Math.cos(Math.PI * dissolveRatio));
        leaderElement.style.opacity = String(leaderOp);
      }

      if (elapsedSec >= cfg.leaderDissolve && !leaderUnmounted) {
        leaderUnmounted = true;
        useBookingStore.getState().setLeaderDismissed(true);
        logDebugEvent('reel-step', '2-leader-dissolved');
      }

      // Render Canvas 2D frame while anything visual animates; once static at tPushInEnd (hold), paint once and cross-fade via CSS opacity
      if (elapsedSec < tPushInEnd || !lastHoldFrameDrawn) {
        const res = canvasBridge?.renderAtTime(
          elapsedSec >= tPushInEnd ? tPushInEnd : elapsedSec,
        );
        if (res) {
          recordDrawStats(res.drawMs, res.state);
          if (elapsedSec >= tPushInEnd) {
            lastHoldFrameDrawn = true;
          }
          if (elapsedSec < tHoldEnd || !doorsFirstFramePainted) {
            canvasBridge?.setCanvasOpacity(1);
          } else {
            canvasBridge?.setCanvasOpacity(res.state.overlayOpacity);
          }
        }
      } else if (elapsedSec >= tHoldEnd && doorsFirstFramePainted) {
        const fadeU = Math.max(
          0,
          Math.min(1, (elapsedSec - tHoldEnd) / cfg.crossFade),
        );
        const overlayOp = 1 - 0.5 * (1 - Math.cos(Math.PI * fadeU));
        canvasBridge?.setCanvasOpacity(overlayOp);
      } else {
        canvasBridge?.setCanvasOpacity(1);
      }

      if (elapsedSec >= tEnd && doorsFirstFramePainted) {
        canvasBridge?.setCanvasOpacity(0);
        logDebugEvent('reel-step', '5-crossfade-complete');
        finish(true);
        return;
      }

      activeRafId = window.requestAnimationFrame(step);
    };

    activeRafId = window.requestAnimationFrame(step);
  });
}

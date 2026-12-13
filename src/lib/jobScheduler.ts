/**
 * Frame-budget background job runner (A2).
 * Executes small work slices (<= 4 ms per frame) and automatically skips
 * any frame whose previous rAF delta exceeded 24 ms so animations never jank.
 */

export const JOB_SLICE_BUDGET_MS = 4;
export const LATE_FRAME_DELTA_MS = 24;

type Priority = 'high' | 'normal' | 'low';

type QueuedJob = {
  run: () => void | Promise<void>;
  priority: Priority;
  resolve: () => void;
  reject: (err: unknown) => void;
};

type SchedulerWithYield = {
  yield?: () => Promise<void>;
};

function yieldToHost(): Promise<void> {
  const g = globalThis as typeof globalThis & { scheduler?: SchedulerWithYield };
  if (typeof g.scheduler?.yield === 'function') {
    return g.scheduler.yield();
  }
  if (typeof MessageChannel !== 'undefined') {
    return new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => resolve();
      ch.port2.postMessage(null);
    });
  }
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function nextAnimationFrameMs(): Promise<number> {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
    return new Promise((resolve) => {
      setTimeout(() => resolve(performance.now()), 16);
    });
  }
  return new Promise((resolve) => {
    window.requestAnimationFrame((ts) => resolve(ts));
  });
}

class FrameBudgetJobScheduler {
  private queues: Record<Priority, QueuedJob[]> = {
    high: [],
    normal: [],
    low: [],
  };
  private pumping = false;
  private paused = false;
  private lastRafTs = 0;

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused && this.hasPendingJobs() && !this.pumping) {
      void this.pump();
    }
  }

  isPaused(): boolean {
    return this.paused;
  }

  hasPendingJobs(): boolean {
    return (
      this.queues.high.length > 0 ||
      this.queues.normal.length > 0 ||
      this.queues.low.length > 0
    );
  }

  schedule<T>(fn: () => T | Promise<T>, priority: Priority = 'normal'): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queues[priority].push({
        run: async () => {
          const res = await fn();
          resolve(res);
        },
        priority,
        resolve: () => {},
        reject,
      });
      if (!this.pumping && !this.paused) {
        void this.pump();
      }
    });
  }

  private shiftNext(): QueuedJob | undefined {
    return (
      this.queues.high.shift() ??
      this.queues.normal.shift() ??
      this.queues.low.shift()
    );
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;

    try {
      while (this.hasPendingJobs()) {
        if (this.paused) {
          await yieldToHost();
          continue;
        }

        // In browsers during visual timelines, wait for a fresh animation frame
        // and skip this frame's slice if the preceding frame ran late (> 24 ms).
        if (typeof window !== 'undefined' && typeof document !== 'undefined' && !document.hidden) {
          const ts = await nextAnimationFrameMs();
          const dt = this.lastRafTs > 0 ? ts - this.lastRafTs : 16;
          this.lastRafTs = ts;
          if (dt > LATE_FRAME_DELTA_MS) {
            continue;
          }
        }

        const sliceStart = performance.now();
        while (this.hasPendingJobs() && !this.paused) {
          const job = this.shiftNext();
          if (!job) break;
          try {
            await job.run();
          } catch (err) {
            job.reject(err);
          }
          if (performance.now() - sliceStart >= JOB_SLICE_BUDGET_MS) {
            break;
          }
        }

        if (this.hasPendingJobs()) {
          await yieldToHost();
        }
      }
    } finally {
      this.pumping = false;
      this.lastRafTs = 0;
    }
  }
}

export const jobScheduler = new FrameBudgetJobScheduler();

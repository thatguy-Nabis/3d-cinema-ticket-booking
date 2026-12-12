/**
 * Transient mutable progress/target store for the virtual-scroll DOORS
 * sequence so continuous scrolling never triggers React re-renders.
 */
export const introProgressRef = { current: 0 };
export const introTargetRef = { current: 0 };

type ProgressListener = (progress: number) => void;
const progressListeners = new Set<ProgressListener>();
const targetListeners = new Set<ProgressListener>();

export function clampIntroValue(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function getIntroProgress(): number {
  return introProgressRef.current;
}

export function getIntroTarget(): number {
  return introTargetRef.current;
}

export function setIntroProgress(progress: number): void {
  const clamped = clampIntroValue(progress);
  introProgressRef.current = clamped;
  for (const listener of progressListeners) {
    listener(clamped);
  }
}

export function setIntroTarget(target: number): void {
  const clamped = clampIntroValue(target);
  introTargetRef.current = clamped;
  for (const listener of targetListeners) {
    listener(clamped);
  }
}

/**
 * Sets both target and smoothed progress immediately (used by reset, Skip/complete,
 * and ?debug=1 scrubbers so virtual scroll never pulls back against manual jumps).
 */
export function jumpIntroProgress(progress: number): void {
  const clamped = clampIntroValue(progress);
  introTargetRef.current = clamped;
  introProgressRef.current = clamped;
  for (const listener of progressListeners) {
    listener(clamped);
  }
  for (const listener of targetListeners) {
    listener(clamped);
  }
}

export function subscribeIntroProgress(listener: ProgressListener): () => void {
  progressListeners.add(listener);
  return () => {
    progressListeners.delete(listener);
  };
}

export function subscribeIntroTarget(listener: ProgressListener): () => void {
  targetListeners.add(listener);
  return () => {
    targetListeners.delete(listener);
  };
}

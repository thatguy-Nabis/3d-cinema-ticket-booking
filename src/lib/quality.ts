import type { QualityTier } from '@/store/useBookingStore';

export type QualityPreset = {
  dpr: [number, number] | number;
  ledGlowMode: 'full' | 'simple' | 'off';
  videoAnimated: boolean;
  bloom: {
    enabled: boolean;
    intensity: number;
    radius: number;
  };
  surfaceDetail: boolean;
  breathingCamera: boolean;
};

export const QUALITY_CONFIG: Record<QualityTier, QualityPreset> = {
  high: {
    dpr: [1, 1.5],
    ledGlowMode: 'full',
    videoAnimated: true,
    bloom: {
      enabled: true,
      intensity: 0.35,
      radius: 0.6,
    },
    surfaceDetail: true,
    breathingCamera: true,
  },
  medium: {
    dpr: 1,
    ledGlowMode: 'simple',
    videoAnimated: true,
    bloom: {
      enabled: true,
      intensity: 0.28,
      radius: 0.45,
    },
    surfaceDetail: true,
    breathingCamera: true,
  },
  low: {
    dpr: 0.75,
    ledGlowMode: 'off',
    videoAnimated: false,
    bloom: {
      enabled: false,
      intensity: 0,
      radius: 0,
    },
    surfaceDetail: false,
    breathingCamera: false,
  },
};

export type QualityUpdateResult = {
  tier: QualityTier;
  fallbackTo2D: boolean;
  fps: number;
};

const IDLE_GAP_THRESHOLD_SEC = 0.25;
const DOWNGRADE_WINDOW_SEC = 2.0;
const FALLBACK_WINDOW_SEC = 5.0;
const UPGRADE_WINDOW_SEC = 5.0;
const UPGRADE_COOLDOWN_SEC = 20.0;

/**
 * Pure adaptive quality evaluator tuned for `frameloop="demand"`.
 * Ignores idle gaps > 250ms so resting frames never drag FPS down.
 */
export class QualityEvaluator {
  private tier: QualityTier;
  private readonly minChangeIntervalSec: number;
  private elapsedTotalSec = 0;
  private lastChangeSec = -Infinity;
  private lastUpgradeSec = -Infinity;
  private lowFpsAccumSec = 0;
  private highFpsAccumSec = 0;
  private smoothedFps = 60;
  private fallbackTriggered = false;

  constructor(initialTier: QualityTier = 'high', minChangeIntervalSec = 0) {
    this.tier = initialTier;
    this.minChangeIntervalSec = minChangeIntervalSec;
  }

  get currentTier(): QualityTier {
    return this.tier;
  }

  get fps(): number {
    return this.smoothedFps;
  }

  setTier(tier: QualityTier): void {
    if (this.tier === tier) return;
    this.tier = tier;
    this.lowFpsAccumSec = 0;
    this.highFpsAccumSec = 0;
  }

  step(deltaSec: number): QualityUpdateResult {
    // Ignore demand-render idle gaps or zero/negative deltas
    if (deltaSec <= 0 || deltaSec > IDLE_GAP_THRESHOLD_SEC) {
      return {
        tier: this.tier,
        fallbackTo2D: false,
        fps: Math.round(this.smoothedFps),
      };
    }

    this.elapsedTotalSec += deltaSec;
    const instantFps = Math.min(120, 1 / deltaSec);
    this.smoothedFps = this.smoothedFps * 0.85 + instantFps * 0.15;
    const canChangeTier =
      this.elapsedTotalSec - this.lastChangeSec >= this.minChangeIntervalSec;

    if (this.tier === 'high') {
      if (this.smoothedFps < 45) {
        this.lowFpsAccumSec += deltaSec;
        if (this.lowFpsAccumSec >= DOWNGRADE_WINDOW_SEC && canChangeTier) {
          this.tier = 'medium';
          this.lastChangeSec = this.elapsedTotalSec;
          this.lowFpsAccumSec = 0;
          this.highFpsAccumSec = 0;
        }
      } else {
        this.lowFpsAccumSec = 0;
      }
    } else if (this.tier === 'medium') {
      if (this.smoothedFps < 30) {
        this.lowFpsAccumSec += deltaSec;
        this.highFpsAccumSec = 0;
        if (this.lowFpsAccumSec >= DOWNGRADE_WINDOW_SEC && canChangeTier) {
          this.tier = 'low';
          this.lastChangeSec = this.elapsedTotalSec;
          this.lowFpsAccumSec = 0;
        }
      } else {
        this.lowFpsAccumSec = 0;
        if (
          this.smoothedFps >= 52 &&
          this.elapsedTotalSec - this.lastUpgradeSec >= UPGRADE_COOLDOWN_SEC &&
          canChangeTier
        ) {
          this.highFpsAccumSec += deltaSec;
          if (this.highFpsAccumSec >= UPGRADE_WINDOW_SEC) {
            this.tier = 'high';
            this.lastChangeSec = this.elapsedTotalSec;
            this.lastUpgradeSec = this.elapsedTotalSec;
            this.highFpsAccumSec = 0;
          }
        } else {
          this.highFpsAccumSec = 0;
        }
      }
    } else {
      // tier === 'low'
      if (this.smoothedFps < 24 && !this.fallbackTriggered) {
        this.lowFpsAccumSec += deltaSec;
        this.highFpsAccumSec = 0;
        if (this.lowFpsAccumSec >= FALLBACK_WINDOW_SEC && canChangeTier) {
          this.fallbackTriggered = true;
          this.lastChangeSec = this.elapsedTotalSec;
          return {
            tier: this.tier,
            fallbackTo2D: true,
            fps: Math.round(this.smoothedFps),
          };
        }
      } else {
        this.lowFpsAccumSec = 0;
        if (
          this.smoothedFps >= 52 &&
          this.elapsedTotalSec - this.lastUpgradeSec >= UPGRADE_COOLDOWN_SEC &&
          canChangeTier
        ) {
          this.highFpsAccumSec += deltaSec;
          if (this.highFpsAccumSec >= UPGRADE_WINDOW_SEC) {
            this.tier = 'medium';
            this.lastChangeSec = this.elapsedTotalSec;
            this.lastUpgradeSec = this.elapsedTotalSec;
            this.highFpsAccumSec = 0;
          }
        } else {
          this.highFpsAccumSec = 0;
        }
      }
    }

    return {
      tier: this.tier,
      fallbackTo2D: false,
      fps: Math.round(this.smoothedFps),
    };
  }
}

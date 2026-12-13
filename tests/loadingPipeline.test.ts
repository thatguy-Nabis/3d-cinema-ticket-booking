import { describe, expect, it } from 'vitest';
import {
  computeCappedDpr,
  detectDeviceClassFromSignals,
  selectInitialQualityTier,
} from '@/lib/initialQuality';
import { jobScheduler } from '@/lib/jobScheduler';
import { STAGE_WEIGHTS } from '@/lib/loadManager';

describe('initialQuality & loadingPipeline', () => {
  it('selects expected initial quality tiers across phone, tablet, low-spec desktop, high-spec desktop, and saveData/3g', () => {
    expect(
      selectInitialQualityTier({
        viewportWidth: 390,
        coarsePointer: true,
        maxTouchPoints: 5,
        hardwareConcurrency: 8,
        deviceMemory: 8,
        saveData: false,
        effectiveType: '4g',
      }),
    ).toBe('low');

    expect(
      selectInitialQualityTier({
        viewportWidth: 820,
        coarsePointer: true,
        maxTouchPoints: 5,
        hardwareConcurrency: 8,
        deviceMemory: 8,
        saveData: false,
        effectiveType: '4g',
      }),
    ).toBe('medium');

    expect(
      selectInitialQualityTier({
        viewportWidth: 1440,
        coarsePointer: false,
        maxTouchPoints: 0,
        hardwareConcurrency: 4,
        deviceMemory: 8,
        saveData: false,
        effectiveType: '4g',
      }),
    ).toBe('medium');

    expect(
      selectInitialQualityTier({
        viewportWidth: 1440,
        coarsePointer: false,
        maxTouchPoints: 0,
        hardwareConcurrency: 8,
        deviceMemory: 4,
        saveData: false,
        effectiveType: '4g',
      }),
    ).toBe('medium');

    expect(
      selectInitialQualityTier({
        viewportWidth: 1920,
        coarsePointer: false,
        maxTouchPoints: 0,
        hardwareConcurrency: 8,
        deviceMemory: 8,
        saveData: false,
        effectiveType: '4g',
      }),
    ).toBe('high');

    expect(
      selectInitialQualityTier({
        viewportWidth: 1920,
        coarsePointer: false,
        maxTouchPoints: 0,
        hardwareConcurrency: 8,
        deviceMemory: 8,
        saveData: true,
        effectiveType: '4g',
      }),
    ).toBe('low');

    expect(
      selectInitialQualityTier({
        viewportWidth: 1920,
        coarsePointer: false,
        maxTouchPoints: 0,
        hardwareConcurrency: 8,
        deviceMemory: 8,
        saveData: false,
        effectiveType: '3g',
      }),
    ).toBe('low');

    expect(detectDeviceClassFromSignals(390, true, 5)).toBe('phone');
    expect(detectDeviceClassFromSignals(820, true, 5)).toBe('tablet');
    expect(detectDeviceClassFromSignals(1280, false, 0)).toBe('desktop');
  });

  it('caps DPR cleanly to <= 2.4 MP on desktop and <= 1.2 MP on phones', () => {
    const dpr4k = computeCappedDpr('high', 3840, 2160, 'desktop', 2, false);
    expect(3840 * dpr4k * (2160 * dpr4k)).toBeLessThanOrEqual(2_400_050);

    const dprPhone = computeCappedDpr('high', 430, 932, 'phone', 3, false);
    expect(430 * dprPhone * (932 * dprPhone)).toBeLessThanOrEqual(1_200_050);

    expect(computeCappedDpr('high', 1920, 1080, 'desktop', 2, true)).toBe(1);
  });

  it('sums loadManager stage weights to exactly 1.0', () => {
    const sum =
      STAGE_WEIGHTS.S0 +
      STAGE_WEIGHTS.S1 +
      STAGE_WEIGHTS.S2 +
      STAGE_WEIGHTS.S3 +
      STAGE_WEIGHTS.S4;
    expect(sum).toBeCloseTo(1.0, 6);
  });

  it('runs queued jobs in jobScheduler and respects pause/resume', async () => {
    const order: string[] = [];
    jobScheduler.setPaused(true);
    const p1 = jobScheduler.schedule(() => {
      order.push('a');
      return 1;
    });
    const p2 = jobScheduler.schedule(() => {
      order.push('b');
      return 2;
    });
    expect(order).toEqual([]);
    jobScheduler.setPaused(false);
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(1);
    expect(r2).toBe(2);
    expect(order).toEqual(['a', 'b']);
  });
});

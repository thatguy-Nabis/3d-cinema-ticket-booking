import { describe, expect, it } from 'vitest';
import { QUALITY_CONFIG, QualityEvaluator } from '@/lib/quality';

describe('QUALITY_CONFIG Stage A presets', () => {
  it('disables bloom, surface detail, and breathing motion on the low tier', () => {
    expect(QUALITY_CONFIG.high.bloom.enabled).toBe(true);
    expect(QUALITY_CONFIG.high.bloom.intensity).toBeCloseTo(0.35, 2);
    expect(QUALITY_CONFIG.high.surfaceDetail).toBe(true);
    expect(QUALITY_CONFIG.high.breathingCamera).toBe(true);

    expect(QUALITY_CONFIG.medium.bloom.enabled).toBe(true);
    expect(QUALITY_CONFIG.medium.bloom.intensity).toBeCloseTo(0.28, 2);
    expect(QUALITY_CONFIG.medium.surfaceDetail).toBe(true);
    expect(QUALITY_CONFIG.medium.breathingCamera).toBe(true);

    expect(QUALITY_CONFIG.low.bloom.enabled).toBe(false);
    expect(QUALITY_CONFIG.low.ledGlowMode).toBe('off');
    expect(QUALITY_CONFIG.low.surfaceDetail).toBe(false);
    expect(QUALITY_CONFIG.low.breathingCamera).toBe(false);
  });
});

describe('QualityEvaluator', () => {
  it('ignores idle demand-render gaps > 0.25s without downgrading', () => {
    const evaluator = new QualityEvaluator('high');
    for (let i = 0; i < 30; i++) {
      const res = evaluator.step(1.2);
      expect(res.tier).toBe('high');
      expect(res.fallbackTo2D).toBe(false);
    }
  });

  it('steps down high -> medium -> low -> fallback2D on sustained low FPS', () => {
    const evaluator = new QualityEvaluator('high');

    // Feed ~36 fps (28ms frames: < 45, > 30) for > 2s -> should drop high -> medium
    for (let i = 0; i < 100; i++) {
      evaluator.step(0.028);
    }
    expect(evaluator.currentTier).toBe('medium');

    // Feed ~18 fps (55ms frames: < 30) for > 2s -> should drop medium -> low
    for (let i = 0; i < 80; i++) {
      evaluator.step(0.055);
    }
    expect(evaluator.currentTier).toBe('low');

    // Feed ~15 fps (66ms frames) for > 5s -> should trigger 2D fallback
    let fallbackSeen = false;
    for (let i = 0; i < 120; i++) {
      const res = evaluator.step(0.066);
      if (res.fallbackTo2D) fallbackSeen = true;
    }
    expect(fallbackSeen).toBe(true);
  });

  it('steps up only after sustained good FPS and respects the 20s cooldown', () => {
    const evaluator = new QualityEvaluator('low');

    // Feed 60 fps (16.6ms frames) for ~6s -> low -> medium
    for (let i = 0; i < 380; i++) {
      evaluator.step(1 / 60);
    }
    expect(evaluator.currentTier).toBe('medium');

    // Feed 60 fps for another ~8s (less than 20s cooldown) -> stays medium
    for (let i = 0; i < 480; i++) {
      evaluator.step(1 / 60);
    }
    expect(evaluator.currentTier).toBe('medium');

    // Continue past 20s cooldown + 5s sustained high FPS -> upgrades medium -> high
    for (let i = 0; i < 1020; i++) {
      evaluator.step(1 / 60);
    }
    expect(evaluator.currentTier).toBe('high');
  });

  it('enforces symmetric 20s minimum interval between tier changes when configured', () => {
    const evaluator = new QualityEvaluator('high', 20);

    // First downgrade high -> medium allowed after 2s
    for (let i = 0; i < 100; i++) {
      evaluator.step(0.028);
    }
    expect(evaluator.currentTier).toBe('medium');

    // Immediate bad FPS (< 30) for 3s blocked until 20s cooldown passes
    for (let i = 0; i < 60; i++) {
      evaluator.step(0.055);
    }
    expect(evaluator.currentTier).toBe('medium');

    // After 20s total gap expires, medium -> low succeeds
    for (let i = 0; i < 400; i++) {
      evaluator.step(0.055);
    }
    expect(evaluator.currentTier).toBe('low');
  });
});

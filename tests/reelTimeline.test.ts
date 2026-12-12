import { describe, expect, it } from 'vitest';
import { INTRO } from '@/config/intro.config';
import {
  buildTapePath,
  reelTimeline,
  samplePathAtArcLength,
} from '@/lib/reelTimeline';

describe('reelTimeline & tape-path kinematics', () => {
  const VIEWPORTS = [
    { width: 1920, height: 1080 },
    { width: 1280, height: 720 },
    { width: 1440, height: 900 },
  ] as const;

  const cfg = INTRO.reel;
  const t1 = cfg.leaderDissolve;
  const tSettleEnd = t1 + cfg.spinUp + cfg.steady + cfg.settle;
  const tPushInEnd = tSettleEnd + cfg.pushIn;
  const tHoldEnd = tPushInEnd + cfg.minHold;
  const tEnd = tHoldEnd + cfg.crossFade;

  it('is a pure function returning identical output for identical inputs', () => {
    for (const vp of VIEWPORTS) {
      for (const t of [0, 0.25, 0.5, 0.85, 1.25, 1.8, 2.5, 3.1, 3.6, 4.15, 4.9]) {
        expect(reelTimeline(t, vp)).toEqual(reelTimeline(t, vp));
      }
    }
  });

  it('reveals the reel concentrically at center during dissolve, then rolls without slipping while immediately throwing tape', () => {
    const vp = { width: 1920, height: 1080 };
    const s0 = reelTimeline(0, vp);
    const sMid = reelTimeline(t1 * 0.5, vp);
    const sDissolveEnd = reelTimeline(t1, vp);
    const sRollEarly = reelTimeline(t1 + 0.15, vp);
    const sRollDone = reelTimeline(s0.tRollEnd, vp);

    expect(s0.reelCenter.x).toBeCloseTo(vp.width * cfg.reelStartX, 3);
    expect(s0.reelCenter.y).toBeCloseTo(vp.height * cfg.reelStartY, 3);
    expect(s0.reelScale).toBeCloseTo(cfg.reelEnterScaleStart, 4);
    expect(sMid.reelScale).toBeGreaterThan(s0.reelScale);
    expect(sMid.reelScale).toBeLessThan(1);
    expect(sDissolveEnd.reelScale).toBe(1);
    expect(sDissolveEnd.leaderOpacity).toBe(0);
    expect(sDissolveEnd.tapeDistance).toBe(0);

    // No-slip rotation + immediate tape throw right after t1
    expect(sRollEarly.reelAngle).toBeGreaterThan(0.25);
    expect(sRollEarly.reelCenter.x).toBeLessThan(sDissolveEnd.reelCenter.x);
    expect(sRollEarly.tapeDistance).toBeGreaterThan(30);

    // Arrives smoothly at left resting pose and keeps unspooling
    expect(sRollDone.reelCenter.x).toBeCloseTo(vp.width * cfg.reelCenterX, 1);
    expect(sRollDone.reelCenter.y).toBeCloseTo(vp.height * cfg.reelCenterY, 1);
    expect(sRollDone.tapeDistance).toBeGreaterThan(200);
    expect(sRollDone.reelAngle).toBeGreaterThan(1.5);
  });

  it('keeps all numeric outputs finite and continuous across 1 ms steps with monotonic angle & distance', () => {
    const vp = { width: 1920, height: 1080 };
    const totalMs = Math.ceil((tEnd + 0.1) * 1000);
    let prev = reelTimeline(0, vp);

    for (let ms = 1; ms <= totalMs; ms++) {
      const t = ms / 1000;
      const cur = reelTimeline(t, vp);

      for (const val of [
        cur.leaderOpacity,
        cur.reelCenter.x,
        cur.reelCenter.y,
        cur.reelScale,
        cur.reelOpacity,
        cur.reelAngle,
        cur.omega,
        cur.tapeSpeed,
        cur.tapeDistance,
        cur.rPack,
        cur.zoom,
        cur.pan.x,
        cur.pan.y,
        cur.tintAlpha,
        cur.grainAlpha,
        cur.dustAlpha,
        cur.overlayOpacity,
        cur.omegaEff,
        cur.sTotal,
        cur.sF,
        cur.frameKCenter.x,
        cur.frameKCenter.y,
        cur.frameKScreenRect.left,
        cur.frameKScreenRect.right,
        cur.frameKScreenRect.top,
        cur.frameKScreenRect.bottom,
      ]) {
        expect(Number.isFinite(val)).toBe(true);
      }

      // Monotonic non-decreasing rotation & released tape distance
      expect(cur.reelAngle).toBeGreaterThanOrEqual(prev.reelAngle);
      expect(cur.tapeDistance).toBeGreaterThanOrEqual(prev.tapeDistance);

      // No discontinuous jumps across 1 ms steps
      expect(Math.abs(cur.leaderOpacity - prev.leaderOpacity)).toBeLessThan(0.01);
      expect(Math.abs(cur.overlayOpacity - prev.overlayOpacity)).toBeLessThan(0.01);
      expect(Math.abs(cur.reelAngle - prev.reelAngle)).toBeLessThan(0.02);
      expect(Math.abs(cur.tapeDistance - prev.tapeDistance)).toBeLessThan(3.0);
      expect(Math.abs(cur.tintAlpha - prev.tintAlpha)).toBeLessThan(0.005);

      prev = cur;
    }
  });

  it('reaches exact zero angular & tape speed at tSettleEnd and stays stationary afterward', () => {
    const vp = { width: 1920, height: 1080 };
    const atStop = reelTimeline(tSettleEnd, vp);
    const later = reelTimeline(tSettleEnd + 0.8, vp);

    expect(atStop.omega).toBe(0);
    expect(atStop.tapeSpeed).toBe(0);
    expect(later.reelAngle).toBe(atStop.reelAngle);
    expect(later.tapeDistance).toBe(atStop.tapeDistance);
  });

  it('keeps omega * R_eff consistent with tapeSpeed and numerical ds/dt within 2%', () => {
    const vp = { width: 1920, height: 1080 };
    const reelRadiusPx = cfg.reelRadiusH * vp.height;

    const startMs = Math.round((t1 + 0.15) * 1000);
    const endMs = Math.round((tSettleEnd - 0.15) * 1000);
    for (let ms = startMs; ms <= endMs; ms += 50) {
      const t = ms / 1000;
      const cur = reelTimeline(t, vp);
      const next = reelTimeline(t + 0.001, vp);
      const analyticalSpeed = 2 * Math.PI * cur.omega * (cur.rPack * reelRadiusPx);
      const numericalDsDt = (next.tapeDistance - cur.tapeDistance) / 0.001;

      expect(cur.tapeSpeed).toBeGreaterThan(0);
      expect(Math.abs(cur.tapeSpeed - analyticalSpeed) / cur.tapeSpeed).toBeLessThan(0.02);
      expect(Math.abs(numericalDsDt - analyticalSpeed) / analyticalSpeed).toBeLessThan(0.02);
    }
  });

  it('lands frame k on focus point F within 0.5 px at 1080p and adjusts omegaMax <= 5%', () => {
    for (const vp of VIEWPORTS) {
      const state = reelTimeline(tSettleEnd, vp);
      const distPx = Math.hypot(
        state.frameKCenter.x - state.focusPoint.x,
        state.frameKCenter.y - state.focusPoint.y,
      );
      expect(distPx).toBeLessThan(0.5);
      expect(
        Math.abs(state.omegaEff - cfg.omegaMax) / cfg.omegaMax,
      ).toBeLessThanOrEqual(0.05);
    }
  });

  it('maintains tangent continuity leaving the reel bottom and exact horizontal tangent at F', () => {
    const path = buildTapePath(0.64, 1920, 1080);
    const s0 = samplePathAtArcLength(path, 0);
    const sAtF = samplePathAtArcLength(path, path.sF);
    expect(Math.abs(s0.angle)).toBeLessThan(1e-4);
    expect(Math.abs(sAtF.angle)).toBeLessThan(1e-6);
    expect(Math.hypot(sAtF.x - 0.68 * 1920, sAtF.y - 0.6 * 1080)).toBeLessThan(0.5);
  });

  it('covers >= 100% of viewport at pushIn end, clears tint/grain, and holds overlayOpacity at 1 until crossFade', () => {
    for (const vp of VIEWPORTS) {
      for (let t = 0; t <= tHoldEnd + 1e-6; t += 0.25) {
        expect(reelTimeline(t, vp).overlayOpacity).toBe(1);
      }

      const endZoom = reelTimeline(tPushInEnd, vp);
      expect(endZoom.frameKScreenRect.left).toBeLessThanOrEqual(1e-4);
      expect(endZoom.frameKScreenRect.right).toBeGreaterThanOrEqual(1 - 1e-4);
      expect(endZoom.frameKScreenRect.top).toBeLessThanOrEqual(1e-4);
      expect(endZoom.frameKScreenRect.bottom).toBeGreaterThanOrEqual(1 - 1e-4);
      expect(endZoom.tintAlpha).toBe(0);
      expect(endZoom.grainAlpha).toBe(0);

      const midFade = reelTimeline(tHoldEnd + cfg.crossFade * 0.5, vp);
      expect(midFade.overlayOpacity).toBeGreaterThan(0.4);
      expect(midFade.overlayOpacity).toBeLessThan(0.6);

      const done = reelTimeline(tEnd, vp);
      expect(done.overlayOpacity).toBe(0);
    }
  });
});

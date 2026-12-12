import { INTRO } from '@/config/intro.config';

export type ReelPhase =
  | 'dissolve'
  | 'rollToSide'
  | 'spinUp'
  | 'steady'
  | 'settle'
  | 'pushIn'
  | 'hold'
  | 'crossFade'
  | 'done';

export type ReelConfig = typeof INTRO.reel;

export type ReelTimelineParams = {
  width: number;
  height: number;
  config?: ReelConfig;
};

export type TapePathSample = {
  x: number;
  y: number;
  tx: number;
  ty: number;
  angle: number;
};

export type CubicSegment = {
  p0x: number;
  p0y: number;
  p1x: number;
  p1y: number;
  p2x: number;
  p2y: number;
  p3x: number;
  p3y: number;
};

export type TapePathData = {
  rPack: number;
  sF: number;
  totalLen: number;
  sampleS: Float64Array;
  sampleX: Float64Array;
  sampleY: Float64Array;
  sampleAngle: Float64Array;
  sampleCount: number;
};

export type ReelTimelineState = {
  t: number;
  phase: ReelPhase;
  leaderOpacity: number;
  reelCenter: { x: number; y: number };
  reelScale: number;
  reelOpacity: number;
  reelAngle: number;
  omega: number;
  tapeSpeed: number;
  tapeDistance: number;
  rPack: number;
  zoom: number;
  pan: { x: number; y: number };
  tintAlpha: number;
  grainAlpha: number;
  dustAlpha: number;
  overlayOpacity: number;
  targetFrameIndex: number;
  omegaEff: number;
  sTotal: number;
  sF: number;
  focusPoint: { x: number; y: number };
  frameKCenter: { x: number; y: number };
  frameKScreenRect: {
    left: number;
    right: number;
    top: number;
    bottom: number;
  };
  tRollEnd: number;
  tSettleEnd: number;
  tPushInEnd: number;
  tHoldEnd: number;
  tEnd: number;
};

type KinematicsLUT = {
  steps: number;
  t1: number;
  tRoll: number;
  t2: number;
  t3: number;
  t4: number;
  t5: number;
  t6: number;
  t7: number;
  targetFrameIndex: number;
  omegaEff: number;
  sTotal: number;
  sF_final: number;
  thetaRoll: number;
  tRollEnd: number;
  angles: Float64Array;
  distances: Float64Array;
  rPacks: Float64Array;
  omegas: Float64Array;
  tapeSpeeds: Float64Array;
};

const LUT_STEPS = 2400;
const PATH_SEG_SAMPLES = 90;
const lutCache = new Map<string, KinematicsLUT>();

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function power1InOut(t: number): number {
  const u = clamp(t, 0, 1);
  return 0.5 * (1 - Math.cos(Math.PI * u));
}

function power2Out(t: number): number {
  const u = clamp(t, 0, 1);
  return 1 - (1 - u) * (1 - u);
}

function power2InOut(t: number): number {
  const u = clamp(t, 0, 1);
  return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) * 0.5;
}

function power3InOut(t: number): number {
  const u = clamp(t, 0, 1);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) * 0.5;
}

function evalCubicPoint(seg: CubicSegment, u: number): { x: number; y: number } {
  const m = 1 - u;
  const m2 = m * m;
  const u2 = u * u;
  const a = m2 * m;
  const b = 3 * m2 * u;
  const c = 3 * m * u2;
  const d = u2 * u;
  return {
    x: a * seg.p0x + b * seg.p1x + c * seg.p2x + d * seg.p3x,
    y: a * seg.p0y + b * seg.p1y + c * seg.p2y + d * seg.p3y,
  };
}

function evalCubicTangent(seg: CubicSegment, u: number): { tx: number; ty: number } {
  const m = 1 - u;
  const dx =
    3 * m * m * (seg.p1x - seg.p0x) +
    6 * m * u * (seg.p2x - seg.p1x) +
    3 * u * u * (seg.p3x - seg.p2x);
  const dy =
    3 * m * m * (seg.p1y - seg.p0y) +
    6 * m * u * (seg.p2y - seg.p1y) +
    3 * u * u * (seg.p3y - seg.p2y);
  const len = Math.hypot(dx, dy) || 1;
  return { tx: dx / len, ty: dy / len };
}

/**
 * Builds the smooth S-curve path from the bottom tangent of the reel's current tape pack
 * to focus point F (with horizontal tangent) and onward off the right edge.
 * Accepts live `reelCenterOverride` so the path stays anchored while rolling left.
 */
export function buildTapePath(
  rPack: number,
  width: number,
  height: number,
  config: ReelConfig = INTRO.reel,
  reelCenterOverride?: { x: number; y: number },
): TapePathData {
  const reelX = reelCenterOverride?.x ?? config.reelCenterX * width;
  const reelY = reelCenterOverride?.y ?? config.reelCenterY * height;
  const reelR = config.reelRadiusH * height;
  const p0x = reelX;
  const p0y = reelY + rPack * reelR;

  const fx = config.focusX * width;
  const fy = config.focusY * height;

  const spanX = Math.max(1, fx - p0x);
  const p1x = p0x + 0.325 * spanX;
  const p1y = Math.max(p0y + 0.025 * height, config.pathPoints[0][1] * height);

  const rightEndX = Math.max(1.45, config.pathPoints[4][0] + 0.3) * width;

  // Segment 1: leaves bottom tangent of tape pack horizontally, dips smoothly to trough P1
  const dx1 = Math.max(1, p1x - p0x);
  const seg1: CubicSegment = {
    p0x,
    p0y,
    p1x: p0x + 0.42 * dx1,
    p1y: p0y,
    p2x: p1x - 0.35 * dx1,
    p2y: p1y,
    p3x: p1x,
    p3y: p1y,
  };

  // Segment 2: rises smoothly to horizontal focus F = (0.68 W, 0.60 H)
  const dx2 = Math.max(1, fx - p1x);
  const seg2: CubicSegment = {
    p0x: p1x,
    p0y: p1y,
    p1x: p1x + 0.3 * dx2,
    p1y: p1y,
    p2x: fx - 0.36 * dx2,
    p2y: fy,
    p3x: fx,
    p3y: fy,
  };

  const lineSamples = 60;
  const totalSamples = PATH_SEG_SAMPLES * 2 + lineSamples + 1;
  const sampleS = new Float64Array(totalSamples);
  const sampleX = new Float64Array(totalSamples);
  const sampleY = new Float64Array(totalSamples);
  const sampleAngle = new Float64Array(totalSamples);

  let idx = 0;
  let cumS = 0;
  let prevX = p0x;
  let prevY = p0y;

  const pushSample = (x: number, y: number, angle: number) => {
    if (idx > 0) {
      cumS += Math.hypot(x - prevX, y - prevY);
    }
    sampleS[idx] = cumS;
    sampleX[idx] = x;
    sampleY[idx] = y;
    sampleAngle[idx] = angle;
    prevX = x;
    prevY = y;
    idx += 1;
  };

  for (let i = 0; i <= PATH_SEG_SAMPLES; i++) {
    const u = i / PATH_SEG_SAMPLES;
    const pt = evalCubicPoint(seg1, u);
    const tan = evalCubicTangent(seg1, u);
    pushSample(pt.x, pt.y, Math.atan2(tan.ty, tan.tx));
  }

  for (let i = 1; i <= PATH_SEG_SAMPLES; i++) {
    const u = i / PATH_SEG_SAMPLES;
    const pt = evalCubicPoint(seg2, u);
    const tan = evalCubicTangent(seg2, u);
    pushSample(pt.x, pt.y, i === PATH_SEG_SAMPLES ? 0 : Math.atan2(tan.ty, tan.tx));
  }

  const sF = cumS;

  for (let i = 1; i <= lineSamples; i++) {
    const u = i / lineSamples;
    pushSample(lerp(fx, rightEndX, u), fy, 0);
  }

  return {
    rPack,
    sF,
    totalLen: cumS,
    sampleS,
    sampleX,
    sampleY,
    sampleAngle,
    sampleCount: idx,
  };
}

export function samplePathAtArcLength(
  path: TapePathData,
  s: number,
): TapePathSample {
  const count = path.sampleCount;
  if (s <= 0) {
    return {
      x: path.sampleX[0],
      y: path.sampleY[0],
      tx: Math.cos(path.sampleAngle[0]),
      ty: Math.sin(path.sampleAngle[0]),
      angle: path.sampleAngle[0],
    };
  }
  const lastIdx = count - 1;
  if (s >= path.totalLen) {
    const extra = s - path.totalLen;
    return {
      x: path.sampleX[lastIdx] + extra,
      y: path.sampleY[lastIdx],
      tx: 1,
      ty: 0,
      angle: 0,
    };
  }

  let lo = 0;
  let hi = lastIdx;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (path.sampleS[mid] <= s) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const s0 = path.sampleS[lo];
  const s1 = path.sampleS[hi];
  const frac = s1 > s0 ? (s - s0) / (s1 - s0) : 0;
  const x = lerp(path.sampleX[lo], path.sampleX[hi], frac);
  const y = lerp(path.sampleY[lo], path.sampleY[hi], frac);
  const angle = lerp(path.sampleAngle[lo], path.sampleAngle[hi], frac);
  return {
    x,
    y,
    tx: Math.cos(angle),
    ty: Math.sin(angle),
    angle,
  };
}

function normalizedOmegaEnvelope(
  t: number,
  tSpinStart: number,
  t2: number,
  t3: number,
  t4: number,
  spinUp: number,
  settle: number,
): number {
  if (t <= tSpinStart || t >= t4) return 0;
  if (t <= t2) {
    const u = (t - tSpinStart) / spinUp;
    return Math.sin(u * Math.PI * 0.5);
  }
  if (t <= t3) return 1;
  const u = (t - t3) / settle;
  const m = 1 - u;
  return m * m;
}

function integrateMotion(
  omegaMax: number,
  tSpinStart: number,
  t2: number,
  t3: number,
  t4: number,
  spinUp: number,
  settle: number,
  reelRadiusPx: number,
  rPackStart: number,
  rPackEnd: number,
  targetTotalS: number | null,
): {
  totalS: number;
  angles: Float64Array;
  distances: Float64Array;
  rPacks: Float64Array;
  omegas: Float64Array;
  tapeSpeeds: Float64Array;
} {
  const N = LUT_STEPS;
  const dt = (t4 - tSpinStart) / N;
  const angles = new Float64Array(N + 1);
  const distances = new Float64Array(N + 1);
  const rPacks = new Float64Array(N + 1);
  const omegas = new Float64Array(N + 1);
  const tapeSpeeds = new Float64Array(N + 1);

  const sDenom = targetTotalS && targetTotalS > 0 ? targetTotalS : 1;

  rPacks[0] = rPackStart;
  omegas[0] = 0;
  tapeSpeeds[0] = 0;

  let curTheta = 0;
  let curS = 0;

  for (let i = 0; i < N; i++) {
    const tA = tSpinStart + i * dt;
    const tMid = tA + 0.5 * dt;
    const tB = tA + dt;

    const wMid =
      omegaMax *
      normalizedOmegaEnvelope(tMid, tSpinStart, t2, t3, t4, spinUp, settle);
    const omegaRadMid = 2 * Math.PI * wMid;

    const fracStart = targetTotalS ? clamp(curS / sDenom, 0, 1) : i / N;
    const rMidApprox = lerp(rPackStart, rPackEnd, fracStart);
    const dsApprox = omegaRadMid * (rMidApprox * reelRadiusPx) * dt;
    const fracMid = targetTotalS
      ? clamp((curS + 0.5 * dsApprox) / sDenom, 0, 1)
      : (i + 0.5) / N;
    const rMid = lerp(rPackStart, rPackEnd, fracMid);

    curTheta += omegaRadMid * dt;
    curS += omegaRadMid * (rMid * reelRadiusPx) * dt;

    const fracEnd = targetTotalS ? clamp(curS / sDenom, 0, 1) : (i + 1) / N;
    const rEnd = lerp(rPackStart, rPackEnd, fracEnd);
    const wEnd =
      omegaMax *
      normalizedOmegaEnvelope(tB, tSpinStart, t2, t3, t4, spinUp, settle);

    angles[i + 1] = curTheta;
    distances[i + 1] = curS;
    rPacks[i + 1] = rEnd;
    omegas[i + 1] = wEnd;
    tapeSpeeds[i + 1] = 2 * Math.PI * wEnd * (rEnd * reelRadiusPx);
  }

  return { totalS: curS, angles, distances, rPacks, omegas, tapeSpeeds };
}

function getKinematicsLUT(
  width: number,
  height: number,
  config: ReelConfig,
): KinematicsLUT {
  // Key includes all geometric/timing knobs so hot-tuned configs never hit stale cache
  const key = `${Math.round(width)}x${Math.round(height)}:${config.spinUp}:${config.omegaMax}:${config.steady}:${config.framePitchH}`;
  const cached = lutCache.get(key);
  if (cached) return cached;

  // Roll-to-side starts at t1 concurrently with spinUp -> tape unspools immediately on roll!
  const t1 = config.leaderDissolve;
  const t2 = t1 + config.spinUp;
  const t3 = t2 + config.steady;
  const t4 = t3 + config.settle;
  const t5 = t4 + config.pushIn;
  const t6 = t5 + config.minHold;
  const t7 = t6 + config.crossFade;

  const reelRadiusPx = config.reelRadiusH * height;
  const pitchPx = config.framePitchH * height;
  const finalPath = buildTapePath(config.rPackEnd, width, height, config);
  const sF_final = finalPath.sF;

  const nom = integrateMotion(
    config.omegaMax,
    t1,
    t2,
    t3,
    t4,
    config.spinUp,
    config.settle,
    reelRadiusPx,
    config.rPackStart,
    config.rPackEnd,
    null,
  );

  const kFloat = (nom.totalS - sF_final) / pitchPx - 0.5;
  const kBase = Math.max(2, Math.round(kFloat));
  const candidates = [Math.max(2, kBase - 1), kBase, kBase + 1];

  let bestK = kBase;
  let bestOmegaEff: number = config.omegaMax;
  let bestDiff = Infinity;
  let bestTargetS = sF_final + (bestK + 0.5) * pitchPx;

  for (const candK of candidates) {
    const targetS = sF_final + (candK + 0.5) * pitchPx;
    let omegaTry: number = config.omegaMax * (targetS / Math.max(1, nom.totalS));
    for (let iter = 0; iter < 3; iter++) {
      const res = integrateMotion(
        omegaTry,
        t1,
        t2,
        t3,
        t4,
        config.spinUp,
        config.settle,
        reelRadiusPx,
        config.rPackStart,
        config.rPackEnd,
        targetS,
      );
      omegaTry *= targetS / Math.max(1, res.totalS);
    }
    const diff = Math.abs(omegaTry - config.omegaMax);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestK = candK;
      bestOmegaEff = omegaTry;
      bestTargetS = targetS;
    }
  }

  const finalMotion = integrateMotion(
    bestOmegaEff,
    t1,
    t2,
    t3,
    t4,
    config.spinUp,
    config.settle,
    reelRadiusPx,
    config.rPackStart,
    config.rPackEnd,
    bestTargetS,
  );

  const lastS = finalMotion.distances[LUT_STEPS] || 1;
  const corr = bestTargetS / lastS;
  for (let i = 0; i <= LUT_STEPS; i++) {
    finalMotion.distances[i] *= corr;
    finalMotion.tapeSpeeds[i] *= corr;
  }
  finalMotion.distances[LUT_STEPS] = bestTargetS;
  finalMotion.rPacks[LUT_STEPS] = config.rPackEnd;
  finalMotion.omegas[LUT_STEPS] = 0;
  finalMotion.tapeSpeeds[LUT_STEPS] = 0;

  // Exact time in the LUT when cumulative reelAngle reaches no-slip roll completion thetaRoll
  const totalRollDist = Math.hypot(
    (config.reelCenterX - config.reelStartX) * width,
    (config.reelCenterY - config.reelStartY) * height,
  );
  const thetaRoll =
    (totalRollDist / Math.max(1, reelRadiusPx)) * (Math.PI * 0.5);
  let tRollEnd = t4;
  for (let i = 0; i <= LUT_STEPS; i++) {
    if (finalMotion.angles[i] >= thetaRoll) {
      if (i === 0) {
        tRollEnd = t1;
      } else {
        const a0 = finalMotion.angles[i - 1];
        const a1 = finalMotion.angles[i];
        const frac = a1 > a0 ? (thetaRoll - a0) / (a1 - a0) : 0;
        tRollEnd = t1 + ((i - 1 + frac) / LUT_STEPS) * (t4 - t1);
      }
      break;
    }
  }

  const lut: KinematicsLUT = {
    steps: LUT_STEPS,
    t1,
    tRoll: tRollEnd,
    t2,
    t3,
    t4,
    t5,
    t6,
    t7,
    targetFrameIndex: bestK,
    omegaEff: bestOmegaEff,
    sTotal: bestTargetS,
    sF_final,
    thetaRoll,
    tRollEnd,
    angles: finalMotion.angles,
    distances: finalMotion.distances,
    rPacks: finalMotion.rPacks,
    omegas: finalMotion.omegas,
    tapeSpeeds: finalMotion.tapeSpeeds,
  };

  lutCache.set(key, lut);
  return lut;
}

/**
 * Pure deterministic state function for the Enter Experience film reel transition:
 * center ease-in behind leader circles -> counter-clockwise roll to left -> spin & unspool
 * -> frame k settles on F -> push-in -> hold -> cross-fade match-cut.
 */
export function reelTimeline(
  rawT: number,
  params: ReelTimelineParams,
): ReelTimelineState {
  const width = Math.max(1, params.width);
  const height = Math.max(1, params.height);
  const config = params.config ?? INTRO.reel;
  const lut = getKinematicsLUT(width, height, config);

  const t = clamp(rawT, 0, lut.t7);

  // Phase 1: Leader dissolves cleanly while reel eases in concentrically at viewport center
  const leaderOpacity =
    t <= 0 ? 1 : t >= lut.t1 ? 0 : 1 - power1InOut(t / lut.t1);

  // Coupled tape unspooling & reel rotation start immediately at t1
  let reelAngle = 0;
  let tapeDistance = 0;
  let rPack: number = config.rPackStart;
  let omega = 0;
  let tapeSpeed = 0;

  if (t >= lut.t4) {
    reelAngle = lut.angles[lut.steps];
    tapeDistance = lut.distances[lut.steps];
    rPack = lut.rPacks[lut.steps];
    omega = 0;
    tapeSpeed = 0;
  } else if (t > lut.t1) {
    const fIdx = ((t - lut.t1) / (lut.t4 - lut.t1)) * lut.steps;
    const i0 = Math.min(lut.steps - 1, Math.floor(fIdx));
    const i1 = i0 + 1;
    const frac = fIdx - i0;
    reelAngle = lerp(lut.angles[i0], lut.angles[i1], frac);
    tapeDistance = lerp(lut.distances[i0], lut.distances[i1], frac);
    rPack = lerp(lut.rPacks[i0], lut.rPacks[i1], frac);
    omega = lerp(lut.omegas[i0], lut.omegas[i1], frac);
    tapeSpeed = lerp(lut.tapeSpeeds[i0], lut.tapeSpeeds[i1], frac);
  }

  // True no-slip rolling: translation driven directly by cumulative rotation `reelAngle`
  const startCenterX = config.reelStartX * width;
  const startCenterY = config.reelStartY * height;
  const restCenterX = config.reelCenterX * width;
  const restCenterY = config.reelCenterY * height;

  let reelCenterX = restCenterX;
  let reelCenterY = restCenterY;
  let reelScale = 1;
  let reelOpacity = 1;

  if (t <= lut.t1) {
    const u = clamp(t / lut.t1, 0, 1);
    const eIn = power2Out(u);
    reelCenterX = startCenterX;
    reelCenterY = startCenterY;
    reelScale = lerp(config.reelEnterScaleStart, 1, eIn);
    reelOpacity = lerp(0.25, 1, eIn);
  } else {
    const rollFrac = clamp(reelAngle / Math.max(0.01, lut.thetaRoll), 0, 1);
    const eRoll = Math.sin(rollFrac * Math.PI * 0.5);
    reelCenterX = lerp(startCenterX, restCenterX, eRoll);
    reelCenterY = lerp(startCenterY, restCenterY, eRoll);
    reelScale = 1;
    reelOpacity = 1;
  }

  let phase: ReelPhase = 'dissolve';
  if (t >= lut.t7) {
    phase = 'done';
  } else if (t >= lut.t6) {
    phase = 'crossFade';
  } else if (t >= lut.t5) {
    phase = 'hold';
  } else if (t >= lut.t4) {
    phase = 'pushIn';
  } else if (t >= lut.t3) {
    phase = 'settle';
  } else if (t >= lut.t2) {
    phase = 'steady';
  } else if (t >= lut.t1) {
    phase = reelAngle < lut.thetaRoll ? 'rollToSide' : 'spinUp';
  }

  const focusPoint = {
    x: config.focusX * width,
    y: config.focusY * height,
  };

  const picH = config.picHeightH * height;
  const picW = config.picWidthH * height;
  const pitchPx = config.framePitchH * height;

  const sFrameK = tapeDistance - (lut.targetFrameIndex + 0.5) * pitchPx;
  const activePath = buildTapePath(rPack, width, height, config, {
    x: reelCenterX,
    y: reelCenterY,
  });
  const frameKCenter =
    sFrameK >= 0
      ? (() => {
          const sample = samplePathAtArcLength(activePath, sFrameK);
          return { x: sample.x, y: sample.y };
        })()
      : { x: activePath.sampleX[0], y: activePath.sampleY[0] };

  // Subtle camera drift during steady only (smoothly zeroed at t2 and t3)
  let driftX = 0;
  let driftY = 0;
  if (t > lut.t2 && t < lut.t3) {
    const u = (t - lut.t2) / (lut.t3 - lut.t2);
    const env = Math.sin(Math.PI * u);
    driftX = Math.sin(2 * Math.PI * u) * 0.004 * width * env;
    driftY = Math.cos(Math.PI * u) * 0.003 * height * env * env;
  }

  const zoomEnd = Math.max(width / picW, height / picH);
  let zoom = 1;
  let panX = width * 0.5 + driftX;
  let panY = height * 0.5 + driftY;
  let tintAlpha: number = config.baseTintAlpha;
  let grainAlpha: number = config.grainAlpha;
  let dustAlpha = 1;

  if (t >= lut.t5) {
    zoom = zoomEnd;
    panX = focusPoint.x;
    panY = focusPoint.y;
    tintAlpha = 0;
    grainAlpha = 0;
    dustAlpha = 0;
  } else if (t > lut.t4) {
    const u = (t - lut.t4) / (lut.t5 - lut.t4);
    const eZoom = power3InOut(u);
    const eFade = power2InOut(u);
    zoom = Math.pow(zoomEnd, eZoom);
    const focusScreenX = lerp(focusPoint.x, width * 0.5, eZoom);
    const focusScreenY = lerp(focusPoint.y, height * 0.5, eZoom);
    panX = focusPoint.x - (focusScreenX - width * 0.5) / zoom;
    panY = focusPoint.y - (focusScreenY - height * 0.5) / zoom;
    tintAlpha = config.baseTintAlpha * (1 - eFade);
    grainAlpha = config.grainAlpha * (1 - eFade);
    dustAlpha = 1 - Math.min(1, u * 2.2);
  }

  const picLeftScreen =
    (width * 0.5 + (frameKCenter.x - picW * 0.5 - panX) * zoom) / width;
  const picRightScreen =
    (width * 0.5 + (frameKCenter.x + picW * 0.5 - panX) * zoom) / width;
  const picTopScreen =
    (height * 0.5 + (frameKCenter.y - picH * 0.5 - panY) * zoom) / height;
  const picBottomScreen =
    (height * 0.5 + (frameKCenter.y + picH * 0.5 - panY) * zoom) / height;

  let overlayOpacity = 1;
  if (t >= lut.t7) {
    overlayOpacity = 0;
  } else if (t > lut.t6) {
    overlayOpacity = 1 - power1InOut((t - lut.t6) / (lut.t7 - lut.t6));
  }

  return {
    t,
    phase,
    leaderOpacity,
    reelCenter: { x: reelCenterX, y: reelCenterY },
    reelScale,
    reelOpacity,
    reelAngle,
    omega,
    tapeSpeed,
    tapeDistance,
    rPack,
    zoom,
    pan: { x: panX, y: panY },
    tintAlpha,
    grainAlpha,
    dustAlpha,
    overlayOpacity,
    targetFrameIndex: lut.targetFrameIndex,
    omegaEff: lut.omegaEff,
    sTotal: lut.sTotal,
    sF: activePath.sF,
    focusPoint,
    frameKCenter,
    frameKScreenRect: {
      left: picLeftScreen,
      right: picRightScreen,
      top: picTopScreen,
      bottom: picBottomScreen,
    },
    tRollEnd: lut.tRollEnd,
    tSettleEnd: lut.t4,
    tPushInEnd: lut.t5,
    tHoldEnd: lut.t6,
    tEnd: lut.t7,
  };
}

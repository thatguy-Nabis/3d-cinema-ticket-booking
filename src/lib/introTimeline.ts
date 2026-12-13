import { CAMERA_POSES, HALL, HALL_DERIVED } from '@/config/hall.config';

export type IntroTimelineSample = {
  camera: {
    position: [number, number, number];
    target: [number, number, number];
    fov: number;
  };
  outerDoorAngles: [number, number]; // [viewerLeftRad, viewerRightRad]
  hallDoorAngle: number; // hall side door opening into hall (+z), rad
  leakStrength: number; // 0..1 static angle-driven door spill factor
  lightingMix: number; // 0 (antechamber/vestibule) -> 1 (LOBBY hall lighting)
};

type Vec3Tuple = readonly [number, number, number];

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function lerpScalar(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export const OUTER_DOOR_MAX_RAD = degToRad(105);
export const HALL_DOOR_MAX_RAD = degToRad(90);

export const OUTER_DOOR_SEAM_HALF = 0.002;
export const OUTER_DOOR_LEAF_W = HALL.outerDoorLeafWidth; // 1.0 m
export const HALL_DOOR_FRAME_CLEAR_W = 1.04; // 1.1 m opening - 2 * 0.03 m frame

const DOOR_X = HALL_DERIVED.hallDoorCenterX;
const OUTER_Z = HALL_DERIVED.outerDoorZ;
const FRONT_Z = HALL.frontWallZ;

const ANTECHAMBER_START_POS: Vec3Tuple = [DOOR_X, 1.35, OUTER_Z - 4.1];
const ANTECHAMBER_START_TARGET: Vec3Tuple = [DOOR_X, 1.15, OUTER_Z];
const ANTECHAMBER_START_FOV = 46;

const DOOR_PUSH_POS: Vec3Tuple = [DOOR_X, 1.55, OUTER_Z - 1.6];
const DOOR_PUSH_TARGET: Vec3Tuple = [DOOR_X, 1.55, FRONT_Z - 3.5];
const DOOR_PUSH_FOV = 49;

const VESTIBULE_END_POS: Vec3Tuple = [DOOR_X, 1.65, FRONT_Z - 1.1];
const VESTIBULE_END_TARGET: Vec3Tuple = [DOOR_X, 1.65, FRONT_Z + 4.5];
const VESTIBULE_FOV = 52;

const HALL_ENTRY_POINTS: readonly Vec3Tuple[] = [
  VESTIBULE_END_POS,
  [DOOR_X, 1.65, FRONT_Z],
  [DOOR_X + 0.22, 1.88, 0.85],
  [-5.25, 3.25, 1.85],
  CAMERA_POSES.lobby.position,
];

const HALL_TARGET_POINTS: readonly Vec3Tuple[] = [
  VESTIBULE_END_TARGET,
  [-4.2, 1.75, 7.2],
  CAMERA_POSES.lobby.target,
];

function evalNonuniformCatmullRomAxis(
  x0: number,
  x1: number,
  x2: number,
  x3: number,
  dt0: number,
  dt1: number,
  dt2: number,
  t: number,
): number {
  let t1 = (x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1;
  let t2 = (x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2;
  t1 *= dt1;
  t2 *= dt1;

  const c0 = x1;
  const c1 = t1;
  const c2 = -3 * x1 + 3 * x2 - 2 * t1 - t2;
  const c3 = 2 * x1 - 2 * x2 + t1 + t2;

  const t2Sq = t * t;
  return c0 + c1 * t + c2 * t2Sq + c3 * t2Sq * t;
}

function distSq3(a: Vec3Tuple, b: Vec3Tuple): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
}

/**
 * Pure-TS centripetal Catmull-Rom spline evaluator matching Three.js
 * `CatmullRomCurve3(points, false, 'centripetal', 0.5).getPoint(u)` identically
 * without pulling `three` into the initial client bundle.
 */
function sampleCentripetalSpline(
  points: readonly Vec3Tuple[],
  u: number,
): [number, number, number] {
  const l = points.length;
  const p = (l - 1) * u;
  let intPoint = Math.floor(p);
  let weight = p - intPoint;

  if (weight === 0 && intPoint === l - 1) {
    intPoint = l - 2;
    weight = 1;
  }

  const p0: Vec3Tuple =
    intPoint > 0
      ? points[intPoint - 1]
      : [
          points[0][0] - points[1][0] + points[0][0],
          points[0][1] - points[1][1] + points[0][1],
          points[0][2] - points[1][2] + points[0][2],
        ];
  const p1 = points[intPoint];
  const p2 = points[intPoint + 1];
  const p3: Vec3Tuple =
    intPoint + 2 < l
      ? points[intPoint + 2]
      : [
          points[l - 1][0] - points[l - 2][0] + points[l - 1][0],
          points[l - 1][1] - points[l - 2][1] + points[l - 1][1],
          points[l - 1][2] - points[l - 2][2] + points[l - 1][2],
        ];

  let dt0 = Math.pow(distSq3(p0, p1), 0.25);
  let dt1 = Math.pow(distSq3(p1, p2), 0.25);
  let dt2 = Math.pow(distSq3(p2, p3), 0.25);

  if (dt1 < 1e-4) dt1 = 1.0;
  if (dt0 < 1e-4) dt0 = dt1;
  if (dt2 < 1e-4) dt2 = dt1;

  return [
    evalNonuniformCatmullRomAxis(p0[0], p1[0], p2[0], p3[0], dt0, dt1, dt2, weight),
    evalNonuniformCatmullRomAxis(p0[1], p1[1], p2[1], p3[1], dt0, dt1, dt2, weight),
    evalNonuniformCatmullRomAxis(p0[2], p1[2], p2[2], p3[2], dt0, dt1, dt2, weight),
  ];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function segmentProgress(p: number, start: number, end: number): number {
  if (p <= start) return 0;
  if (p >= end) return 1;
  return (p - start) / (end - start);
}

function easePower2InOut(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function easeSineInOut(t: number): number {
  const x = clamp01(t);
  return -(Math.cos(Math.PI * x) - 1) / 2;
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerpTuple3(
  a: Vec3Tuple,
  b: Vec3Tuple,
  t: number,
): [number, number, number] {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/**
 * Shared hinge kinematics for outer double doors (hinges on outer edges).
 * Camera looks toward +z, so viewer-left hinge is at +x and rotates +angleRad,
 * while viewer-right hinge is at -x and rotates -angleRad; free edges always swing toward +z.
 */
export function getOuterDoorFreeEdgeWorldPos(
  side: 'left' | 'right',
  angleRad: number,
): { x: number; z: number } {
  if (side === 'left') {
    const hingeX = DOOR_X + OUTER_DOOR_SEAM_HALF + OUTER_DOOR_LEAF_W;
    return {
      x: hingeX - OUTER_DOOR_LEAF_W * Math.cos(angleRad),
      z: OUTER_Z + OUTER_DOOR_LEAF_W * Math.sin(angleRad),
    };
  }
  const hingeX = DOOR_X - OUTER_DOOR_SEAM_HALF - OUTER_DOOR_LEAF_W;
  return {
    x: hingeX + OUTER_DOOR_LEAF_W * Math.cos(angleRad),
    z: OUTER_Z + OUTER_DOOR_LEAF_W * Math.sin(angleRad),
  };
}

/**
 * Shared hinge kinematics for the hall side door at bottom-left of the screen.
 * Hinged on the wall side (DOOR_X - HALL_DOOR_FRAME_CLEAR_W / 2) and rotated by -angleRad
 * so its free edge swings strictly into the hall (+z).
 */
export function getHallDoorFreeEdgeWorldPos(angleRad: number): {
  x: number;
  z: number;
} {
  const hingeX = DOOR_X - HALL_DOOR_FRAME_CLEAR_W / 2;
  return {
    x: hingeX + HALL_DOOR_FRAME_CLEAR_W * Math.cos(angleRad),
    z: FRONT_Z + HALL_DOOR_FRAME_CLEAR_W * Math.sin(angleRad),
  };
}

/**
 * Pure scroll-driven timeline mapping progress [0, 1] -> camera + door angles + lighting mix.
 * Zero time or random inputs: identical inputs always produce identical outputs.
 */
export function introTimeline(progress: number): IntroTimelineSample {
  const p = clamp01(progress);

  // Outer double fire doors: viewer-left leads slightly by ~3%
  const leftDoorT = easePower2InOut(segmentProgress(p, 0.02, 0.27));
  const rightDoorT = easePower2InOut(segmentProgress(p, 0.05, 0.3));
  const outerDoorAngles: [number, number] = [
    leftDoorT * OUTER_DOOR_MAX_RAD,
    rightDoorT * OUTER_DOOR_MAX_RAD,
  ];

  // Hall side door swings into auditorium (0.55..0.76), then closes quietly behind camera (0.88..1.0)
  const hallOpenT = easePower2InOut(segmentProgress(p, 0.55, 0.76));
  const hallCloseT = easePower2InOut(segmentProgress(p, 0.88, 1.0));
  const hallDoorAngle =
    p >= 0.88
      ? (1 - hallCloseT) * HALL_DOOR_MAX_RAD
      : hallOpenT * HALL_DOOR_MAX_RAD;

  const avgOuterNorm =
    (outerDoorAngles[0] + outerDoorAngles[1]) / (2 * OUTER_DOOR_MAX_RAD);
  const leakStrength = 0.1 + 0.9 * smoothstep01(0, 1, avgOuterNorm);
  const lightingMix = smoothstep01(0.7, 1.0, p);

  // Camera trajectory
  let position: [number, number, number];
  let target: [number, number, number];
  let fov: number;

  if (p <= 0.02) {
    position = [...ANTECHAMBER_START_POS];
    target = [...ANTECHAMBER_START_TARGET];
    fov = ANTECHAMBER_START_FOV;
  } else if (p < 0.28) {
    const t = easePower2InOut(segmentProgress(p, 0.02, 0.28));
    position = lerpTuple3(ANTECHAMBER_START_POS, DOOR_PUSH_POS, t);
    target = lerpTuple3(ANTECHAMBER_START_TARGET, DOOR_PUSH_TARGET, t);
    fov = lerpScalar(ANTECHAMBER_START_FOV, DOOR_PUSH_FOV, t);
  } else if (p < 0.7) {
    const t = easeSineInOut(segmentProgress(p, 0.28, 0.7));
    position = lerpTuple3(DOOR_PUSH_POS, VESTIBULE_END_POS, t);
    target = lerpTuple3(DOOR_PUSH_TARGET, VESTIBULE_END_TARGET, t);
    fov = lerpScalar(DOOR_PUSH_FOV, VESTIBULE_FOV, t);
  } else if (p < 1.0) {
    const u = easePower2InOut(segmentProgress(p, 0.7, 1.0));
    position = sampleCentripetalSpline(HALL_ENTRY_POINTS, u);
    target = sampleCentripetalSpline(HALL_TARGET_POINTS, u);
    fov = lerpScalar(VESTIBULE_FOV, CAMERA_POSES.lobby.fov, u);
  } else {
    position = [...CAMERA_POSES.lobby.position];
    target = [...CAMERA_POSES.lobby.target];
    fov = CAMERA_POSES.lobby.fov;
  }

  return {
    camera: {
      position,
      target,
      fov,
    },
    outerDoorAngles,
    hallDoorAngle,
    leakStrength,
    lightingMix,
  };
}

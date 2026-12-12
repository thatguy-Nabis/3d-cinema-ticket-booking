import { HALL, HALL_INTERIOR_BOUNDS } from '@/config/hall.config';
import { ALL_SEATS, SEAT_BY_ID, type Seat } from './seatLayout';

const SEATS_BY_ROW_ASC_COL: ReadonlyMap<string, readonly Seat[]> = (() => {
  const map = new Map<string, Seat[]>();
  for (const row of HALL.rows) {
    map.set(row, []);
  }
  for (const seat of ALL_SEATS) {
    map.get(seat.row)?.push(seat);
  }
  for (const rowSeats of map.values()) {
    rowSeats.sort((a, b) => a.layoutCol - b.layoutCol);
  }
  return map;
})();

/**
 * Finds the next available (non-taken) seat along the same row.
 * 'prev' moves left (decreasing layoutCol / decreasing x).
 * 'next' moves right (increasing layoutCol / increasing x).
 * Automatically skips taken seats and Row J's walkway gap (layoutCols 5-6).
 */
export function findAdjacentAvailableSeat(
  currentSeatId: string,
  direction: 'prev' | 'next',
  takenIds: readonly string[],
): Seat | null {
  const current = SEAT_BY_ID.get(currentSeatId);
  if (!current) return null;

  const rowSeats = SEATS_BY_ROW_ASC_COL.get(current.row);
  if (!rowSeats || rowSeats.length === 0) return null;

  const currentIdx = rowSeats.findIndex((s) => s.id === currentSeatId);
  if (currentIdx < 0) return null;

  const takenSet = new Set(takenIds);
  const step = direction === 'prev' ? -1 : 1;

  for (let i = currentIdx + step; i >= 0 && i < rowSeats.length; i += step) {
    const candidate = rowSeats[i];
    if (!takenSet.has(candidate.id)) {
      return candidate;
    }
  }

  return null;
}

/**
 * Clamps a 3D camera position in-place to the interior auditorium bounds.
 */
export function clampPositionToHall(pos: {
  x: number;
  y: number;
  z: number;
}): void {
  if (pos.x < HALL_INTERIOR_BOUNDS.minX) pos.x = HALL_INTERIOR_BOUNDS.minX;
  else if (pos.x > HALL_INTERIOR_BOUNDS.maxX) pos.x = HALL_INTERIOR_BOUNDS.maxX;

  if (pos.y < HALL_INTERIOR_BOUNDS.minY) pos.y = HALL_INTERIOR_BOUNDS.minY;
  else if (pos.y > HALL_INTERIOR_BOUNDS.maxY) pos.y = HALL_INTERIOR_BOUNDS.maxY;

  if (pos.z < HALL_INTERIOR_BOUNDS.minZ) pos.z = HALL_INTERIOR_BOUNDS.minZ;
  else if (pos.z > HALL_INTERIOR_BOUNDS.maxZ) pos.z = HALL_INTERIOR_BOUNDS.maxZ;
}

/**
 * Converts a camera position + look-at target into level-horizon spherical (yaw, pitch).
 */
export function directionToYawPitch(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
): { yaw: number; pitch: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) {
    return { yaw: 0, pitch: 0 };
  }
  const sinPitch = Math.max(-0.999, Math.min(0.999, dy / len));
  return {
    yaw: Math.atan2(dx, dz),
    pitch: Math.asin(sinPitch),
  };
}

/**
 * Signed shortest angular delta from `fromRad` to `toRad` in (-PI, PI],
 * using `tieBreakSign` (+1 or -1) when the angles are nearly opposite (~180 deg).
 */
export function shortestAngleDelta(
  fromRad: number,
  toRad: number,
  tieBreakSign: 1 | -1 = 1,
): number {
  const twoPi = Math.PI * 2;
  let delta = ((toRad - fromRad) % twoPi + twoPi) % twoPi;
  if (delta > Math.PI) delta -= twoPi;
  if (Math.abs(Math.abs(delta) - Math.PI) < 0.04) {
    return tieBreakSign * Math.PI;
  }
  return delta;
}

/**
 * Writes unit direction vector for (yaw, pitch) into `out` without allocating.
 */
export function yawPitchToDirection(
  yaw: number,
  pitch: number,
  out: { x: number; y: number; z: number },
): void {
  const cosPitch = Math.cos(pitch);
  out.x = Math.sin(yaw) * cosPitch;
  out.y = Math.sin(pitch);
  out.z = Math.cos(yaw) * cosPitch;
}

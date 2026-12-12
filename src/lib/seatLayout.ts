import { HALL, HALL_DERIVED } from '@/config/hall.config';
import { tierForRow } from '@/config/pricing.config';
import { mulberry32 } from './rng';

export type Seat = {
  id: string;
  row: string;
  rowIndex: number;
  number: number;
  layoutCol: number;
  position: { x: number; y: number; z: number };
  eye: { x: number; y: number; z: number };
  povTarget: { x: number; y: number; z: number };
  tierId: string;
};

export const TAKEN_SEATS_COUNT = 45;

const ROW_J_LAYOUT_COLS: readonly number[] = [
  1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
];

function roundCoord(value: number): number {
  const rounded = Math.round(value * 1e6) / 1e6;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Single source of truth for all 150 seat positions, numbering, and POV targets.
 * Rows A-I span layout columns 1..15 (seat 15 leftmost, seat 1 rightmost).
 * Row J spans columns 1..4 and 7..17 (2-slot gap at 5..6, 2-seat right overhang).
 */
export function generateSeats(): Seat[] {
  const seats: Seat[] = [];
  const povTarget = {
    x: 0,
    y: roundCoord(HALL_DERIVED.screenCenterY),
    z: 0,
  };

  HALL.rows.forEach((row, rowIndex) => {
    const tierId = tierForRow(row).id;
    const cols: readonly number[] =
      row === 'J'
        ? ROW_J_LAYOUT_COLS
        : Array.from({ length: 15 }, (_, idx) => idx + 1);

    for (const layoutCol of cols) {
      const seatNumber =
        row === 'J'
          ? layoutCol <= 4
            ? 16 - layoutCol
            : 18 - layoutCol
          : 16 - layoutCol;

      const x = roundCoord((layoutCol - HALL.centerColumn) * HALL.seatPitchX);
      const y = roundCoord(rowIndex * HALL.riserRise);
      const z = roundCoord(HALL.frontRowZ + rowIndex * HALL.rowPitchZ);

      seats.push({
        id: `${row}${seatNumber}`,
        row,
        rowIndex,
        number: seatNumber,
        layoutCol,
        position: { x, y, z },
        eye: {
          x,
          y: roundCoord(y + HALL.eyeHeightAboveRiser),
          z,
        },
        povTarget: { ...povTarget },
        tierId,
      });
    }
  });

  return seats;
}

export const ALL_SEATS: readonly Seat[] = generateSeats();

export const SEAT_BY_ID: ReadonlyMap<string, Seat> = new Map(
  ALL_SEATS.map((seat) => [seat.id, seat]),
);

/**
 * Deterministically selects `count` taken seat IDs using center-weighted
 * sampling without replacement.
 */
export function generateTakenSeats(
  seats: readonly Seat[],
  seed: number,
  count: number = TAKEN_SEATS_COUNT,
): string[] {
  const rng = mulberry32(seed);
  const pool = seats.map((seat) => {
    const dx = seat.layoutCol - HALL.centerColumn;
    const dr = seat.rowIndex - 4.5;
    const weight =
      Math.exp(-(dx * dx) / (2 * 3.5 * 3.5)) *
        Math.exp(-(dr * dr) / (2 * 3 * 3)) +
      0.35;
    return { id: seat.id, weight };
  });

  const targetCount = Math.min(count, pool.length);
  const picked: string[] = [];

  for (let i = 0; i < targetCount; i++) {
    let totalWeight = 0;
    for (const item of pool) {
      totalWeight += item.weight;
    }

    let threshold = rng() * totalWeight;
    let chosenIdx = pool.length - 1;
    for (let idx = 0; idx < pool.length; idx++) {
      threshold -= pool[idx].weight;
      if (threshold <= 0) {
        chosenIdx = idx;
        break;
      }
    }

    picked.push(pool[chosenIdx].id);
    // Swap-remove from pool for O(1) removal without preserving order
    pool[chosenIdx] = pool[pool.length - 1];
    pool.pop();
  }

  return picked;
}

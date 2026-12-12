import { describe, expect, it } from 'vitest';
import { HALL } from '@/config/hall.config';
import { SHOWTIMES } from '@/config/showtimes.config';
import { mulberry32 } from '@/lib/rng';
import {
  ALL_SEATS,
  SEAT_BY_ID,
  TAKEN_SEATS_COUNT,
  generateTakenSeats,
} from '@/lib/seatLayout';

describe('mulberry32', () => {
  it('produces identical sequences for the same seed in [0, 1)', () => {
    const rngA = mulberry32(123456);
    const rngB = mulberry32(123456);
    const seqA = Array.from({ length: 20 }, () => rngA());
    const seqB = Array.from({ length: 20 }, () => rngB());

    expect(seqA).toEqual(seqB);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('produces distinct sequences for different seeds', () => {
    const rngA = mulberry32(1);
    const rngB = mulberry32(2);
    const seqA = Array.from({ length: 10 }, () => rngA());
    const seqB = Array.from({ length: 10 }, () => rngB());
    expect(seqA).not.toEqual(seqB);
  });
});

describe('generateTakenSeats', () => {
  it('returns exactly 45 unique valid seat IDs deterministically', () => {
    const first = generateTakenSeats(ALL_SEATS, SHOWTIMES[0].seed);
    const second = generateTakenSeats(ALL_SEATS, SHOWTIMES[0].seed);

    expect(first).toHaveLength(TAKEN_SEATS_COUNT);
    expect(new Set(first).size).toBe(TAKEN_SEATS_COUNT);
    expect(first).toEqual(second);
    for (const id of first) {
      expect(SEAT_BY_ID.has(id)).toBe(true);
    }
  });

  it('produces different patterns for different showtimes', () => {
    const patterns = SHOWTIMES.map((st) =>
      generateTakenSeats(ALL_SEATS, st.seed).join(','),
    );
    expect(new Set(patterns).size).toBe(SHOWTIMES.length);
  });

  it('clusters taken seats toward the center of the hall', () => {
    const centerDist = (seatIds: readonly string[]) => {
      let sum = 0;
      for (const id of seatIds) {
        const seat = SEAT_BY_ID.get(id)!;
        const dx = seat.layoutCol - HALL.centerColumn;
        const dr = seat.rowIndex - 4.5;
        sum += Math.hypot(dx, dr);
      }
      return sum / seatIds.length;
    };

    const allMeanDist = centerDist(ALL_SEATS.map((s) => s.id));
    const takenMeanDist =
      SHOWTIMES.reduce(
        (acc, st) => acc + centerDist(generateTakenSeats(ALL_SEATS, st.seed)),
        0,
      ) / SHOWTIMES.length;

    expect(takenMeanDist).toBeLessThan(allMeanDist);
  });
});

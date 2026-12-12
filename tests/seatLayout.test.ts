import { describe, expect, it } from 'vitest';
import { HALL, HALL_DERIVED } from '@/config/hall.config';
import { generateSeats } from '@/lib/seatLayout';

describe('generateSeats', () => {
  const seats = generateSeats();
  const byId = new Map(seats.map((s) => [s.id, s]));

  it('generates exactly 150 seats with unique IDs', () => {
    expect(seats).toHaveLength(150);
    expect(byId.size).toBe(150);
  });

  it('gives rows A-I 15 seats in columns 1..15 numbered 15..1 left-to-right', () => {
    for (const row of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I']) {
      const rowSeats = seats.filter((s) => s.row === row);
      expect(rowSeats).toHaveLength(15);
      expect(rowSeats.map((s) => s.layoutCol)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
      ]);
      expect(rowSeats.map((s) => s.number)).toEqual([
        15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1,
      ]);
    }
  });

  it('gives row J 15 seats with gap at cols 5-6 and overhang at cols 16-17', () => {
    const rowJ = seats.filter((s) => s.row === 'J');
    expect(rowJ).toHaveLength(15);
    expect(rowJ.some((s) => s.layoutCol === 5 || s.layoutCol === 6)).toBe(false);
    expect(rowJ.map((s) => s.layoutCol)).toEqual([
      1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
    ]);
    expect(rowJ.map((s) => s.id)).toEqual([
      'J15',
      'J14',
      'J13',
      'J12',
      'J11',
      'J10',
      'J9',
      'J8',
      'J7',
      'J6',
      'J5',
      'J4',
      'J3',
      'J2',
      'J1',
    ]);
  });

  it('matches all verification coordinates from spec §5.3', () => {
    const expected: Record<string, { x: number; y: number; z: number }> = {
      A8: { x: 0, y: 0, z: 5.5 },
      A1: { x: 4.76, y: 0, z: 5.5 },
      A15: { x: -4.76, y: 0, z: 5.5 },
      J15: { x: -4.76, y: 3.42, z: 17.65 },
      J1: { x: 6.12, y: 3.42, z: 17.65 },
    };

    for (const [id, coords] of Object.entries(expected)) {
      const seat = byId.get(id);
      expect(seat).toBeDefined();
      expect(seat?.position.x).toBeCloseTo(coords.x, 5);
      expect(seat?.position.y).toBeCloseTo(coords.y, 5);
      expect(seat?.position.z).toBeCloseTo(coords.z, 5);
    }
  });

  it('computes eye height and screen-center povTarget from HALL config', () => {
    const j8 = byId.get('J8');
    expect(j8).toBeDefined();
    expect(j8?.eye.y).toBeCloseTo(
      (j8?.position.y ?? 0) + HALL.eyeHeightAboveRiser,
      5,
    );
    expect(j8?.povTarget.x).toBe(0);
    expect(j8?.povTarget.y).toBeCloseTo(HALL_DERIVED.screenCenterY, 5);
    expect(j8?.povTarget.z).toBe(0);
  });
});

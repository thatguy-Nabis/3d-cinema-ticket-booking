import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CAMERA_POSES,
  HALL,
  HALL_DERIVED,
  HALL_INTERIOR_BOUNDS,
} from '@/config/hall.config';
import { createRowLettersGeometry } from '@/components/scene/builders/createTextures';
import { ALL_SEATS, SEAT_BY_ID } from '@/lib/seatLayout';
import {
  clampPositionToHall,
  directionToYawPitch,
  findAdjacentAvailableSeat,
  shortestAngleDelta,
  yawPitchToDirection,
} from '@/lib/seatNavigation';

function isInsideHall(pos: readonly [number, number, number] | { x: number; y: number; z: number }): boolean {
  const x = Array.isArray(pos) ? pos[0] : (pos as { x: number }).x;
  const y = Array.isArray(pos) ? pos[1] : (pos as { y: number }).y;
  const z = Array.isArray(pos) ? pos[2] : (pos as { z: number }).z;
  return (
    x >= HALL_INTERIOR_BOUNDS.minX &&
    x <= HALL_INTERIOR_BOUNDS.maxX &&
    y >= HALL_INTERIOR_BOUNDS.minY &&
    y <= HALL_INTERIOR_BOUNDS.maxY &&
    z >= HALL_INTERIOR_BOUNDS.minZ &&
    z <= HALL_INTERIOR_BOUNDS.maxZ
  );
}

describe('findAdjacentAvailableSeat', () => {
  it('moves left/right along a row and skips taken seats', () => {
    const taken = ['E9', 'E7'];
    // E8 -> prev (decreasing x / left) skips taken E9 -> E10
    expect(findAdjacentAvailableSeat('E8', 'prev', taken)?.id).toBe('E10');
    // E8 -> next (increasing x / right) skips taken E7 -> E6
    expect(findAdjacentAvailableSeat('E8', 'next', taken)?.id).toBe('E6');
  });

  it('skips Row J walkway gap between J12 and J11', () => {
    expect(findAdjacentAvailableSeat('J12', 'next', [])?.id).toBe('J11');
    expect(findAdjacentAvailableSeat('J11', 'prev', [])?.id).toBe('J12');
  });

  it('returns null at row boundaries when no available seat exists', () => {
    expect(findAdjacentAvailableSeat('A15', 'prev', [])).toBeNull();
    expect(findAdjacentAvailableSeat('A1', 'next', [])).toBeNull();
    expect(findAdjacentAvailableSeat('A14', 'prev', ['A15'])).toBeNull();
  });
});

describe('HALL_INTERIOR_BOUNDS and clampPositionToHall', () => {
  it('contains lobby, map, and every seat eye position inside the hall and faces seats (+z)', () => {
    expect(isInsideHall(CAMERA_POSES.lobby.position)).toBe(true);
    expect(isInsideHall(CAMERA_POSES.map.position)).toBe(true);
    expect(CAMERA_POSES.lobby.target[2]).toBeGreaterThan(
      CAMERA_POSES.lobby.position[2],
    );
    expect(CAMERA_POSES.map.target[2]).toBeGreaterThan(
      CAMERA_POSES.map.position[2],
    );
    for (const seat of ALL_SEATS) {
      expect(isInsideHall(seat.eye)).toBe(true);
    }
  });

  it('clamps out-of-bounds scroll/orbit coordinates back inside the auditorium', () => {
    const pos = { x: -20, y: 15, z: 40 };
    clampPositionToHall(pos);
    expect(isInsideHall(pos)).toBe(true);
    expect(pos.x).toBe(HALL_INTERIOR_BOUNDS.minX);
    expect(pos.y).toBe(HALL_INTERIOR_BOUNDS.maxY);
    expect(pos.z).toBe(HALL_INTERIOR_BOUNDS.maxZ);
  });
});

describe('SEAT_POV headrest framing (§8.6)', () => {
  it('frames row-ahead headrests in the 12-15% bottom band for middle rows D-G without hiding the screen bottom', () => {
    const halfFovRad = ((CAMERA_POSES.povFov / 2) * Math.PI) / 180;
    const tanHalfFov = Math.tan(halfFovRad);
    const backrestLeanZ = 0.35;

    const middleRows = ['D', 'E', 'F', 'G'] as const;
    const fractions: number[] = [];

    for (const row of middleRows) {
      const seat = SEAT_BY_ID.get(`${row}8`)!;
      const aheadRow = HALL.rows[seat.rowIndex - 1];
      const aheadSeat = SEAT_BY_ID.get(`${aheadRow}8`)!;

      const lookPitch = Math.atan2(
        seat.povTarget.y - seat.eye.y,
        seat.eye.z - seat.povTarget.z,
      );
      const headrestTopY = aheadSeat.position.y + HALL.headrestTopAboveRiser;
      const headrestZ = aheadSeat.position.z + backrestLeanZ;
      const hrPitch = Math.atan2(
        headrestTopY - seat.eye.y,
        seat.eye.z - headrestZ,
      );
      const ndcY = Math.tan(hrPitch - lookPitch) / tanHalfFov;
      const bottomFraction = (1 + ndcY) / 2;
      fractions.push(bottomFraction);

      const screenBottomPitch = Math.atan2(
        HALL.screenBottomAboveRowA - seat.eye.y,
        seat.eye.z,
      );
      expect(hrPitch).toBeLessThan(screenBottomPitch);
    }

    const meanFraction =
      fractions.reduce((sum, v) => sum + v, 0) / fractions.length;
    expect(meanFraction).toBeGreaterThanOrEqual(0.12);
    expect(meanFraction).toBeLessThanOrEqual(0.15);

    // Also verify worst-case back row J never occludes screen bottom edge
    const j8 = SEAT_BY_ID.get('J8')!;
    const i8 = SEAT_BY_ID.get('I8')!;
    const jHrPitch = Math.atan2(
      i8.position.y + HALL.headrestTopAboveRiser - j8.eye.y,
      j8.eye.z - (i8.position.z + backrestLeanZ),
    );
    const jScreenBottomPitch = Math.atan2(
      HALL.screenBottomAboveRowA - j8.eye.y,
      j8.eye.z,
    );
    expect(jHrPitch).toBeLessThan(jScreenBottomPitch);
  });
});

describe('Spherical look interpolation helpers', () => {
  it('round-trips directionToYawPitch and yawPitchToDirection accurately', () => {
    const from = { x: 0.6, y: 5.3, z: 1.35 };
    const to = { x: 0.6, y: 1.9, z: 9.2 };
    const { yaw, pitch } = directionToYawPitch(from, to);

    const dir = { x: 0, y: 0, z: 0 };
    yawPitchToDirection(yaw, pitch, dir);

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz);

    expect(dir.x).toBeCloseTo(dx / len, 5);
    expect(dir.y).toBeCloseTo(dy / len, 5);
    expect(dir.z).toBeCloseTo(dz / len, 5);
  });

  it('computes shortest angle delta cleanly including 180-degree turns with tie-break sign', () => {
    expect(shortestAngleDelta(0, 0.5)).toBeCloseTo(0.5, 5);
    expect(shortestAngleDelta(0.2, -0.3)).toBeCloseTo(-0.5, 5);
    expect(shortestAngleDelta(0, Math.PI, -1)).toBeCloseTo(-Math.PI, 5);
    expect(shortestAngleDelta(0, Math.PI, 1)).toBeCloseTo(Math.PI, 5);
  });
});

describe('createRowLettersGeometry orientation', () => {
  it('faces the front MAP camera with non-mirrored left-to-right UVs', () => {
    const geom = createRowLettersGeometry(
      -(HALL.seatBlockWidth / 2) - 0.55,
      HALL.seatBlockWidth / 2 + 0.55,
      HALL.seatBlockWidth / 2 + HALL_DERIVED.rowJOverhangRight + 0.55,
    );

    const cam = new THREE.PerspectiveCamera(CAMERA_POSES.map.fov, 16 / 9, 0.1, 80);
    cam.position.set(...CAMERA_POSES.map.position);
    cam.lookAt(...CAMERA_POSES.map.target);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    const pos = geom.attributes.position;
    const nrm = geom.attributes.normal;
    const uv = geom.attributes.uv;
    const index = geom.index;
    expect(index).not.toBeNull();
    // Merged geometry has 20 indexed quads (4 vertices & 6 indices per quad)
    expect(pos.count).toBe(20 * 4);
    expect(index!.count).toBe(20 * 6);

    for (let q = 0; q < 20; q++) {
      const base = q * 6;
      // PlaneGeometry quad vertices in triangle 0:
      // 0: top-left (u0, v=1), 1: bottom-left (u0, v=0), 2: top-right (u1, v=1)
      const tlIdx = index!.getX(base + 0);
      const blIdx = index!.getX(base + 1);
      const trIdx = index!.getX(base + 2);

      const tlPos = new THREE.Vector3().fromBufferAttribute(pos, tlIdx);
      const blPos = new THREE.Vector3().fromBufferAttribute(pos, blIdx);
      const trPos = new THREE.Vector3().fromBufferAttribute(pos, trIdx);

      const normal = new THREE.Vector3().fromBufferAttribute(nrm, tlIdx);
      const toCam = cam.position.clone().sub(tlPos).normalize();
      expect(normal.dot(toCam)).toBeGreaterThan(0);

      const tlNdc = tlPos.clone().project(cam);
      const blNdc = blPos.clone().project(cam);
      const trNdc = trPos.clone().project(cam);

      expect(uv.getX(trIdx)).toBeGreaterThan(uv.getX(tlIdx));
      expect(trNdc.x).toBeGreaterThan(tlNdc.x);
      expect(tlNdc.y).toBeGreaterThan(blNdc.y);
    }

    geom.dispose();
  });
});

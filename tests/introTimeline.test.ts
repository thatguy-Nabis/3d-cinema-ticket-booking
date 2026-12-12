import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CAMERA_POSES, HALL, HALL_DERIVED } from '@/config/hall.config';
import {
  getHallDoorFreeEdgeWorldPos,
  getOuterDoorFreeEdgeWorldPos,
  HALL_DOOR_MAX_RAD,
  introTimeline,
  OUTER_DOOR_MAX_RAD,
} from '@/lib/introTimeline';

describe('introTimeline & door kinematics', () => {
  it('is a pure function returning identical output for identical progress', () => {
    for (const p of [0, 0.02, 0.15, 0.45, 0.72, 0.9, 1]) {
      expect(introTimeline(p)).toEqual(introTimeline(p));
    }
  });

  it('holds completely still over 0..0.02 and equals CAMERA_POSES.lobby at progress 1', () => {
    const start = introTimeline(0);
    const hold = introTimeline(0.02);
    expect(hold).toEqual(start);
    expect(start.outerDoorAngles).toEqual([0, 0]);
    expect(start.hallDoorAngle).toBe(0);

    const end = introTimeline(1);
    expect(end.camera.position).toEqual([...CAMERA_POSES.lobby.position]);
    expect(end.camera.target).toEqual([...CAMERA_POSES.lobby.target]);
    expect(end.camera.fov).toBe(CAMERA_POSES.lobby.fov);
    expect(end.lightingMix).toBe(1);
    expect(end.hallDoorAngle).toBe(0);
  });

  it('swings both outer leaves away from the camera (+z) without intersecting frame or camera', () => {
    const testAnglesDeg = [0, 45, 90, 105];
    for (const side of ['left', 'right'] as const) {
      const zValues = testAnglesDeg.map(
        (deg) =>
          getOuterDoorFreeEdgeWorldPos(side, THREE.MathUtils.degToRad(deg)).z,
      );
      expect(zValues[0]).toBeCloseTo(HALL_DERIVED.outerDoorZ, 5);
      expect(zValues[1]).toBeGreaterThan(zValues[0]);
      expect(zValues[2]).toBeGreaterThan(zValues[1]);
      // 105 deg still stays on +z vestibule side (never crosses frame back into antechamber)
      expect(zValues[3]).toBeGreaterThan(HALL_DERIVED.outerDoorZ);
    }

    // Also verify monotonic swing progress across timeline opening phase
    const openSample = introTimeline(0.3);
    expect(openSample.outerDoorAngles[0]).toBeCloseTo(OUTER_DOOR_MAX_RAD, 5);
    expect(openSample.outerDoorAngles[1]).toBeCloseTo(OUTER_DOOR_MAX_RAD, 5);
  });

  it('swings hall side door into the hall (+z) without hitting left front return', () => {
    const angles = [0, 45, 90].map((deg) => THREE.MathUtils.degToRad(deg));
    const edges = angles.map((rad) => getHallDoorFreeEdgeWorldPos(rad));

    expect(edges[0].z).toBeCloseTo(HALL.frontWallZ, 5);
    expect(edges[1].z).toBeGreaterThan(edges[0].z);
    expect(edges[2].z).toBeGreaterThan(edges[1].z);

    // Free edge never clips west of its own wall jamb (xLeft + doorWallMargin)
    const minValidX = HALL_DERIVED.xLeft + HALL.doorWallMargin;
    for (const edge of edges) {
      expect(edge.x).toBeGreaterThanOrEqual(minValidX);
    }
    expect(introTimeline(0.76).hallDoorAngle).toBeCloseTo(HALL_DOOR_MAX_RAD, 5);
  });

  it('maintains >= 0.25 m clearance from walls, ceiling, floor, and doorways across 200 samples', () => {
    const doorX = HALL_DERIVED.hallDoorCenterX;
    const outerZ = HALL_DERIVED.outerDoorZ;
    const frontZ = HALL.frontWallZ;
    const anteMinZ = outerZ - HALL.antechamberDepth;
    const vestHalfW = HALL.vestibuleWidth / 2;
    const anteHalfW = HALL.antechamberWidth / 2;
    const hallMinX = HALL_DERIVED.xLeft;
    const hallMaxX = HALL_DERIVED.xRight;

    const samples = 200;
    for (let i = 0; i < samples; i++) {
      const p = i / (samples - 1);
      const s = introTimeline(p);
      const [x, y, z] = s.camera.position;

      expect(y).toBeGreaterThanOrEqual(0.25);

      if (z < outerZ - 0.1) {
        // Inside antechamber
        expect(z).toBeGreaterThanOrEqual(anteMinZ + 0.25);
        expect(x).toBeGreaterThanOrEqual(doorX - anteHalfW + 0.25);
        expect(x).toBeLessThanOrEqual(doorX + anteHalfW - 0.25);
        expect(y).toBeLessThanOrEqual(HALL.antechamberHeight - 0.25);
      } else if (z <= frontZ - 0.1) {
        // Passing outer doorway or inside vestibule
        if (Math.abs(z - outerZ) <= 0.12) {
          // Outer doors must already be wide open when crossing door plane
          expect(s.outerDoorAngles[0]).toBeGreaterThan(Math.PI / 2);
          expect(s.outerDoorAngles[1]).toBeGreaterThan(Math.PI / 2);
          expect(x).toBeGreaterThanOrEqual(doorX - HALL.outerDoorLeafWidth + 0.25);
          expect(x).toBeLessThanOrEqual(doorX + HALL.outerDoorLeafWidth - 0.25);
          expect(y).toBeLessThanOrEqual(HALL.outerDoorHeight - 0.25);
        }
        expect(x).toBeGreaterThanOrEqual(doorX - vestHalfW + 0.25);
        expect(x).toBeLessThanOrEqual(doorX + vestHalfW - 0.25);
        expect(y).toBeLessThanOrEqual(HALL.vestibuleHeight - 0.25);
      } else if (z < frontZ + 0.12) {
        // Crossing front-wall side doorway
        expect(s.hallDoorAngle).toBeGreaterThan(Math.PI * 0.42);
        expect(x).toBeGreaterThanOrEqual(doorX - HALL.doorWidth / 2 + 0.25);
        expect(x).toBeLessThanOrEqual(doorX + HALL.doorWidth / 2 - 0.25);
        expect(y).toBeLessThanOrEqual(HALL.doorHeight - 0.25);
      } else {
        // Inside main auditorium
        expect(x).toBeGreaterThanOrEqual(hallMinX + 0.25);
        expect(x).toBeLessThanOrEqual(hallMaxX - 0.25);
        expect(y).toBeLessThanOrEqual(HALL.ceilingHeight - 0.25);
      }
    }
  });

  it('keeps required gap between hall front-left door and curved screen masking border', () => {
    const doorRightEdge = HALL_DERIVED.hallDoorCenterX + HALL.doorWidth / 2;
    const screenLeftBorderEdge =
      -HALL_DERIVED.screenWidth / 2 - HALL_DERIVED.screenBorderWidth;
    expect(screenLeftBorderEdge - doorRightEdge).toBeGreaterThanOrEqual(
      HALL.doorToScreenGap,
    );
    expect(HALL_DERIVED.mirroredDoorCenterX + HALL.doorWidth / 2).toBeLessThan(
      HALL_DERIVED.xRight - 0.25,
    );
  });
});

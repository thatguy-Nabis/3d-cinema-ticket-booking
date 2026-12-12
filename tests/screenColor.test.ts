import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CAMERA_POSES, HALL, HALL_DERIVED } from '@/config/hall.config';
import {
  computeScreenBounceColor,
  NEUTRAL_SCREEN_FALLBACK,
} from '@/lib/screenColor';
import { SEAT_BY_ID } from '@/lib/seatLayout';
import {
  createCurvedMaskingBorderGeometry,
  createCurvedScreenGeometry,
  createCurvedStagePlatformGeometry,
  createCurvedStageStripGeometry,
} from '@/components/scene/builders/createScreenGeometry';

describe('computeScreenBounceColor', () => {
  it('caps saturation <= 0.45 and blends 40% toward neutral to avoid monochrome blue washes', () => {
    const out = new THREE.Color();
    computeScreenBounceColor(0.0, 0.25, 1.0, out);

    const hsl = { h: 0, s: 0, l: 0 };
    out.getHSL(hsl);

    expect(hsl.s).toBeLessThanOrEqual(0.45);
    expect(out.r).toBeGreaterThan(0.1);
    expect(out.b).toBeGreaterThan(out.r);
  });

  it('tracks warm vs cool footage changes without crossing neutral limits', () => {
    const cool = computeScreenBounceColor(0.05, 0.35, 0.95, new THREE.Color());
    const warm = computeScreenBounceColor(0.95, 0.58, 0.12, new THREE.Color());

    expect(cool.b).toBeGreaterThan(cool.r);
    expect(warm.r).toBeGreaterThan(warm.b);

    const warmHsl = { h: 0, s: 0, l: 0 };
    warm.getHSL(warmHsl);
    expect(warmHsl.s).toBeLessThanOrEqual(0.45);

    const neutralOut = computeScreenBounceColor(0.5, 0.5, 0.5, new THREE.Color());
    expect(neutralOut.r).toBeCloseTo(neutralOut.g, 2);
    expect(NEUTRAL_SCREEN_FALLBACK.getHexString()).toBe('e8e8ee');
  });
});

describe('Screen assembly geometries and clearances', () => {
  it('builds a 96x24 curved screen geometry matching scaled HALL_DERIVED bounds', () => {
    const screen = createCurvedScreenGeometry();
    expect(screen.attributes.position).toBeDefined();
    expect(screen.attributes.normal).toBeDefined();
    expect(screen.attributes.uv).toBeDefined();
    expect(screen.index).not.toBeNull();
    expect(screen.index!.count / 3).toBe(96 * 24 * 2);

    screen.computeBoundingBox();
    const box = screen.boundingBox!;
    expect(box.max.x - box.min.x).toBeCloseTo(HALL_DERIVED.screenWidth, 2);
    expect(box.max.y - box.min.y).toBeCloseTo(HALL_DERIVED.screenHeight, 2);
    screen.dispose();
  });

  it('maintains >= 0.6 m ceiling soffit clearance and >= 0.5 m side return clearance', () => {
    const soffitBottomY = HALL.ceilingHeight - 0.4;
    const screenTopY = HALL.screenBottomAboveRowA + HALL_DERIVED.screenHeight;
    expect(soffitBottomY - screenTopY).toBeGreaterThanOrEqual(0.6);

    const leftWallX = -(HALL.seatBlockWidth / 2) - HALL.sideMargin;
    const leftReturnInnerX = leftWallX + 0.3;
    const screenLeftEdgeX = -HALL_DERIVED.screenWidth / 2;
    const borderLeftEdgeX =
      -HALL_DERIVED.screenWidth / 2 - HALL_DERIVED.screenBorderWidth;
    expect(screenLeftEdgeX - leftReturnInnerX).toBeGreaterThanOrEqual(0.5);
    expect(borderLeftEdgeX - leftReturnInnerX).toBeGreaterThanOrEqual(0.5);
  });

  it('builds proportional curved masking border and 0.22 m stage platform', () => {
    const border = createCurvedMaskingBorderGeometry();
    expect(border.attributes.position).toBeDefined();
    expect(border.attributes.normal).toBeDefined();
    expect(border.attributes.uv).toBeDefined();
    border.computeBoundingBox();
    expect(border.boundingBox!.max.x - border.boundingBox!.min.x).toBeCloseTo(
      HALL_DERIVED.screenWidth + HALL_DERIVED.screenBorderWidth * 2,
      2,
    );
    border.dispose();

    const stage = createCurvedStagePlatformGeometry();
    expect(stage.attributes.position).toBeDefined();
    expect(stage.attributes.normal).toBeDefined();
    expect(stage.attributes.uv).toBeDefined();
    stage.computeBoundingBox();
    expect(stage.boundingBox!.min.y).toBeCloseTo(0, 3);
    expect(stage.boundingBox!.max.y).toBeCloseTo(0.22, 3);
    expect(stage.boundingBox!.max.x - stage.boundingBox!.min.x).toBeCloseTo(
      HALL_DERIVED.screenStageWidth,
      2,
    );
    stage.dispose();

    const strip = createCurvedStageStripGeometry();
    expect(strip.attributes.position.count).toBeGreaterThan(0);
    strip.dispose();
  });

  it('frames the entire scaled screen inside POV from rows D-J at 60 deg FOV', () => {
    const halfW = HALL_DERIVED.screenWidth / 2;
    const bottomY = HALL.screenBottomAboveRowA;
    const topY = bottomY + HALL_DERIVED.screenHeight;
    const edgeZ = 0.04 + HALL_DERIVED.screenCurveDepth;
    const points = [
      new THREE.Vector3(-halfW, bottomY, edgeZ),
      new THREE.Vector3(halfW, bottomY, edgeZ),
      new THREE.Vector3(-halfW, topY, edgeZ),
      new THREE.Vector3(halfW, topY, edgeZ),
      new THREE.Vector3(0, bottomY, 0.04),
      new THREE.Vector3(0, topY, 0.04),
    ];

    for (const id of ['D8', 'D1', 'E8', 'J8', 'J1'] as const) {
      const seat = SEAT_BY_ID.get(id)!;
      const cam = new THREE.PerspectiveCamera(CAMERA_POSES.povFov, 16 / 9, 0.1, 80);
      cam.position.set(seat.eye.x, seat.eye.y, seat.eye.z);
      cam.lookAt(seat.povTarget.x, seat.povTarget.y, seat.povTarget.z);
      cam.updateMatrixWorld(true);
      cam.updateProjectionMatrix();

      for (const pt of points) {
        const p = pt.clone().project(cam);
        expect(p.x).toBeGreaterThanOrEqual(-0.98);
        expect(p.x).toBeLessThanOrEqual(0.98);
        expect(p.y).toBeGreaterThanOrEqual(-0.98);
        expect(p.y).toBeLessThanOrEqual(0.98);
      }
    }
  });
});

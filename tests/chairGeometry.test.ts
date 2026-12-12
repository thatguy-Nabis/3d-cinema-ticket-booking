import { describe, expect, it } from 'vitest';
import { HALL } from '@/config/hall.config';
import {
  CHAIR_CUSHION_BOTTOM_Y,
  createChairGeometry,
} from '@/components/scene/builders/createChairGeometry';

describe('createChairGeometry', () => {
  it('builds a valid merged BufferGeometry with tint mask & UVs for standard and wide variants', () => {
    for (const variant of ['standard', 'wide'] as const) {
      const geometry = createChairGeometry(variant);
      expect(geometry.attributes.position).toBeDefined();
      expect(geometry.attributes.normal).toBeDefined();
      expect(geometry.attributes.uv).toBeDefined();
      expect(geometry.attributes.color).toBeDefined();
      expect(geometry.attributes.aTintMask).toBeDefined();
      expect(geometry.attributes.position.count).toBeGreaterThan(0);

      const maskArr = geometry.attributes.aTintMask.array as Float32Array;
      let minMask = Infinity;
      let maxMask = -Infinity;
      for (let i = 0; i < maskArr.length; i++) {
        if (maskArr[i] < minMask) minMask = maskArr[i];
        if (maskArr[i] > maxMask) maxMask = maskArr[i];
      }
      expect(minMask).toBe(0);
      expect(maxMask).toBeGreaterThan(0.9);

      const triangles = geometry.attributes.position.count / 3;
      expect(triangles).toBeGreaterThanOrEqual(1200);
      expect(triangles).toBeLessThanOrEqual(2100);
      // 150 instances must stay under the 300k chair triangle budget
      expect(triangles * 150).toBeLessThan(300_000);

      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      const expectedTop = HALL.headrestTopAboveRiser - CHAIR_CUSHION_BOTTOM_Y;
      expect(box.max.y).toBeCloseTo(expectedTop, 2);
      expect(box.min.y).toBeCloseTo(-CHAIR_CUSHION_BOTTOM_Y, 2);

      geometry.dispose();
    }
  });
});

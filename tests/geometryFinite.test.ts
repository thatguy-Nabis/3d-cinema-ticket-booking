import { describe, expect, it } from 'vitest';
import { createChairGeometry } from '@/components/scene/builders/createChairGeometry';
import {
  createCurvedMaskingBorderGeometry,
  createCurvedScreenGeometry,
  createCurvedStagePlatformGeometry,
  createCurvedStageStripGeometry,
} from '@/components/scene/builders/createScreenGeometry';
import {
  createRowLettersGeometry,
  createVerticalGradientBoxGeometry,
} from '@/components/scene/builders/createTextures';
import type * as THREE from 'three';

function assertAllAttributesFinite(geom: THREE.BufferGeometry): void {
  for (const [name, attr] of Object.entries(geom.attributes)) {
    const arr = attr.array as ArrayLike<number>;
    for (let i = 0; i < arr.length; i++) {
      expect(
        Number.isFinite(arr[i]),
        `Attribute "${name}" at index ${i} was non-finite (${arr[i]})`,
      ).toBe(true);
    }
  }
  const nrm = geom.attributes.normal;
  if (nrm) {
    for (let i = 0; i < nrm.count; i++) {
      const lenSq =
        nrm.getX(i) ** 2 + nrm.getY(i) ** 2 + nrm.getZ(i) ** 2;
      expect(lenSq, `Zero-length normal at vertex ${i}`).toBeGreaterThan(1e-8);
    }
  }
}

describe('Procedural geometry finite-value invariants (Part 3.2)', () => {
  it('verifies chair, screen, border, stage, gradient wall, and row-letter geometries have finite attributes and valid normals', () => {
    const geometries = [
      createChairGeometry('standard'),
      createChairGeometry('wide'),
      createCurvedScreenGeometry(),
      createCurvedMaskingBorderGeometry(),
      createCurvedStagePlatformGeometry(),
      createCurvedStageStripGeometry(),
      createVerticalGradientBoxGeometry(1, 2, 1, 0.8, 1.05),
      createRowLettersGeometry(-5.65, 5.65, 7.0),
    ];

    for (const geom of geometries) {
      assertAllAttributesFinite(geom);
      geom.dispose();
    }
  });
});

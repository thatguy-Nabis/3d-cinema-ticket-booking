import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HALL_DERIVED } from '@/config/hall.config';

/**
 * Shared parabolic wrap depth (in +z toward audience) for the curved screen
 * and matching architectural masking border.
 */
export function screenCurveZ(
  x: number,
  halfWidth: number = HALL_DERIVED.screenWidth / 2,
  curveDepth: number = HALL_DERIVED.screenCurveDepth,
): number {
  const normX = halfWidth > 0 ? x / halfWidth : 0;
  return curveDepth * normX * normX;
}

/**
 * Parabolic curved screen geometry wrapping gently toward the audience (+z)
 * at its left and right edges (96x24 tessellation).
 */
export function createCurvedScreenGeometry(
  width: number = HALL_DERIVED.screenWidth,
  height: number = HALL_DERIVED.screenHeight,
  curveDepth: number = HALL_DERIVED.screenCurveDepth,
  segmentsX = 96,
  segmentsY = 24,
): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(width, height, segmentsX, segmentsY);
  const pos = geometry.attributes.position;
  const halfWidth = width / 2;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    pos.setZ(i, screenCurveZ(x, halfWidth, curveDepth));
  }

  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function clampRoundedOuter(
  x: number,
  y: number,
  outerHalfW: number,
  outerHalfH: number,
  cornerRadius: number,
): [number, number] {
  const r = Math.min(cornerRadius, outerHalfW * 0.4, outerHalfH * 0.4);
  const cx = outerHalfW - r;
  const cy = outerHalfH - r;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  if (ax > cx && ay > cy) {
    const dx = ax - cx;
    const dy = ay - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > r && dist > 1e-6) {
      const s = r / dist;
      return [
        Math.sign(x) * (cx + dx * s),
        Math.sign(y) * (cy + dy * s),
      ];
    }
  }
  return [x, y];
}

function buildCurvedStripGrid(
  xs: number[],
  ys: number[],
  innerHalfW: number,
  outerHalfW: number,
  outerHalfH: number,
  cornerRadius: number,
  zBias: number,
): THREE.BufferGeometry {
  const nx = xs.length;
  const ny = ys.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const [rx, ry] = clampRoundedOuter(
        xs[ix],
        ys[iy],
        outerHalfW,
        outerHalfH,
        cornerRadius,
      );
      const z = screenCurveZ(rx, innerHalfW) + zBias;
      positions.push(rx, ry, z);
      uvs.push(rx * 0.35 + 0.5, ry * 0.35 + 0.5);
    }
  }

  for (let iy = 0; iy < ny - 1; iy++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const a = iy * nx + ix;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Tailored continuous curved black velvet masking border hugging the screen's
 * parabolic curve with a beveled ~0.04 m outer corner and zero gaps or seams.
 */
export function createCurvedMaskingBorderGeometry(
  borderWidth = HALL_DERIVED.screenBorderWidth,
  depth = 0.08,
  cornerRadius = 0.04,
): THREE.BufferGeometry {
  const innerHalfW = HALL_DERIVED.screenWidth / 2;
  const innerHalfH = HALL_DERIVED.screenHeight / 2;
  const outerHalfW = innerHalfW + borderWidth;
  const outerHalfH = innerHalfH + borderWidth;
  // Tuck inner edge slightly behind the screen perimeter to eliminate hairline seams
  const seamInW = innerHalfW - 0.008;
  const seamInH = innerHalfH - 0.008;
  const zBias = -0.004;

  const xTop: number[] = [];
  const segH = 96;
  for (let i = 0; i <= segH; i++) {
    xTop.push(-outerHalfW + (i / segH) * (outerHalfW * 2));
  }

  const xSideLeft = [-outerHalfW, -outerHalfW + 0.025, -seamInW];
  const xSideRight = [seamInW, outerHalfW - 0.025, outerHalfW];
  const ySide: number[] = [];
  const segV = 16;
  for (let i = 0; i <= segV; i++) {
    ySide.push(-seamInH + (i / segV) * (seamInH * 2));
  }

  const parts: THREE.BufferGeometry[] = [
    // Top curved rail
    buildCurvedStripGrid(
      xTop,
      [seamInH, outerHalfH - 0.02, outerHalfH],
      innerHalfW,
      outerHalfW,
      outerHalfH,
      cornerRadius,
      zBias,
    ),
    // Bottom curved rail
    buildCurvedStripGrid(
      xTop,
      [-outerHalfH, -outerHalfH + 0.02, -seamInH],
      innerHalfW,
      outerHalfW,
      outerHalfH,
      cornerRadius,
      zBias,
    ),
    // Left stile
    buildCurvedStripGrid(
      xSideLeft,
      ySide,
      innerHalfW,
      outerHalfW,
      outerHalfH,
      cornerRadius,
      zBias,
    ),
    // Right stile
    buildCurvedStripGrid(
      xSideRight,
      ySide,
      innerHalfW,
      outerHalfW,
      outerHalfH,
      cornerRadius,
      zBias,
    ),
  ];

  // Outer perimeter bevel/return skirt back toward the paneled front wall
  const perimeter: Array<[number, number]> = [];
  for (let i = 0; i <= segH; i++) {
    perimeter.push([-outerHalfW + (i / segH) * (outerHalfW * 2), outerHalfH]);
  }
  for (let i = 1; i <= segV; i++) {
    perimeter.push([outerHalfW, outerHalfH - (i / segV) * (outerHalfH * 2)]);
  }
  for (let i = 1; i <= segH; i++) {
    perimeter.push([outerHalfW - (i / segH) * (outerHalfW * 2), -outerHalfH]);
  }
  for (let i = 1; i < segV; i++) {
    perimeter.push([-outerHalfW, -outerHalfH + (i / segV) * (outerHalfH * 2)]);
  }

  const ringCount = perimeter.length;
  const skirtPos: number[] = [];
  const skirtUvs: number[] = [];
  const skirtIndices: number[] = [];

  for (let i = 0; i < ringCount; i++) {
    const [rx, ry] = clampRoundedOuter(
      perimeter[i][0],
      perimeter[i][1],
      outerHalfW,
      outerHalfH,
      cornerRadius,
    );
    const zFront = screenCurveZ(rx, innerHalfW) + zBias;
    const zBack = zFront - depth;
    const u = i / ringCount;

    skirtPos.push(rx, ry, zFront);
    skirtUvs.push(u, 1);
    skirtPos.push(rx, ry, zBack);
    skirtUvs.push(u, 0);
  }

  for (let i = 0; i < ringCount; i++) {
    const next = (i + 1) % ringCount;
    const a = i * 2;
    const b = i * 2 + 1;
    const c = next * 2;
    const d = next * 2 + 1;
    skirtIndices.push(a, b, d, a, d, c);
  }

  const skirtGeom = new THREE.BufferGeometry();
  skirtGeom.setAttribute('position', new THREE.Float32BufferAttribute(skirtPos, 3));
  skirtGeom.setAttribute('uv', new THREE.Float32BufferAttribute(skirtUvs, 2));
  skirtGeom.setIndex(skirtIndices);
  skirtGeom.computeVertexNormals();
  parts.push(skirtGeom);

  const nonIndexedParts = parts.map((p) => {
    const ni = p.index ? p.toNonIndexed() : p;
    if (ni !== p) p.dispose();
    return ni;
  });

  const merged = mergeGeometries(nonIndexedParts, false);
  for (const p of nonIndexedParts) p.dispose();
  if (!merged) {
    throw new Error('Failed to merge curved masking border geometry');
  }

  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function stageFrontZ(x: number, frontDepth: number): number {
  const halfScreen = HALL_DERIVED.screenWidth / 2;
  const clamped = THREE.MathUtils.clamp(x, -halfScreen, halfScreen);
  const extra = Math.abs(x) - Math.abs(clamped);
  const curve = screenCurveZ(
    clamped,
    halfScreen,
    HALL_DERIVED.screenCurveDepth * 0.72,
  );
  return frontDepth + curve + extra * 0.14;
}

/**
 * Low curved stage platform sitting flush against the front wall with a
 * rounded 3 cm beveled front lip following the screen's arc.
 */
export function createCurvedStagePlatformGeometry(
  width: number = HALL_DERIVED.screenStageWidth,
  height: number = 0.22,
  frontDepth: number = 0.62,
  backZ: number = -0.35,
  bevelRadius: number = 0.03,
  segments: number = 64,
): THREE.BufferGeometry {
  const halfW = width / 2;
  const parts: THREE.BufferGeometry[] = [];

  // Profile across Y-Z (5 vertices per X slice: back-top -> bevel lip -> front-bottom)
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const profileStride = 5;

  for (let ix = 0; ix <= segments; ix++) {
    const t = ix / segments;
    const x = -halfW + t * width;
    const zF = stageFrontZ(x, frontDepth);

    const pts: Array<[number, number, number]> = [
      [height, backZ, 0],
      [height, zF - bevelRadius, 0.75],
      [height - bevelRadius * 0.293, zF - bevelRadius * 0.293, 0.86],
      [height - bevelRadius, zF, 0.94],
      [0, zF, 1],
    ];

    for (const [py, pz, vCoord] of pts) {
      positions.push(x, py, pz);
      uvs.push(t, vCoord);
    }
  }

  for (let ix = 0; ix < segments; ix++) {
    for (let ip = 0; ip < profileStride - 1; ip++) {
      const a = ix * profileStride + ip;
      const b = (ix + 1) * profileStride + ip;
      const c = a + 1;
      const d = b + 1;
      indices.push(a, c, d, a, d, b);
    }
  }

  const shellGeom = new THREE.BufferGeometry();
  shellGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  shellGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  shellGeom.setIndex(indices);
  shellGeom.computeVertexNormals();
  parts.push(shellGeom);

  // End caps at x = -halfW and x = +halfW
  for (const side of [-1, 1] as const) {
    const x = side * halfW;
    const zF = stageFrontZ(x, frontDepth);
    const capPos = [
      x, 0, backZ,
      x, height, backZ,
      x, height, zF,
      x, 0, zF,
    ];
    const capUv = [0, 0, 0, 1, 1, 1, 1, 0];
    const capIdx = side < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    const cap = new THREE.BufferGeometry();
    cap.setAttribute('position', new THREE.Float32BufferAttribute(capPos, 3));
    cap.setAttribute('uv', new THREE.Float32BufferAttribute(capUv, 2));
    cap.setIndex(capIdx);
    cap.computeVertexNormals();
    parts.push(cap);
  }

  const nonIndexed = parts.map((p) => {
    const ni = p.index ? p.toNonIndexed() : p;
    if (ni !== p) p.dispose();
    return ni;
  });

  const merged = mergeGeometries(nonIndexed, false);
  for (const p of nonIndexed) p.dispose();
  if (!merged) {
    throw new Error('Failed to merge curved stage platform geometry');
  }

  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Thin 1 cm curved neutral strip tucked along the front edge of the stage lip.
 */
export function createCurvedStageStripGeometry(
  width: number = HALL_DERIVED.screenStageWidth - 0.16,
  y: number = 0.175,
  frontDepth: number = 0.626,
  stripHeight: number = 0.01,
  segments: number = 64,
): THREE.BufferGeometry {
  const halfW = width / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const halfH = stripHeight / 2;

  for (let ix = 0; ix <= segments; ix++) {
    const t = ix / segments;
    const x = -halfW + t * width;
    const z = stageFrontZ(x, frontDepth);
    positions.push(x, y + halfH, z);
    uvs.push(t, 1);
    positions.push(x, y - halfH, z);
    uvs.push(t, 0);
  }

  for (let ix = 0; ix < segments; ix++) {
    const a = ix * 2;
    const b = a + 1;
    const c = (ix + 1) * 2;
    const d = c + 1;
    indices.push(a, b, d, a, d, c);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

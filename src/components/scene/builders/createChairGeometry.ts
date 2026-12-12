import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HALL } from '@/config/hall.config';

export type ChairVariant = 'standard' | 'wide';

const CUSHION_THICKNESS = 0.12;
export const CHAIR_CUSHION_BOTTOM_Y = HALL.cushionHeight - CUSHION_THICKNESS;

const BODY_FABRIC_COLOR = new THREE.Color('#1b1b1d');
const FRAME_COLOR = new THREE.Color('#121213');
const PIPING_COLOR = new THREE.Color('#29292c');
const CUPHOLDER_RING_COLOR = new THREE.Color('#222225');
const CUPHOLDER_WELL_COLOR = new THREE.Color('#09090a');
const ACCENT_TRIM_COLOR = new THREE.Color('#38383c');

type MaskFn = (pos: THREE.Vector3, normal: THREE.Vector3) => number;

function preparePart(
  geometry: THREE.BufferGeometry,
  color: THREE.Color,
  maskOrFn: number | MaskFn = 0,
): THREE.BufferGeometry {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  if (nonIndexed !== geometry) {
    geometry.dispose();
  }
  if (!nonIndexed.attributes.normal) {
    nonIndexed.computeVertexNormals();
  }

  const posAttr = nonIndexed.attributes.position;
  const normalAttr = nonIndexed.attributes.normal;
  const vertexCount = posAttr.count;

  // Preserve UVs for fabric bump mapping; synthesize planar UVs if missing.
  if (!nonIndexed.attributes.uv) {
    const uvs = new Float32Array(vertexCount * 2);
    for (let i = 0; i < vertexCount; i++) {
      uvs[i * 2] = posAttr.getX(i) * 1.6 + 0.5;
      uvs[i * 2 + 1] = posAttr.getZ(i) * 1.6 + posAttr.getY(i) * 1.6 + 0.5;
    }
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }

  const colors = new Float32Array(vertexCount * 3);
  const tintMask = new Float32Array(vertexCount);
  const posScratch = new THREE.Vector3();
  const nrmScratch = new THREE.Vector3();

  for (let i = 0; i < vertexCount; i++) {
    const offset = i * 3;
    colors[offset] = color.r;
    colors[offset + 1] = color.g;
    colors[offset + 2] = color.b;

    if (typeof maskOrFn === 'number') {
      tintMask[i] = maskOrFn;
    } else {
      posScratch.fromBufferAttribute(posAttr, i);
      nrmScratch.fromBufferAttribute(normalAttr, i);
      tintMask[i] = THREE.MathUtils.clamp(maskOrFn(posScratch, nrmScratch), 0, 1);
    }
  }

  nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  nonIndexed.setAttribute('aTintMask', new THREE.BufferAttribute(tintMask, 1));
  return nonIndexed;
}

/**
 * Procedural cinema chair builder.
 * Origin sits at the cushion's bottom-center; chair faces -z (toward the screen).
 * Vertex attribute `aTintMask` (0..1) isolates seat status color to cushion,
 * backrest front, and headrest front while keeping frames, shells, and armrests dark.
 */
export function createChairGeometry(
  variant: ChairVariant = 'standard',
): THREE.BufferGeometry {
  const isWide = variant === 'wide';
  const seatWidth = isWide ? 0.70 : 0.56;
  const seatDepth = 0.54;
  const tiltRad = THREE.MathUtils.degToRad(isWide ? 18 : 12);

  const parts: THREE.BufferGeometry[] = [];
  const addPreparedPart = (prepared: THREE.BufferGeometry) => {
    parts.push(prepared);
  };
  const addPart = (
    geom: THREE.BufferGeometry,
    color: THREE.Color,
    maskOrFn: number | MaskFn = 0,
  ) => {
    parts.push(preparePart(geom, color, maskOrFn));
  };

  // 1. Floor plate & pedestal column (down to riser surface at -CHAIR_CUSHION_BOTTOM_Y)
  const plateHeight = 0.025;
  const floorPlate = new THREE.BoxGeometry(0.28, plateHeight, 0.30);
  floorPlate.translate(0, -CHAIR_CUSHION_BOTTOM_Y + plateHeight / 2, 0.04);
  addPart(floorPlate, FRAME_COLOR, 0);

  const pedestalHeight = Math.max(0.05, CHAIR_CUSHION_BOTTOM_Y - plateHeight);
  const pedestal = new THREE.BoxGeometry(0.11, pedestalHeight, 0.14);
  pedestal.translate(
    0,
    -CHAIR_CUSHION_BOTTOM_Y + plateHeight + pedestalHeight / 2,
    0.04,
  );
  addPart(pedestal, FRAME_COLOR, 0);

  // 2. Sculpted seat cushion with concave seat pan & rounded waterfall front
  const cushion = new RoundedBoxGeometry(
    seatWidth,
    CUSHION_THICKNESS,
    seatDepth,
    3,
    0.036,
  );
  {
    const pos = cushion.attributes.position;
    const halfW = seatWidth / 2;
    const halfD = seatDepth / 2;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (y > 0.015) {
        const nx = x / halfW;
        const nz = z / halfD;
        const dish = Math.max(0, 1 - nx * nx * 0.85) * Math.max(0, 1 - nz * nz * 0.85);
        const topWeight = Math.min(1, (y - 0.015) / 0.035);
        pos.setY(i, y - 0.015 * dish * topWeight);
      }
    }
    pos.needsUpdate = true;
    cushion.computeVertexNormals();
  }
  const cushionPrepared = preparePart(
    cushion,
    BODY_FABRIC_COLOR,
    (pos, nrm) => {
      const topFace = THREE.MathUtils.smoothstep(nrm.y, 0.18, 0.58);
      const frontLip =
        pos.y > -0.025 ? THREE.MathUtils.smoothstep(-nrm.z, 0.42, 0.82) : 0;
      return Math.max(topFace, frontLip);
    },
  );
  cushionPrepared.translate(0, CUSHION_THICKNESS / 2, 0);
  addPreparedPart(cushionPrepared);

  // Cushion piping outline (front edge + left/right top seams)
  const cushionPipingFront = new THREE.BoxGeometry(seatWidth - 0.06, 0.008, 0.008);
  cushionPipingFront.translate(0, CUSHION_THICKNESS - 0.004, -seatDepth / 2 + 0.018);
  addPart(cushionPipingFront, PIPING_COLOR, 0);

  for (const side of [-1, 1] as const) {
    const cushionPipingSide = new THREE.BoxGeometry(0.008, 0.008, seatDepth - 0.07);
    cushionPipingSide.translate(
      side * (seatWidth / 2 - 0.02),
      CUSHION_THICKNESS - 0.005,
      0.005,
    );
    addPart(cushionPipingSide, PIPING_COLOR, 0);
  }

  // Under-seat structural pan
  const underPan = new THREE.BoxGeometry(
    seatWidth * 0.88,
    0.03,
    seatDepth * 0.86,
  );
  underPan.translate(0, -0.015, 0.01);
  addPart(underPan, FRAME_COLOR, 0);

  // 3. Contoured tilted backrest (sides ~2 cm forward of center; small gap under headrest)
  const spineBaseY = 0.10;
  const spineBaseZ = seatDepth * 0.40;
  const headrestHeight = 0.18;
  const headrestDepth = 0.09;
  const headrestTopLocalY =
    HALL.headrestTopAboveRiser - CHAIR_CUSHION_BOTTOM_Y;

  const headrestHalfVertical =
    (headrestHeight * Math.cos(tiltRad) + headrestDepth * Math.sin(tiltRad)) / 2;
  const headrestCenterY = headrestTopLocalY - headrestHalfVertical;
  const headrestCenterZ =
    spineBaseZ + (headrestCenterY - spineBaseY) * Math.tan(tiltRad);

  const backrestHeight = Math.max(
    0.40,
    (headrestCenterY - spineBaseY) / Math.cos(tiltRad) - headrestHeight * 0.56,
  );
  const backrestCenterAlong = backrestHeight / 2;
  const backrestCenterY =
    spineBaseY + backrestCenterAlong * Math.cos(tiltRad);
  const backrestCenterZ =
    spineBaseZ + backrestCenterAlong * Math.sin(tiltRad);

  const backrestWidth = seatWidth - 0.03;
  const backrest = new RoundedBoxGeometry(
    backrestWidth,
    backrestHeight,
    0.085,
    3,
    0.032,
  );
  {
    const pos = backrest.attributes.position;
    const halfW = backrestWidth / 2;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const nx = x / halfW;
      pos.setZ(i, z - 0.02 * (nx * nx));
    }
    pos.needsUpdate = true;
    backrest.computeVertexNormals();
  }
  const backrestPrepared = preparePart(
    backrest,
    BODY_FABRIC_COLOR,
    (_pos, nrm) => THREE.MathUtils.smoothstep(-nrm.z, 0.28, 0.72),
  );
  backrestPrepared.rotateX(tiltRad);
  backrestPrepared.translate(0, backrestCenterY, backrestCenterZ);
  addPreparedPart(backrestPrepared);

  // Backrest front piping (top & vertical side bolster seams)
  const backPipingTop = new THREE.BoxGeometry(backrestWidth - 0.06, 0.008, 0.008);
  backPipingTop.translate(0, backrestHeight / 2 - 0.018, -0.044);
  backPipingTop.rotateX(tiltRad);
  backPipingTop.translate(0, backrestCenterY, backrestCenterZ);
  addPart(backPipingTop, PIPING_COLOR, 0);

  for (const side of [-1, 1] as const) {
    const backPipingSide = new THREE.BoxGeometry(0.008, backrestHeight - 0.06, 0.008);
    backPipingSide.translate(side * (backrestWidth / 2 - 0.022), 0, -0.056);
    backPipingSide.rotateX(tiltRad);
    backPipingSide.translate(0, backrestCenterY, backrestCenterZ);
    addPart(backPipingSide, PIPING_COLOR, 0);
  }

  // Dark rigid rear shell behind backrest
  const backrestShell = new THREE.BoxGeometry(
    seatWidth - 0.01,
    backrestHeight + 0.02,
    0.03,
  );
  backrestShell.rotateX(tiltRad);
  backrestShell.translate(
    0,
    backrestCenterY - 0.045 * Math.sin(tiltRad),
    backrestCenterZ + 0.045 * Math.cos(tiltRad),
  );
  addPart(backrestShell, FRAME_COLOR, 0);

  // 4. Sculpted headrest (wider toward top, exact alignment to headrestTopAboveRiser)
  const headrestBaseW = isWide ? 0.42 : 0.36;
  const headrest = new RoundedBoxGeometry(
    headrestBaseW,
    headrestHeight,
    headrestDepth,
    2,
    0.036,
  );
  {
    const pos = headrest.attributes.position;
    const halfH = headrestHeight / 2;
    const halfW = headrestBaseW / 2;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const tY = THREE.MathUtils.clamp((y + halfH) / headrestHeight, 0, 1);
      const nx = x / halfW;
      pos.setX(i, x * (0.88 + 0.15 * tY));
      pos.setZ(i, z - 0.012 * nx * nx);
    }
    pos.needsUpdate = true;
    headrest.computeVertexNormals();
  }
  const headrestPrepared = preparePart(
    headrest,
    BODY_FABRIC_COLOR,
    (_pos, nrm) => THREE.MathUtils.smoothstep(-nrm.z, 0.25, 0.68),
  );
  headrestPrepared.rotateX(tiltRad);
  headrestPrepared.computeBoundingBox();
  const headrestTopShift = headrestTopLocalY - headrestPrepared.boundingBox!.max.y;
  headrestPrepared.translate(0, headrestTopShift, headrestCenterZ);
  addPreparedPart(headrestPrepared);

  // 5. Left & right rounded armrests, vertical supports, and front cupholder details
  const armWidth = 0.054;
  const armHeight = 0.052;
  const armLength = 0.49;
  const armOffsetX = seatWidth / 2 + armWidth / 2 - 0.005;
  const armY = 0.21;
  const armZ = 0.03;

  for (const side of [-1, 1] as const) {
    const armTop = new RoundedBoxGeometry(
      armWidth,
      armHeight,
      armLength,
      1,
      0.018,
    );
    armTop.translate(side * armOffsetX, armY, armZ);
    addPart(armTop, FRAME_COLOR, 0);

    const armPost = new THREE.BoxGeometry(0.038, armY - 0.01, 0.07);
    armPost.translate(side * armOffsetX, (armY - 0.01) / 2, 0.06);
    addPart(armPost, FRAME_COLOR, 0);

    // Front armrest cupholder bezel + dark recess cap
    const cupZ = armZ - armLength / 2 + 0.055;
    const cupBezel = new THREE.CylinderGeometry(0.031, 0.027, 0.016, 8, 1, true);
    cupBezel.translate(side * armOffsetX, armY + 0.022, cupZ);
    addPart(cupBezel, CUPHOLDER_RING_COLOR, 0);

    const cupWell = new THREE.CircleGeometry(0.024, 8);
    cupWell.rotateX(-Math.PI / 2);
    cupWell.translate(side * armOffsetX, armY + 0.029, cupZ);
    addPart(cupWell, CUPHOLDER_WELL_COLOR, 0);

    if (isWide) {
      const trim = new THREE.BoxGeometry(0.012, 0.014, armLength * 0.75);
      trim.translate(side * (armOffsetX + armWidth * 0.45), armY + 0.01, armZ);
      addPart(trim, ACCENT_TRIM_COLOR, 0);
    }
  }

  const merged = mergeGeometries(parts, false);
  for (const part of parts) {
    part.dispose();
  }

  if (!merged) {
    throw new Error('Failed to merge procedural chair geometry');
  }

  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

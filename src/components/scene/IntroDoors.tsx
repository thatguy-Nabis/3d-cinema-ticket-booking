'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HALL, HALL_DERIVED } from '@/config/hall.config';
import {
  getIntroProgress,
  subscribeIntroProgress,
} from '@/lib/introProgress';
import {
  HALL_DOOR_FRAME_CLEAR_W,
  introTimeline,
  OUTER_DOOR_LEAF_W,
  OUTER_DOOR_SEAM_HALF,
} from '@/lib/introTimeline';
import { QUALITY_CONFIG } from '@/lib/quality';
import {
  useBookingStore,
  type QualityTier,
} from '@/store/useBookingStore';
import {
  createExitSignTexture,
  createSoftRadialSpillTexture,
} from './builders/createTextures';

const LEAF_THICKNESS = 0.045;
const FLOOR_GAP = 0.008;
const REVEAL_GAP = 0.006;
const TOP_FRAME_FACE = 0.025;
const SIDE_FRAME_FACE = 0.025;
const FRAME_DEPTH = 0.072;

const HINGE_RADIUS = 0.009;
const HINGE_HEIGHT = 0.1;
const HINGE_TOP_OFFSET = 0.28;
const HINGE_BOTTOM_OFFSET = 0.22;

function prepForMerge(geom: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geom.index ? geom.toNonIndexed() : geom;
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (g !== geom) {
    geom.dispose();
  }
  return g;
}

function mergeNormalized(
  geometries: THREE.BufferGeometry[],
): THREE.BufferGeometry {
  const prepared = geometries.map(prepForMerge);
  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) {
    g.dispose();
  }
  if (!merged) {
    throw new Error('Failed to merge door geometries');
  }
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function makeBox(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(w, h, d);
  box.translate(x, y, z);
  return box;
}

function makeRoundedBox(
  w: number,
  h: number,
  d: number,
  segments: number,
  radius: number,
  x: number,
  y: number,
  z: number,
): THREE.BufferGeometry {
  const box = new RoundedBoxGeometry(w, h, d, segments, radius);
  box.translate(x, y, z);
  return box;
}

function createHingesGeometry(
  hingeX: number,
  leafHeight: number,
  zFrontOffset: number,
): THREE.BufferGeometry {
  const topY = FLOOR_GAP + leafHeight - HINGE_TOP_OFFSET;
  const botY = FLOOR_GAP + HINGE_BOTTOM_OFFSET;

  const parts: THREE.BufferGeometry[] = [];
  for (const hy of [topY, botY]) {
    const cyl = new THREE.CylinderGeometry(
      HINGE_RADIUS,
      HINGE_RADIUS,
      HINGE_HEIGHT,
      12,
    );
    cyl.translate(hingeX, hy, zFrontOffset);
    parts.push(cyl);

    // Subtle stainless wrap tab beside knuckle
    const strap = makeBox(0.014, HINGE_HEIGHT * 0.72, 0.006, hingeX, hy, zFrontOffset + 0.004);
    parts.push(strap);
  }
  return mergeNormalized(parts);
}

/**
 * Builds one white glossy lever handle + backplate + keyhole dot offset geometry.
 * leverDirX: -1 points right in +z view; +1 points left in +z view.
 */
function createLeverHandleParts(
  plateX: number,
  plateY: number,
  faceZ: number,
  faceDirZ: -1 | 1,
  leverDirX: -1 | 1,
): { handle: THREE.BufferGeometry; keyhole: THREE.BufferGeometry } {
  const plate = makeRoundedBox(
    0.048,
    0.18,
    0.012,
    2,
    0.008,
    plateX,
    plateY,
    faceZ + faceDirZ * 0.006,
  );
  const stem = new THREE.CylinderGeometry(0.011, 0.011, 0.026, 10);
  stem.rotateX(Math.PI / 2);
  stem.translate(plateX, plateY + 0.044, faceZ + faceDirZ * 0.022);

  const lever = makeRoundedBox(
    0.156,
    0.02,
    0.018,
    2,
    0.006,
    plateX + leverDirX * 0.068,
    plateY + 0.044,
    faceZ + faceDirZ * 0.036,
  );

  // Small bevelled tip return toward the door for authentic lever silhouette
  const handle = mergeNormalized([plate, stem, lever]);

  const cylinderRing = new THREE.CylinderGeometry(0.0085, 0.0085, 0.004, 10);
  cylinderRing.rotateX(Math.PI / 2);
  cylinderRing.translate(plateX, plateY - 0.048, faceZ + faceDirZ * 0.0125);
  const slot = makeBox(
    0.003,
    0.011,
    0.005,
    plateX,
    plateY - 0.048,
    faceZ + faceDirZ * 0.0135,
  );
  const keyhole = mergeNormalized([cylinderRing, slot]);

  return { handle, keyhole };
}

/**
 * Outer double black steel fire doors matching docs/reference/door.png.
 * Mounted at [HALL_DERIVED.hallDoorCenterX, 0, HALL_DERIVED.outerDoorZ] facing -z
 * into the antechamber. Total draw calls: 8 (well under <= 10 limit).
 */
export function OuterDoubleDoors() {
  const leftLeafRef = useRef<THREE.Group>(null);
  const rightLeafRef = useRef<THREE.Group>(null);

  const leafW = OUTER_DOOR_LEAF_W; // 1.0 m
  const leafH = HALL.outerDoorHeight - FLOOR_GAP; // 2.192 m above 8 mm gap
  const totalOpenW = leafW * 2 + OUTER_DOOR_SEAM_HALF * 2; // 2.004 m
  const hingeOffsetX = leafW + OUTER_DOOR_SEAM_HALF; // 1.002 m from center

  const geometries = useMemo(() => {
    const innerSpanW = totalOpenW + REVEAL_GAP * 2;
    const innerTopY = HALL.outerDoorHeight + REVEAL_GAP;

    const frameLeft = makeBox(
      SIDE_FRAME_FACE,
      innerTopY + TOP_FRAME_FACE,
      FRAME_DEPTH,
      -innerSpanW / 2 - SIDE_FRAME_FACE / 2,
      (innerTopY + TOP_FRAME_FACE) / 2,
      0,
    );
    const frameRight = makeBox(
      SIDE_FRAME_FACE,
      innerTopY + TOP_FRAME_FACE,
      FRAME_DEPTH,
      innerSpanW / 2 + SIDE_FRAME_FACE / 2,
      (innerTopY + TOP_FRAME_FACE) / 2,
      0,
    );
    const frameTop = makeBox(
      innerSpanW,
      TOP_FRAME_FACE,
      FRAME_DEPTH,
      0,
      innerTopY + TOP_FRAME_FACE / 2,
      0,
    );
    const frame = mergeNormalized([frameLeft, frameRight, frameTop]);

    const threshold = makeBox(innerSpanW + 0.02, 0.008, 0.09, 0, 0.004, 0);

    // Viewer-left leaf (+x side in +z view): hinge at local x = 0, leaf spans [-leafW, 0]
    const leftSlab = makeBox(
      leafW,
      leafH,
      LEAF_THICKNESS,
      -leafW / 2,
      FLOOR_GAP + leafH / 2,
      0,
    );
    const leftHinges = createHingesGeometry(-0.004, leafH, -LEAF_THICKNESS / 2);

    // Viewer-right leaf (-x side in +z view): hinge at local x = 0, leaf spans [0, +leafW]
    const rightSlab = makeBox(
      leafW,
      leafH,
      LEAF_THICKNESS,
      leafW / 2,
      FLOOR_GAP + leafH / 2,
      0,
    );
    const rightHinges = createHingesGeometry(0.004, leafH, -LEAF_THICKNESS / 2);

    // White glossy handle on right leaf, near seam (local x = +leafW - 0.075), pointing right (-x)
    const { handle: rightHandle, keyhole: rightKeyhole } =
      createLeverHandleParts(
        leafW - 0.075,
        1.0,
        -LEAF_THICKNESS / 2,
        -1,
        -1,
      );

    return {
      frame,
      threshold,
      leftSlab,
      leftHinges,
      rightSlab,
      rightHinges,
      rightHandle,
      rightKeyhole,
    };
  }, [leafH, leafW, totalOpenW]);

  useEffect(() => {
    return () => {
      Object.values(geometries).forEach((g) => g.dispose());
    };
  }, [geometries]);

  // Apply scroll-driven angles cleanly via subscription (zero React re-renders)
  useLayoutEffect(() => {
    const syncAngles = (p: number) => {
      const sample = introTimeline(p);
      if (leftLeafRef.current) {
        leftLeafRef.current.rotation.y = sample.outerDoorAngles[0];
      }
      if (rightLeafRef.current) {
        rightLeafRef.current.rotation.y = -sample.outerDoorAngles[1];
      }
    };
    syncAngles(getIntroProgress());
    return subscribeIntroProgress(syncAngles);
  }, []);

  return (
    <group
      name="intro-outer-doors"
      position={[HALL_DERIVED.hallDoorCenterX, 0, HALL_DERIVED.outerDoorZ]}
    >
      {/* Thin matte black steel casing frame */}
      <mesh geometry={geometries.frame}>
        <meshStandardMaterial color="#0a0a0a" roughness={0.5} metalness={0.08} />
      </mesh>

      {/* Dark threshold strip */}
      <mesh geometry={geometries.threshold}>
        <meshStandardMaterial color="#1a1a1c" roughness={0.62} metalness={0.18} />
      </mesh>

      {/* Viewer-left leaf (+x hinge, rotates +theta toward +z vestibule) */}
      <group ref={leftLeafRef} position={[hingeOffsetX, 0, 0]}>
        <mesh geometry={geometries.leftSlab}>
          <meshStandardMaterial color="#0b0b0b" roughness={0.44} metalness={0.12} />
        </mesh>
        <mesh geometry={geometries.leftHinges}>
          <meshStandardMaterial color="#b9b9b9" roughness={0.28} metalness={0.9} />
        </mesh>
      </group>

      {/* Viewer-right leaf (-x hinge, rotates -theta toward +z vestibule) */}
      <group ref={rightLeafRef} position={[-hingeOffsetX, 0, 0]}>
        <mesh geometry={geometries.rightSlab}>
          <meshStandardMaterial color="#0b0b0b" roughness={0.44} metalness={0.12} />
        </mesh>
        <mesh geometry={geometries.rightHinges}>
          <meshStandardMaterial color="#b9b9b9" roughness={0.28} metalness={0.9} />
        </mesh>
        <mesh geometry={geometries.rightHandle}>
          <meshStandardMaterial color="#ececec" roughness={0.24} metalness={0.05} />
        </mesh>
        <mesh geometry={geometries.rightKeyhole}>
          <meshStandardMaterial color="#161618" roughness={0.5} metalness={0.2} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Single black steel entrance door (bottom-left of screen) & symmetric right decorative
 * exit door integrated into the hall's front wall panel grid.
 */
export function HallSideDoors({ quality }: { quality: QualityTier }) {
  const appState = useBookingStore((s) => s.appState);
  const glowMode = QUALITY_CONFIG[quality].ledGlowMode;
  const leftDoorLeafRef = useRef<THREE.Group>(null);

  const leafW = HALL_DOOR_FRAME_CLEAR_W; // 1.04 m
  const leafH = HALL.doorHeight - FLOOR_GAP - REVEAL_GAP; // 2.186 m
  const sideFrameFace = 0.03;

  const exitSignTexture = useMemo(() => createExitSignTexture(), []);
  const spillTexture = useMemo(() => createSoftRadialSpillTexture(), []);

  const geometries = useMemo(() => {
    const openingW = HALL.doorWidth; // 1.10 m
    const frameH = HALL.doorHeight;

    const frameLeft = makeBox(
      sideFrameFace,
      frameH + 0.025,
      0.1,
      -openingW / 2 + sideFrameFace / 2,
      (frameH + 0.025) / 2,
      0.01,
    );
    const frameRight = makeBox(
      sideFrameFace,
      frameH + 0.025,
      0.1,
      openingW / 2 - sideFrameFace / 2,
      (frameH + 0.025) / 2,
      0.01,
    );
    const frameTop = makeBox(
      openingW - sideFrameFace * 2,
      0.028,
      0.1,
      0,
      frameH - 0.008,
      0.01,
    );
    const frame = mergeNormalized([frameLeft, frameRight, frameTop]);
    const threshold = makeBox(openingW, 0.008, 0.1, 0, 0.004, 0.01);

    // Left hall door leaf: hinge at x = 0 (wall side), leaf extends [0, +leafW] toward center
    const leftDoorSlab = makeBox(
      leafW,
      leafH,
      LEAF_THICKNESS,
      leafW / 2,
      FLOOR_GAP + leafH / 2,
      0,
    );
    const leftDoorHingesFront = createHingesGeometry(0.004, leafH, LEAF_THICKNESS / 2);
    const leftDoorHingesBack = createHingesGeometry(0.004, leafH, -LEAF_THICKNESS / 2);
    const leftDoorHinges = mergeNormalized([leftDoorHingesFront, leftDoorHingesBack]);

    const hHall = createLeverHandleParts(
      leafW - 0.075,
      1.0,
      LEAF_THICKNESS / 2,
      1,
      -1,
    );
    const hVestibule = createLeverHandleParts(
      leafW - 0.075,
      1.0,
      -LEAF_THICKNESS / 2,
      -1,
      -1,
    );
    const leftDoorHandles = mergeNormalized([hHall.handle, hVestibule.handle]);
    const leftDoorKeyholes = mergeNormalized([hHall.keyhole, hVestibule.keyhole]);

    // Mirrored closed right door geometry (wall side is +x, lever near -x pointing right +x)
    const rightDoorSlab = makeBox(
      leafW,
      leafH,
      LEAF_THICKNESS,
      0,
      FLOOR_GAP + leafH / 2,
      0,
    );
    const rightDoorHinges = createHingesGeometry(
      leafW / 2 - 0.004,
      leafH,
      LEAF_THICKNESS / 2,
    );
    const hMirrored = createLeverHandleParts(
      -leafW / 2 + 0.075,
      1.0,
      LEAF_THICKNESS / 2,
      1,
      1,
    );

    return {
      frame,
      threshold,
      leftDoorSlab,
      leftDoorHinges,
      leftDoorHandles,
      leftDoorKeyholes,
      rightDoorSlab,
      rightDoorHinges,
      rightDoorHandle: hMirrored.handle,
      rightDoorKeyhole: hMirrored.keyhole,
    };
  }, [leafH, leafW]);

  useEffect(() => {
    return () => {
      exitSignTexture.dispose();
      spillTexture.dispose();
      Object.values(geometries).forEach((g) => g.dispose());
    };
  }, [exitSignTexture, geometries, spillTexture]);

  useLayoutEffect(() => {
    const syncHallDoor = (p: number) => {
      if (!leftDoorLeafRef.current) return;
      const isDoors = useBookingStore.getState().appState === 'DOORS';
      leftDoorLeafRef.current.rotation.y = isDoors
        ? -introTimeline(p).hallDoorAngle
        : 0;
    };
    syncHallDoor(getIntroProgress());
    return subscribeIntroProgress(syncHallDoor);
  }, [appState]);

  const leftHingeX = -leafW / 2;
  const frontZ = HALL.frontWallZ + 0.015;
  const exitY = HALL.doorHeight + 0.2;

  return (
    <group name="hall-front-doors">
      {/* Left functional entrance/exit door (bottom-left of screen) */}
      <group
        name="hall-left-door"
        position={[HALL_DERIVED.hallDoorCenterX, 0, frontZ]}
      >
        <mesh geometry={geometries.frame}>
          <meshStandardMaterial color="#0a0a0a" roughness={0.5} metalness={0.08} />
        </mesh>
        <mesh geometry={geometries.threshold}>
          <meshStandardMaterial color="#1a1a1c" roughness={0.62} metalness={0.18} />
        </mesh>

        <group ref={leftDoorLeafRef} position={[leftHingeX, 0, 0]}>
          <mesh geometry={geometries.leftDoorSlab}>
            <meshStandardMaterial color="#0b0b0b" roughness={0.44} metalness={0.12} />
          </mesh>
          <mesh geometry={geometries.leftDoorHinges}>
            <meshStandardMaterial color="#b9b9b9" roughness={0.28} metalness={0.9} />
          </mesh>
          <mesh geometry={geometries.leftDoorHandles}>
            <meshStandardMaterial color="#ececec" roughness={0.24} metalness={0.05} />
          </mesh>
          <mesh geometry={geometries.leftDoorKeyholes}>
            <meshStandardMaterial color="#161618" roughness={0.5} metalness={0.2} />
          </mesh>
        </group>

        {/* Green EXIT sign above left front door */}
        <mesh position={[0, exitY, 0.045]}>
          <planeGeometry args={[0.46, 0.22]} />
          <meshBasicMaterial map={exitSignTexture} toneMapped={false} fog={false} />
        </mesh>
        {glowMode !== 'off' && (
          <mesh position={[0, exitY, 0.038]} renderOrder={2}>
            <planeGeometry args={[1.05, 0.65]} />
            <meshBasicMaterial
              map={spillTexture}
              color="#22c55e"
              transparent
              opacity={0.13}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-1}
              blending={THREE.AdditiveBlending}
              toneMapped={false}
              fog={false}
            />
          </mesh>
        )}
      </group>

      {/* Mirrored closed decorative exit door on right (+x) */}
      <group
        name="hall-right-door"
        position={[HALL_DERIVED.mirroredDoorCenterX, 0, frontZ]}
      >
        <mesh geometry={geometries.frame}>
          <meshStandardMaterial color="#0a0a0a" roughness={0.5} metalness={0.08} />
        </mesh>
        <mesh geometry={geometries.threshold}>
          <meshStandardMaterial color="#1a1a1c" roughness={0.62} metalness={0.18} />
        </mesh>
        <mesh geometry={geometries.rightDoorSlab}>
          <meshStandardMaterial color="#0b0b0b" roughness={0.44} metalness={0.12} />
        </mesh>
        <mesh geometry={geometries.rightDoorHinges}>
          <meshStandardMaterial color="#b9b9b9" roughness={0.28} metalness={0.9} />
        </mesh>
        <mesh geometry={geometries.rightDoorHandle}>
          <meshStandardMaterial color="#ececec" roughness={0.24} metalness={0.05} />
        </mesh>
        <mesh geometry={geometries.rightDoorKeyhole}>
          <meshStandardMaterial color="#161618" roughness={0.5} metalness={0.2} />
        </mesh>

        {/* Green EXIT sign above right front door */}
        <mesh position={[0, exitY, 0.045]}>
          <planeGeometry args={[0.46, 0.22]} />
          <meshBasicMaterial map={exitSignTexture} toneMapped={false} fog={false} />
        </mesh>
        {glowMode !== 'off' && (
          <mesh position={[0, exitY, 0.038]} renderOrder={2}>
            <planeGeometry args={[1.05, 0.65]} />
            <meshBasicMaterial
              map={spillTexture}
              color="#22c55e"
              transparent
              opacity={0.13}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-1}
              blending={THREE.AdditiveBlending}
              toneMapped={false}
              fog={false}
            />
          </mesh>
        )}
      </group>
    </group>
  );
}

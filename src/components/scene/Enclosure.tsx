'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { HALL, HALL_DERIVED } from '@/config/hall.config';
import { PALETTE } from '@/config/palette.config';
import { QUALITY_CONFIG } from '@/lib/quality';
import type { QualityTier } from '@/store/useBookingStore';
import {
  createAcousticFabricNormalTexture,
  createCarpetNormalTexture,
  createCarpetTexture,
  createExitSignTexture,
  createLinearAoTexture,
  createRowLettersAtlasTexture,
  createRowLettersGeometry,
  createSoftRadialSpillTexture,
  createVerticalGradientBoxGeometry,
} from './builders/createTextures';

const BAY_COUNT = 16;
const FINS_PER_BAY = 12;
const WALL_FIN_COUNT = BAY_COUNT * 2 * FINS_PER_BAY;
const BAFFLE_COUNT = 16;
const CEILING_PIN_COLS = 3;
const CEILING_PIN_ROWS = 6;
const CEILING_PIN_COUNT = CEILING_PIN_COLS * CEILING_PIN_ROWS; // 18 <= 24 max

const BAFFLE_BASE_COLOR = new THREE.Color('#060607');
const BAFFLE_NEUTRAL_SPILL = new THREE.Color('#e8e8ee');
const BAFFLE_SPILL_WEIGHTS = [0.16, 0.11, 0.07, 0.035, 0.015] as const;

type EnclosureProps = {
  quality: QualityTier;
};

export function Enclosure({ quality }: EnclosureProps) {
  const { ledGlowMode: glowMode, surfaceDetail } = QUALITY_CONFIG[quality];

  const dims = useMemo(() => {
    const xLeft = -(HALL.seatBlockWidth / 2) - HALL.sideMargin;
    const xRight =
      HALL.seatBlockWidth / 2 +
      HALL_DERIVED.rowJOverhangRight +
      HALL.sideMargin;
    const roomCenterX = (xLeft + xRight) / 2;
    const roomWidth = HALL_DERIVED.roomWidth;

    const zFront = -0.35;
    const zBack = HALL_DERIVED.roomDepth;
    const roomDepth = zBack - zFront;
    const roomCenterZ = (zFront + zBack) / 2;
    const ceilingY = HALL.ceilingHeight;

    // Back-wall doorway centered behind Row J's two-slot gap (layout cols 5-6)
    const doorCenterX = (5.5 - HALL.centerColumn) * HALL.seatPitchX;
    const doorWidth = 1.2;
    const doorHeight = 2.4;
    const doorBottomY = (HALL.rows.length - 1) * HALL.riserRise;

    return {
      xLeft,
      xRight,
      roomCenterX,
      roomWidth,
      zFront,
      zBack,
      roomDepth,
      roomCenterZ,
      ceilingY,
      doorCenterX,
      doorWidth,
      doorHeight,
      doorBottomY,
    };
  }, []);

  const rowLettersGeometry = useMemo(
    () =>
      createRowLettersGeometry(
        -(HALL.seatBlockWidth / 2) - 0.55,
        HALL.seatBlockWidth / 2 + 0.55,
        HALL.seatBlockWidth / 2 + HALL_DERIVED.rowJOverhangRight + 0.55,
      ),
    [],
  );

  const sideWallGeometry = useMemo(
    () =>
      createVerticalGradientBoxGeometry(
        0.1,
        dims.ceilingY,
        dims.roomDepth,
        0.78,
        1.06,
      ),
    [dims.ceilingY, dims.roomDepth],
  );
  const panelGeometry = useMemo(
    () => createVerticalGradientBoxGeometry(1, 1, 1, 0.82, 1.05),
    [],
  );
  const finGeometry = useMemo(
    () => createVerticalGradientBoxGeometry(1, 1, 1, 0.84, 1.08),
    [],
  );

  const rowLettersTexture = useMemo(
    () => createRowLettersAtlasTexture('#e8e2d4'),
    [],
  );
  const exitSignTexture = useMemo(() => createExitSignTexture(), []);
  const spillTexture = useMemo(() => createSoftRadialSpillTexture(), []);
  const carpetTexture = useMemo(() => createCarpetTexture(), []);
  const carpetNormalTexture = useMemo(() => createCarpetNormalTexture(), []);
  const acousticFabricNormalTexture = useMemo(
    () => createAcousticFabricNormalTexture(),
    [],
  );
  const linearAoTexture = useMemo(() => createLinearAoTexture(), []);

  const carpetNormalScale = useMemo(() => new THREE.Vector2(0.4, 0.4), []);
  const wallFabricNormalScale = useMemo(() => new THREE.Vector2(0.55, 0.55), []);
  const flatNormalScale = useMemo(() => new THREE.Vector2(0, 0), []);

  useEffect(() => {
    return () => {
      rowLettersGeometry.dispose();
      sideWallGeometry.dispose();
      panelGeometry.dispose();
      finGeometry.dispose();
      rowLettersTexture.dispose();
      exitSignTexture.dispose();
      spillTexture.dispose();
      carpetTexture.dispose();
      carpetNormalTexture.dispose();
      acousticFabricNormalTexture.dispose();
      linearAoTexture.dispose();
    };
  }, [
    acousticFabricNormalTexture,
    carpetNormalTexture,
    carpetTexture,
    exitSignTexture,
    finGeometry,
    linearAoTexture,
    panelGeometry,
    rowLettersGeometry,
    rowLettersTexture,
    sideWallGeometry,
    spillTexture,
  ]);

  // Instanced refs
  const risersRef = useRef<THREE.InstancedMesh>(null);
  const riserLipsRef = useRef<THREE.InstancedMesh>(null);
  const riserAoRef = useRef<THREE.InstancedMesh>(null);
  const riserLedsRef = useRef<THREE.InstancedMesh>(null);
  const walkwayLightsRef = useRef<THREE.InstancedMesh>(null);
  const panelsRef = useRef<THREE.InstancedMesh>(null);
  const wallFinsRef = useRef<THREE.InstancedMesh>(null);
  const wallRailsRef = useRef<THREE.InstancedMesh>(null);
  const bafflesRef = useRef<THREE.InstancedMesh>(null);
  const ceilingPinsRef = useRef<THREE.InstancedMesh>(null);

  // Populate static instanced transforms & neutral tones once
  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    const baffleColor = new THREE.Color();

    // 1. Stepped risers for rows B..J (row A sits directly on floor y = 0)
    if (risersRef.current) {
      for (let idx = 0; idx < 9; idx++) {
        const rowIndex = idx + 1;
        const height = rowIndex * HALL.riserRise;
        const zStart =
          HALL.frontRowZ + rowIndex * HALL.rowPitchZ - HALL.rowPitchZ * 0.52;
        const zEnd =
          rowIndex === HALL.rows.length - 1
            ? dims.zBack
            : HALL.frontRowZ +
              (rowIndex + 1) * HALL.rowPitchZ -
              HALL.rowPitchZ * 0.52;
        const depth = zEnd - zStart;

        dummy.position.set(dims.roomCenterX, height / 2, zStart + depth / 2);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(dims.roomWidth, height, depth);
        dummy.updateMatrix();
        risersRef.current.setMatrixAt(idx, dummy.matrix);
      }
      risersRef.current.instanceMatrix.needsUpdate = true;
    }

    // 2. Visible 2 cm concrete front lip along each riser step (rows B..J)
    if (riserLipsRef.current) {
      for (let idx = 0; idx < 9; idx++) {
        const rowIndex = idx + 1;
        const topY = rowIndex * HALL.riserRise;
        const zEdge =
          HALL.frontRowZ + rowIndex * HALL.rowPitchZ - HALL.rowPitchZ * 0.52;
        dummy.position.set(dims.roomCenterX, topY - 0.01, zEdge - 0.006);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(dims.roomWidth, 0.02, 0.024);
        dummy.updateMatrix();
        riserLipsRef.current.setMatrixAt(idx, dummy.matrix);
      }
      riserLipsRef.current.instanceMatrix.needsUpdate = true;
    }

    // 3. Row-level AO gradient strips at the base of each riser (floor + lower face)
    if (riserAoRef.current) {
      let ptr = 0;
      for (let idx = 0; idx < 9; idx++) {
        const rowIndex = idx + 1;
        const lowerY = (rowIndex - 1) * HALL.riserRise;
        const zEdge =
          HALL.frontRowZ + rowIndex * HALL.rowPitchZ - HALL.rowPitchZ * 0.52;

        dummy.position.set(dims.roomCenterX, lowerY + 0.006, zEdge - 0.17);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.set(dims.roomWidth, 0.34, 1);
        dummy.updateMatrix();
        riserAoRef.current.setMatrixAt(ptr++, dummy.matrix);

        dummy.position.set(dims.roomCenterX, lowerY + 0.08, zEdge - 0.006);
        dummy.rotation.set(0, Math.PI, 0);
        dummy.scale.set(dims.roomWidth, 0.16, 1);
        dummy.updateMatrix();
        riserAoRef.current.setMatrixAt(ptr++, dummy.matrix);
      }
      riserAoRef.current.instanceMatrix.needsUpdate = true;
    }

    // 4. Riser front-edge neutral-white 1 cm step strips (rows B..J)
    if (riserLedsRef.current) {
      for (let idx = 0; idx < 9; idx++) {
        const rowIndex = idx + 1;
        const topY = rowIndex * HALL.riserRise;
        const zEdge =
          HALL.frontRowZ + rowIndex * HALL.rowPitchZ - HALL.rowPitchZ * 0.52;
        dummy.position.set(dims.roomCenterX, topY - 0.026, zEdge - 0.011);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(dims.roomWidth - 0.45, 0.01, 0.012);
        dummy.updateMatrix();
        riserLedsRef.current.setMatrixAt(idx, dummy.matrix);
      }
      riserLedsRef.current.instanceMatrix.needsUpdate = true;
    }

    // 5. Sparse tiny (~2 cm) neutral-white floor-level walkway step markers (1 per row)
    if (walkwayLightsRef.current) {
      let ptr = 0;
      for (let rowIndex = 0; rowIndex < HALL.rows.length; rowIndex++) {
        const y = rowIndex * HALL.riserRise + 0.01;
        const z = HALL.frontRowZ + rowIndex * HALL.rowPitchZ;
        for (const x of [dims.xLeft + 0.24, dims.xRight - 0.24]) {
          dummy.position.set(x, y, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(0.05, 0.018, 0.02);
          dummy.updateMatrix();
          walkwayLightsRef.current.setMatrixAt(ptr++, dummy.matrix);
        }
      }
      walkwayLightsRef.current.instanceMatrix.needsUpdate = true;
    }

    // 6. Side wall staggered acoustic bays (~1.14 m wide) + upper 60% vertical fins
    const bayZStart = 0.5;
    const bayZSpan = dims.zBack - 0.85;
    const bayStep = bayZSpan / BAY_COUNT;
    const panelHeight = dims.ceilingY - 0.44;
    const panelCenterY = panelHeight / 2;

    if (panelsRef.current) {
      let ptr = 0;
      const toneA = new THREE.Color('#131314');
      const toneB = new THREE.Color('#161617');

      for (let bay = 0; bay < BAY_COUNT; bay++) {
        const z = bayZStart + (bay + 0.5) * bayStep;
        const staggerDepth = bay % 2 === 0 ? 0 : 0.04;
        const panelTone = bay % 2 === 0 ? toneA : toneB;

        for (const side of [-1, 1] as const) {
          const insetX = 0.04 + staggerDepth;
          const x = side < 0 ? dims.xLeft + insetX : dims.xRight - insetX;
          dummy.position.set(x, panelCenterY, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(0.06, panelHeight, bayStep - 0.03);
          dummy.updateMatrix();
          panelsRef.current.setMatrixAt(ptr, dummy.matrix);
          panelsRef.current.setColorAt(ptr, panelTone);
          ptr++;
        }
      }
      panelsRef.current.instanceMatrix.needsUpdate = true;
      if (panelsRef.current.instanceColor) {
        panelsRef.current.instanceColor.needsUpdate = true;
      }
    }

    // Vertical acoustic fins covering upper 60% of each bay (4 cm wide, 3 cm deep, ~8.8 cm pitch)
    if (wallFinsRef.current) {
      let ptr = 0;
      const finBottomY = dims.ceilingY * 0.4;
      const finTopY = dims.ceilingY - 0.42;
      const finHeight = finTopY - finBottomY;
      const finCenterY = finBottomY + finHeight / 2;
      const finMarginZ = 0.07;
      const finSpanZ = bayStep - finMarginZ * 2;
      const finPitch = finSpanZ / Math.max(1, FINS_PER_BAY - 1);

      for (let bay = 0; bay < BAY_COUNT; bay++) {
        const bayStartZ = bayZStart + bay * bayStep + finMarginZ;
        const staggerDepth = bay % 2 === 0 ? 0 : 0.04;

        for (const side of [-1, 1] as const) {
          const x =
            side < 0
              ? dims.xLeft + 0.08 + staggerDepth
              : dims.xRight - 0.08 - staggerDepth;
          for (let f = 0; f < FINS_PER_BAY; f++) {
            const z = bayStartZ + f * finPitch;
            dummy.position.set(x, finCenterY, z);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(0.03, finHeight, 0.04);
            dummy.updateMatrix();
            wallFinsRef.current.setMatrixAt(ptr++, dummy.matrix);
          }
        }
      }
      wallFinsRef.current.instanceMatrix.needsUpdate = true;
    }

    // Horizontal mid skirting rail (~0.9 m) & dark floor baseboard along both side walls
    if (wallRailsRef.current) {
      let ptr = 0;
      for (const side of [-1, 1] as const) {
        const x = side < 0 ? dims.xLeft + 0.075 : dims.xRight - 0.075;
        dummy.position.set(x, 0.9, dims.roomCenterZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.045, 0.055, dims.roomDepth - 0.5);
        dummy.updateMatrix();
        wallRailsRef.current.setMatrixAt(ptr++, dummy.matrix);

        dummy.position.set(x, 0.08, dims.roomCenterZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.04, 0.16, dims.roomDepth - 0.5);
        dummy.updateMatrix();
        wallRailsRef.current.setMatrixAt(ptr++, dummy.matrix);
      }
      wallRailsRef.current.instanceMatrix.needsUpdate = true;
    }

    // 7. Thinner darker ceiling acoustic ribs (first 5 catch subtle static neutral spill)
    const bStart = 1.1;
    const bEnd = dims.zBack - 0.9;
    const bStep = (bEnd - bStart) / (BAFFLE_COUNT - 1);

    if (bafflesRef.current) {
      for (let i = 0; i < BAFFLE_COUNT; i++) {
        const z = bStart + i * bStep;
        dummy.position.set(dims.roomCenterX, dims.ceilingY - 0.125, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(dims.roomWidth - 0.4, 0.25, 0.07);
        dummy.updateMatrix();
        bafflesRef.current.setMatrixAt(i, dummy.matrix);

        baffleColor.copy(BAFFLE_BASE_COLOR);
        if (i < BAFFLE_SPILL_WEIGHTS.length) {
          baffleColor.lerp(BAFFLE_NEUTRAL_SPILL, BAFFLE_SPILL_WEIGHTS[i]);
        }
        bafflesRef.current.setColorAt(i, baffleColor);
      }
      bafflesRef.current.instanceMatrix.needsUpdate = true;
      if (bafflesRef.current.instanceColor) {
        bafflesRef.current.instanceColor.needsUpdate = true;
      }
    }

    // 8. Tiny neutral-white ceiling pin downlights (18 total, between baffles)
    if (ceilingPinsRef.current) {
      let ptr = 0;
      const pinXs = [
        dims.roomCenterX - 3.6,
        dims.roomCenterX,
        dims.roomCenterX + 3.6,
      ];
      const gapIndices = [2, 4, 6, 8, 10, 12];
      for (const gapIdx of gapIndices) {
        const z = bStart + (gapIdx + 0.5) * bStep;
        for (const px of pinXs) {
          dummy.position.set(px, dims.ceilingY - 0.015, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(0.016, 0.012, 0.016);
          dummy.updateMatrix();
          ceilingPinsRef.current.setMatrixAt(ptr++, dummy.matrix);
        }
      }
      ceilingPinsRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [dims]);

  // Back wall segments around the doorway opening
  const backWallLeftWidth =
    dims.doorCenterX - dims.doorWidth / 2 - dims.xLeft;
  const backWallRightWidth =
    dims.xRight - (dims.doorCenterX + dims.doorWidth / 2);
  const backWallHeaderHeight =
    dims.ceilingY - (dims.doorBottomY + dims.doorHeight);

  return (
    <group name="auditorium-enclosure">
      {/* Main carpeted floor (row A surface at y = 0) */}
      <mesh
        position={[dims.roomCenterX, -0.05, dims.roomCenterZ]}
        receiveShadow={false}
      >
        <boxGeometry args={[dims.roomWidth, 0.1, dims.roomDepth]} />
        <meshStandardMaterial
          map={carpetTexture}
          normalMap={carpetNormalTexture}
          normalScale={surfaceDetail ? carpetNormalScale : flatNormalScale}
          color="#ffffff"
          roughness={0.95}
          metalness={0.02}
        />
      </mesh>

      {/* Subtle side-walkway floor runner strips */}
      <mesh position={[dims.xLeft + 0.42, 0.002, dims.roomCenterZ]}>
        <boxGeometry args={[0.38, 0.004, dims.roomDepth - 0.8]} />
        <meshStandardMaterial color="#151415" roughness={0.94} metalness={0.02} />
      </mesh>
      <mesh position={[dims.xRight - 0.42, 0.002, dims.roomCenterZ]}>
        <boxGeometry args={[0.38, 0.004, dims.roomDepth - 0.8]} />
        <meshStandardMaterial color="#151415" roughness={0.94} metalness={0.02} />
      </mesh>

      {/* Ceiling slab */}
      <mesh position={[dims.roomCenterX, dims.ceilingY + 0.05, dims.roomCenterZ]}>
        <boxGeometry args={[dims.roomWidth, 0.1, dims.roomDepth]} />
        <meshStandardMaterial
          color="#0a0a0b"
          roughness={0.95}
          metalness={0.02}
        />
      </mesh>

      {/* Left & right backing enclosure walls with vertical gradient */}
      <mesh
        geometry={sideWallGeometry}
        position={[dims.xLeft - 0.05, dims.ceilingY / 2, dims.roomCenterZ]}
      >
        <meshStandardMaterial
          color="#101011"
          vertexColors
          roughness={0.95}
          metalness={0.02}
        />
      </mesh>
      <mesh
        geometry={sideWallGeometry}
        position={[dims.xRight + 0.05, dims.ceilingY / 2, dims.roomCenterZ]}
      >
        <meshStandardMaterial
          color="#101011"
          vertexColors
          roughness={0.95}
          metalness={0.02}
        />
      </mesh>

      {/* Back wall split around doorway opening behind Row J gap */}
      <mesh
        position={[
          dims.xLeft + backWallLeftWidth / 2,
          dims.ceilingY / 2,
          dims.zBack + 0.05,
        ]}
      >
        <boxGeometry args={[backWallLeftWidth, dims.ceilingY, 0.1]} />
        <meshStandardMaterial
          color={PALETTE.bgHall}
          roughness={0.94}
          metalness={0.02}
        />
      </mesh>
      <mesh
        position={[
          dims.doorCenterX + dims.doorWidth / 2 + backWallRightWidth / 2,
          dims.ceilingY / 2,
          dims.zBack + 0.05,
        ]}
      >
        <boxGeometry args={[backWallRightWidth, dims.ceilingY, 0.1]} />
        <meshStandardMaterial
          color={PALETTE.bgHall}
          roughness={0.94}
          metalness={0.02}
        />
      </mesh>
      <mesh
        position={[
          dims.doorCenterX,
          dims.doorBottomY + dims.doorHeight + backWallHeaderHeight / 2,
          dims.zBack + 0.05,
        ]}
      >
        <boxGeometry args={[dims.doorWidth, backWallHeaderHeight, 0.1]} />
        <meshStandardMaterial
          color={PALETTE.bgHall}
          roughness={0.94}
          metalness={0.02}
        />
      </mesh>

      {/* Closed dark door inside doorway */}
      <mesh
        position={[
          dims.doorCenterX,
          dims.doorBottomY + dims.doorHeight / 2,
          dims.zBack + 0.02,
        ]}
      >
        <boxGeometry
          args={[dims.doorWidth - 0.06, dims.doorHeight - 0.04, 0.05]}
        />
        <meshStandardMaterial color="#080809" roughness={0.9} metalness={0.08} />
      </mesh>

      {/* Glowing cinema green EXIT sign + faint green halo above the back doorway */}
      <mesh
        position={[
          dims.doorCenterX,
          dims.doorBottomY + dims.doorHeight + 0.24,
          dims.zBack - 0.02,
        ]}
        rotation={[0, Math.PI, 0]}
      >
        <planeGeometry args={[0.52, 0.26]} />
        <meshBasicMaterial map={exitSignTexture} toneMapped={false} fog={false} />
      </mesh>
      {glowMode !== 'off' && (
        <mesh
          position={[
            dims.doorCenterX,
            dims.doorBottomY + dims.doorHeight + 0.24,
            dims.zBack - 0.028,
          ]}
          rotation={[0, Math.PI, 0]}
          renderOrder={2}
        >
          <planeGeometry args={[1.15, 0.72]} />
          <meshBasicMaterial
            map={spillTexture}
            color="#22c55e"
            transparent
            opacity={0.14}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
            fog={false}
          />
        </mesh>
      )}

      {/* Projection booth housing & plain dark unlit glass window high on back wall */}
      <group position={[0, 6.95, dims.zBack - 0.08]}>
        <mesh>
          <boxGeometry args={[2.0, 0.9, 0.22]} />
          <meshStandardMaterial color="#070708" roughness={0.94} />
        </mesh>
        <mesh position={[0, -0.04, -0.12]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[0.9, 0.28]} />
          <meshStandardMaterial
            color="#090a0c"
            roughness={0.35}
            metalness={0.2}
          />
        </mesh>
      </group>

      {/* Instanced concrete-grey stepped risers (rows B-J) */}
      <instancedMesh ref={risersRef} args={[undefined, undefined, 9]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#222224"
          roughness={0.85}
          metalness={0.04}
        />
      </instancedMesh>

      {/* Instanced 2 cm front lip strips along risers (rows B-J) */}
      <instancedMesh ref={riserLipsRef} args={[undefined, undefined, 9]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#2c2c2f"
          roughness={0.78}
          metalness={0.06}
        />
      </instancedMesh>

      {/* Row-level fake AO strips grounding risers to lower treads */}
      <instancedMesh
        ref={riserAoRef}
        args={[undefined, undefined, 18]}
        renderOrder={1}
      >
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          map={linearAoTexture}
          transparent
          opacity={0.85}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </instancedMesh>

      {/* Instanced riser front-edge 1 cm neutral-white step strips */}
      <instancedMesh ref={riserLedsRef} args={[undefined, undefined, 9]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#262626"
          emissive="#dcdad5"
          emissiveIntensity={0.5}
          toneMapped={false}
        />
      </instancedMesh>

      {/* Instanced tiny (~2 cm) sparse neutral-white walkway floor step markers */}
      <instancedMesh ref={walkwayLightsRef} args={[undefined, undefined, 20]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#2c2c2b"
          emissive="#e6e4df"
          emissiveIntensity={1.08}
          toneMapped={false}
        />
      </instancedMesh>

      {/* Merged row-letter labels A..J facing the front seat view */}
      <mesh geometry={rowLettersGeometry}>
        <meshBasicMaterial
          map={rowLettersTexture}
          color="#e8e2d4"
          transparent
          opacity={0.75}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>

      {/* Staggered side acoustic fabric panel bays (32 instances) */}
      <instancedMesh
        ref={panelsRef}
        args={[panelGeometry, undefined, BAY_COUNT * 2]}
      >
        <meshStandardMaterial
          color="#ffffff"
          vertexColors
          normalMap={acousticFabricNormalTexture}
          normalScale={surfaceDetail ? wallFabricNormalScale : flatNormalScale}
          roughness={0.95}
          metalness={0.01}
        />
      </instancedMesh>

      {/* Upper 60% vertical acoustic wall fins across all side bays (384 instances, 1 draw call) */}
      <instancedMesh
        ref={wallFinsRef}
        args={[finGeometry, undefined, WALL_FIN_COUNT]}
      >
        <meshStandardMaterial
          color="#1b1a19"
          vertexColors
          roughness={0.7}
          metalness={0.04}
        />
      </instancedMesh>

      {/* Dark horizontal skirting rail (~0.9 m) & floor baseboard */}
      <instancedMesh ref={wallRailsRef} args={[undefined, undefined, 4]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#0d0d0e"
          roughness={0.75}
          metalness={0.04}
        />
      </instancedMesh>

      {/* Subtle edge-free static neutral wash along front-most side wall bays (by Row E) */}
      {glowMode !== 'off' && (
        <>
          <mesh
            position={[dims.xLeft + 0.18, dims.ceilingY * 0.46, 3.4]}
            rotation={[0, Math.PI / 2, 0]}
            renderOrder={2}
          >
            <planeGeometry args={[6.8, dims.ceilingY * 0.85]} />
            <meshBasicMaterial
              map={spillTexture}
              color="#e8e8ee"
              transparent
              opacity={0.045}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-1}
              blending={THREE.AdditiveBlending}
              toneMapped={false}
            />
          </mesh>
          <mesh
            position={[dims.xRight - 0.18, dims.ceilingY * 0.46, 3.4]}
            rotation={[0, -Math.PI / 2, 0]}
            renderOrder={2}
          >
            <planeGeometry args={[6.8, dims.ceilingY * 0.85]} />
            <meshBasicMaterial
              map={spillTexture}
              color="#e8e8ee"
              transparent
              opacity={0.045}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-1}
              blending={THREE.AdditiveBlending}
              toneMapped={false}
            />
          </mesh>
        </>
      )}

      {/* Thinner darker ceiling acoustic baffles (first 5 catch subtle static neutral spill) */}
      <instancedMesh
        ref={bafflesRef}
        args={[undefined, undefined, BAFFLE_COUNT]}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#ffffff"
          roughness={0.94}
          metalness={0.02}
        />
      </instancedMesh>

      {/* Tiny neutral-white ceiling pin downlights (18 total, emissive meshes) */}
      <instancedMesh
        ref={ceilingPinsRef}
        args={[undefined, undefined, CEILING_PIN_COUNT]}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#2a2a28"
          emissive="#e6e4df"
          emissiveIntensity={0.35}
          toneMapped={false}
        />
      </instancedMesh>
    </group>
  );
}

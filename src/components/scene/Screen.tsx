'use client';

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type RefObject,
} from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { HALL, HALL_DERIVED } from '@/config/hall.config';
import { QUALITY_CONFIG } from '@/lib/quality';
import {
  useBookingStore,
  type QualityTier,
} from '@/store/useBookingStore';
import {
  createCurvedMaskingBorderGeometry,
  createCurvedScreenGeometry,
  createCurvedStagePlatformGeometry,
  createCurvedStageStripGeometry,
} from './builders/createScreenGeometry';
import {
  createAcousticFabricNormalTexture,
  createScreenPerforationTexture,
  createSoftRadialSpillTexture,
} from './builders/createTextures';

const FRONT_WALL_Z = HALL.frontWallZ;
const STAGE_HEIGHT = 0.22;
const SOFFIT_DROP = 0.4;
const RETURN_WIDTH = 0.3;

const LEFT_DOOR_MIN_X = HALL_DERIVED.hallDoorCenterX - HALL.doorWidth / 2;
const LEFT_DOOR_MAX_X = HALL_DERIVED.hallDoorCenterX + HALL.doorWidth / 2;
const RIGHT_DOOR_MIN_X = HALL_DERIVED.mirroredDoorCenterX - HALL.doorWidth / 2;
const RIGHT_DOOR_MAX_X = HALL_DERIVED.mirroredDoorCenterX + HALL.doorWidth / 2;
const DOOR_OPENING_H = HALL.doorHeight;

type ScreenProps = {
  materialRef: RefObject<THREE.MeshBasicMaterial | null>;
  quality: QualityTier;
};

export function Screen({ materialRef, quality }: ScreenProps) {
  const invalidate = useThree((s) => s.invalidate);
  const surfaceDetail = QUALITY_CONFIG[quality].surfaceDetail;
  const glowMode = QUALITY_CONFIG[quality].ledGlowMode;

  const dims = useMemo(() => {
    const xLeft = -(HALL.seatBlockWidth / 2) - HALL.sideMargin;
    const xRight =
      HALL.seatBlockWidth / 2 +
      HALL_DERIVED.rowJOverhangRight +
      HALL.sideMargin;
    const roomCenterX = (xLeft + xRight) / 2;
    const roomWidth = HALL_DERIVED.roomWidth;
    const ceilingY = HALL.ceilingHeight;

    // Keep physical front-wall panel dimensions (~0.9 m x 2.1 m) consistent
    const panelCols = Math.max(12, Math.round(roomWidth / 0.9));
    const panelRows = Math.max(4, Math.round(ceilingY / 2.12));
    const soffitDepth = Math.max(0.85, HALL_DERIVED.screenCurveDepth + 0.16);
    const returnDepth = Math.max(0.68, HALL_DERIVED.screenCurveDepth + 0.02);

    return {
      xLeft,
      xRight,
      roomCenterX,
      roomWidth,
      ceilingY,
      panelCols,
      panelRows,
      panelCount: panelCols * panelRows,
      soffitDepth,
      returnDepth,
    };
  }, []);

  const screenGeometry = useMemo(
    () =>
      createCurvedScreenGeometry(
        HALL_DERIVED.screenWidth,
        HALL_DERIVED.screenHeight,
        HALL_DERIVED.screenCurveDepth,
        96,
        24,
      ),
    [],
  );
  const borderGeometry = useMemo(
    () =>
      createCurvedMaskingBorderGeometry(
        HALL_DERIVED.screenBorderWidth,
        0.08,
        0.04,
      ),
    [],
  );
  const stageGeometry = useMemo(
    () =>
      createCurvedStagePlatformGeometry(
        HALL_DERIVED.screenStageWidth,
        STAGE_HEIGHT,
        0.62,
        FRONT_WALL_Z,
        0.03,
        64,
      ),
    [],
  );
  const stageStripGeometry = useMemo(
    () =>
      createCurvedStageStripGeometry(
        HALL_DERIVED.screenStageWidth - 0.16,
        STAGE_HEIGHT - 0.045,
        0.626,
        0.01,
        64,
      ),
    [],
  );

  const spillTexture = useMemo(() => createSoftRadialSpillTexture(), []);
  const perfTexture = useMemo(() => createScreenPerforationTexture(), []);
  const perfRepeat = useMemo(
    () =>
      new THREE.Vector2(
        36 * HALL_DERIVED.screenScale,
        15 * HALL_DERIVED.screenScale,
      ),
    [],
  );
  const fabricNormalTexture = useMemo(
    () => createAcousticFabricNormalTexture(),
    [],
  );
  const borderNormalScale = useMemo(() => new THREE.Vector2(0.45, 0.45), []);
  const panelNormalScale = useMemo(() => new THREE.Vector2(0.55, 0.55), []);
  const flatNormalScale = useMemo(() => new THREE.Vector2(0, 0), []);

  const frontPanelsRef = useRef<THREE.InstancedMesh>(null);
  const shaderSetupRef = useRef<boolean>(false);

  useEffect(() => {
    return () => {
      screenGeometry.dispose();
      borderGeometry.dispose();
      stageGeometry.dispose();
      stageStripGeometry.dispose();
      spillTexture.dispose();
      perfTexture.dispose();
      fabricNormalTexture.dispose();
    };
  }, [
    borderGeometry,
    fabricNormalTexture,
    perfTexture,
    screenGeometry,
    spillTexture,
    stageGeometry,
    stageStripGeometry,
  ]);

  // Configure screen micro-perforation, +5% center hot-spot, vignette, and 0.86 cap
  // so video luminance stays safely below the 0.95 bloom threshold (no bloom pulse).
  useLayoutEffect(() => {
    const mat = materialRef.current;
    if (!mat) return;

    const targetPerfStrength = surfaceDetail ? 0.14 : 0.0;

    if (!shaderSetupRef.current) {
      shaderSetupRef.current = true;
      const strengthUniform = { value: targetPerfStrength };
      mat.userData.perfStrengthUniform = strengthUniform;
      mat.customProgramCacheKey = () => 'cinema-screen-surface-v2';
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uPerfMap = { value: perfTexture };
        shader.uniforms.uPerfStrength = strengthUniform;
        shader.uniforms.uPerfRepeat = { value: perfRepeat };

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
varying vec2 vScreenUv;`,
          )
          .replace(
            '#include <uv_vertex>',
            `#include <uv_vertex>
vScreenUv = uv;`,
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
uniform sampler2D uPerfMap;
uniform float uPerfStrength;
uniform vec2 uPerfRepeat;
varying vec2 vScreenUv;`,
          )
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
vec2 screenCentered = vScreenUv - 0.5;
float screenR2 = dot(screenCentered, screenCentered);
float lensFalloff = 1.05 - screenR2 * 0.25;
float perfSample = texture2D(uPerfMap, vScreenUv * uPerfRepeat).r;
float perfMod = mix(1.0, perfSample, uPerfStrength);
diffuseColor.rgb *= perfMod * lensFalloff * 0.86;`,
          );
      };
      mat.needsUpdate = true;
    } else if (mat.userData.perfStrengthUniform) {
      (mat.userData.perfStrengthUniform as { value: number }).value =
        targetPerfStrength;
    }
    if (useBookingStore.getState().appState !== 'LEADER') {
      invalidate();
    }
  }, [invalidate, materialRef, perfRepeat, perfTexture, surfaceDetail]);

  // Populate instanced acoustic front-wall panels behind screen (real-world ~0.9 m x 2.1 m)
  useLayoutEffect(() => {
    const mesh = frontPanelsRef.current;
    if (!mesh) return;

    const dummy = new THREE.Object3D();
    const toneA = new THREE.Color('#101011');
    const toneB = new THREE.Color('#151516');

    const gap = 0.015;
    const colSpan =
      (dims.roomWidth - gap * (dims.panelCols + 1)) / dims.panelCols;
    const rowSpan =
      (dims.ceilingY - gap * (dims.panelRows + 1)) / dims.panelRows;

    let ptr = 0;
    for (let r = 0; r < dims.panelRows; r++) {
      const cellYMin = gap + r * (rowSpan + gap);
      const cellYMax = cellYMin + rowSpan;
      for (let c = 0; c < dims.panelCols; c++) {
        const cellXMin = dims.xLeft + gap + c * (colSpan + gap);
        const cellXMax = cellXMin + colSpan;

        let adjustedMinX = cellXMin;
        let adjustedMaxX = cellXMax;
        let adjustedMinY = cellYMin;
        const adjustedMaxY = cellYMax;

        // Trim front-wall acoustic panels cleanly around both side doors so zero panels clip
        if (adjustedMinY < DOOR_OPENING_H) {
          for (const [dMinX, dMaxX] of [
            [LEFT_DOOR_MIN_X, LEFT_DOOR_MAX_X],
            [RIGHT_DOOR_MIN_X, RIGHT_DOOR_MAX_X],
          ]) {
            const overlapsX = adjustedMaxX > dMinX - 0.01 && adjustedMinX < dMaxX + 0.01;
            if (!overlapsX) continue;

            const leftRem = Math.max(0, dMinX - 0.015 - adjustedMinX);
            const rightRem = Math.max(0, adjustedMaxX - (dMaxX + 0.015));
            const topRem = Math.max(0, adjustedMaxY - (DOOR_OPENING_H + 0.015));

            if (leftRem >= rightRem && leftRem > 0.08) {
              adjustedMaxX = dMinX - 0.015;
            } else if (rightRem > 0.08) {
              adjustedMinX = dMaxX + 0.015;
            } else if (topRem > 0.08) {
              adjustedMinY = DOOR_OPENING_H + 0.015;
            } else {
              adjustedMaxX = adjustedMinX;
            }
          }
        }

        const w = Math.max(0, adjustedMaxX - adjustedMinX);
        const h = Math.max(0, adjustedMaxY - adjustedMinY);
        if (w <= 0.01 || h <= 0.01) {
          continue;
        }
        dummy.position.set(
          (adjustedMinX + adjustedMaxX) / 2,
          (adjustedMinY + adjustedMaxY) / 2,
          FRONT_WALL_Z + 0.02,
        );
        dummy.scale.set(w, h, 0.03);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(ptr, dummy.matrix);
        mesh.setColorAt(ptr, (r + c) % 2 === 0 ? toneA : toneB);
        ptr++;
      }
    }

    mesh.count = ptr;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
  }, [dims]);

  const ceilingSpillDepth = 3.2 * Math.sqrt(HALL_DERIVED.screenScale);

  const topHeaderHeight = Math.max(0.1, dims.ceilingY - DOOR_OPENING_H);
  const leftJambWidth = Math.max(0.05, LEFT_DOOR_MIN_X - dims.xLeft);
  const centerBackingWidth = Math.max(0.1, RIGHT_DOOR_MIN_X - LEFT_DOOR_MAX_X);
  const rightJambWidth = Math.max(0.05, dims.xRight - RIGHT_DOOR_MAX_X);

  return (
    <group name="cinema-screen-assembly">
      {/* Dark reveal backing wall split cleanly around left and right front doors */}
      <mesh
        position={[
          dims.roomCenterX,
          DOOR_OPENING_H + topHeaderHeight / 2,
          FRONT_WALL_Z - 0.02,
        ]}
      >
        <boxGeometry args={[dims.roomWidth, topHeaderHeight, 0.06]} />
        <meshStandardMaterial color="#060607" roughness={0.98} metalness={0} />
      </mesh>
      <mesh
        position={[
          dims.xLeft + leftJambWidth / 2,
          DOOR_OPENING_H / 2,
          FRONT_WALL_Z - 0.02,
        ]}
      >
        <boxGeometry args={[leftJambWidth, DOOR_OPENING_H, 0.06]} />
        <meshStandardMaterial color="#060607" roughness={0.98} metalness={0} />
      </mesh>
      <mesh
        position={[
          (LEFT_DOOR_MAX_X + RIGHT_DOOR_MIN_X) / 2,
          DOOR_OPENING_H / 2,
          FRONT_WALL_Z - 0.02,
        ]}
      >
        <boxGeometry args={[centerBackingWidth, DOOR_OPENING_H, 0.06]} />
        <meshStandardMaterial color="#060607" roughness={0.98} metalness={0} />
      </mesh>
      <mesh
        position={[
          RIGHT_DOOR_MAX_X + rightJambWidth / 2,
          DOOR_OPENING_H / 2,
          FRONT_WALL_Z - 0.02,
        ]}
      >
        <boxGeometry args={[rightJambWidth, DOOR_OPENING_H, 0.06]} />
        <meshStandardMaterial color="#060607" roughness={0.98} metalness={0} />
      </mesh>

      {/* Grid of acoustic panels across the entire front screen wall */}
      <instancedMesh
        ref={frontPanelsRef}
        args={[undefined, undefined, dims.panelCount]}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#ffffff"
          normalMap={fabricNormalTexture}
          normalScale={surfaceDetail ? panelNormalScale : flatNormalScale}
          roughness={0.95}
          metalness={0.02}
        />
      </instancedMesh>

      {/* Recessed top ceiling soffit (0.40 m drop) & 0.30 m side returns framing the front wall */}
      <mesh
        position={[
          dims.roomCenterX,
          dims.ceilingY - SOFFIT_DROP / 2,
          FRONT_WALL_Z + dims.soffitDepth / 2,
        ]}
      >
        <boxGeometry args={[dims.roomWidth, SOFFIT_DROP, dims.soffitDepth]} />
        <meshStandardMaterial color="#060607" roughness={0.96} metalness={0.02} />
      </mesh>
      <mesh
        position={[
          dims.xLeft + RETURN_WIDTH / 2,
          dims.ceilingY / 2,
          FRONT_WALL_Z + dims.returnDepth / 2,
        ]}
      >
        <boxGeometry args={[RETURN_WIDTH, dims.ceilingY, dims.returnDepth]} />
        <meshStandardMaterial color="#070708" roughness={0.95} metalness={0.02} />
      </mesh>
      <mesh
        position={[
          dims.xRight - RETURN_WIDTH / 2,
          dims.ceilingY / 2,
          FRONT_WALL_Z + dims.returnDepth / 2,
        ]}
      >
        <boxGeometry args={[RETURN_WIDTH, dims.ceilingY, dims.returnDepth]} />
        <meshStandardMaterial color="#070708" roughness={0.95} metalness={0.02} />
      </mesh>

      {/* Static edge-free radial spill halo onto front wall behind screen (~2x screen size) */}
      <mesh
        position={[0, HALL_DERIVED.screenCenterY, FRONT_WALL_Z + 0.07]}
        renderOrder={2}
      >
        <planeGeometry
          args={[HALL_DERIVED.screenWidth * 2.0, HALL_DERIVED.screenHeight * 2.1]}
        />
        <meshBasicMaterial
          map={spillTexture}
          color="#e8e8ee"
          transparent
          opacity={glowMode === 'off' ? 0.06 : 0.12}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
          fog={false}
        />
      </mesh>

      {/* Static overhead front-ceiling screen spill gradient */}
      {glowMode !== 'off' && (
        <mesh
          position={[
            0,
            dims.ceilingY - SOFFIT_DROP - 0.025,
            1.35 * Math.sqrt(HALL_DERIVED.screenScale),
          ]}
          rotation={[Math.PI / 2, 0, 0]}
          renderOrder={2}
        >
          <planeGeometry
            args={[HALL_DERIVED.screenWidth * 1.45, ceilingSpillDepth]}
          />
          <meshBasicMaterial
            map={spillTexture}
            color="#e8e8ee"
            transparent
            opacity={glowMode === 'full' ? 0.06 : 0.04}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            blending={THREE.AdditiveBlending}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      )}

      {/* Curved projection screen (96x24) */}
      <mesh
        geometry={screenGeometry}
        position={[0, HALL_DERIVED.screenCenterY, 0.04]}
      >
        <meshBasicMaterial
          ref={materialRef}
          color="#ffffff"
          toneMapped={false}
          fog={false}
        />
      </mesh>

      {/* Tailored continuous curved #030303 velvet masking border */}
      <mesh
        geometry={borderGeometry}
        position={[0, HALL_DERIVED.screenCenterY, 0.04]}
      >
        <meshStandardMaterial
          color="#030303"
          roughness={1}
          metalness={0}
          normalMap={fabricNormalTexture}
          normalScale={surfaceDetail ? borderNormalScale : flatNormalScale}
          fog={false}
        />
      </mesh>

      {/* Low curved stage platform with rounded 3 cm lip & satin top */}
      <mesh geometry={stageGeometry}>
        <meshStandardMaterial
          color="#0d0d0e"
          roughness={0.36}
          metalness={0.08}
        />
      </mesh>

      {/* Static glossy screen reflection sheen on the stage deck */}
      <mesh
        position={[0, STAGE_HEIGHT + 0.008, 0.28]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={2}
      >
        <planeGeometry args={[HALL_DERIVED.screenStageWidth - 0.8, 1.15]} />
        <meshBasicMaterial
          map={spillTexture}
          color="#e8e8ee"
          transparent
          opacity={glowMode === 'off' ? 0.04 : 0.09}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </mesh>

      {/* Subtle 1 cm curved neutral-white accent strip on platform front edge */}
      <mesh geometry={stageStripGeometry}>
        <meshStandardMaterial
          color="#1a1a1a"
          emissive="#e6e4df"
          emissiveIntensity={0.3}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

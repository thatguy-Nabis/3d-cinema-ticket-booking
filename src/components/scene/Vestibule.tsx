'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { HALL, HALL_DERIVED } from '@/config/hall.config';
import {
  getIntroProgress,
  subscribeIntroProgress,
} from '@/lib/introProgress';
import { introTimeline } from '@/lib/introTimeline';
import { QUALITY_CONFIG } from '@/lib/quality';
import { getSceneTexture } from '@/lib/sceneAssetsCache';
import { useBookingStore } from '@/store/useBookingStore';
import { OuterDoubleDoors } from './IntroDoors';

const PIN_LIGHT_COUNT = 6;

/**
 * Temporary pre-hall architectural sequence rendered ONLY during DOORS (and prewarmed
 * invisibly while in LEADER so shader compile finishes behind the leader curtain).
 */
export function Vestibule() {
  const quality = useBookingStore((s) => s.quality);
  const { surfaceDetail } = QUALITY_CONFIG[quality];

  const seamLineMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const floorLeakMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const vestFloorWedgeMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const vestEndGradMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const ceilingPinsRef = useRef<THREE.InstancedMesh>(null);

  const anteW = HALL.antechamberWidth; // 12.0 m
  const anteD = HALL.antechamberDepth; // 6.0 m
  const anteH = HALL.antechamberHeight; // 4.0 m

  const vestW = HALL.vestibuleWidth; // 3.2 m
  const vestL = HALL.vestibuleLength; // 9.0 m
  const vestH = HALL.vestibuleHeight; // 3.0 m

  const doorCenterX = HALL_DERIVED.hallDoorCenterX; // -6.65
  const outerZ = HALL_DERIVED.outerDoorZ; // -9.35
  const frontZ = HALL.frontWallZ; // -0.35

  const outerOpenW = HALL.outerDoorLeafWidth * 2 + 0.06; // 2.06 m clear aperture
  const outerOpenH = HALL.outerDoorHeight + 0.04; // 2.24 m clear aperture

  const carpetTex = useMemo(() => getSceneTexture('carpet'), []);
  const carpetNormalTex = useMemo(() => getSceneTexture('carpetNormal'), []);
  const wallNormalTex = useMemo(
    () => getSceneTexture('acousticFabricNormal'),
    [],
  );
  const spillTex = useMemo(() => getSceneTexture('softRadialSpill'), []);

  const wallDecalW = 5.4;
  const wallDecalH = anteH;
  const wallDecalTex = useMemo(
    () => getSceneTexture('antechamberWallDecal'),
    [],
  );

  const normalScale = useMemo(() => new THREE.Vector2(0.42, 0.42), []);
  const flatScale = useMemo(() => new THREE.Vector2(0, 0), []);

  // Populate vestibule ceiling static pin downlights
  useLayoutEffect(() => {
    const mesh = ceilingPinsRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < PIN_LIGHT_COUNT; i++) {
      const z = outerZ + 1.1 + i * ((vestL - 2.2) / (PIN_LIGHT_COUNT - 1));
      dummy.position.set(doorCenterX, vestH - 0.015, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.022, 0.012, 0.022);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [doorCenterX, outerZ, vestH, vestL]);

  // Steady progress-driven door-leak spill (zero time animation, zero flicker)
  useLayoutEffect(() => {
    const syncSpill = (p: number) => {
      const sample = introTimeline(p);
      const openingFrac = Math.max(0, (sample.leakStrength - 0.1) / 0.9);
      const closedHintFade = Math.max(0, 1 - openingFrac * 4.5);

      if (seamLineMatRef.current) {
        seamLineMatRef.current.opacity = 0.09 * closedHintFade;
      }
      if (floorLeakMatRef.current) {
        floorLeakMatRef.current.opacity = 0.11 * closedHintFade;
      }
      if (vestFloorWedgeMatRef.current) {
        vestFloorWedgeMatRef.current.opacity = 0.012 + 0.08 * openingFrac;
      }
      if (vestEndGradMatRef.current) {
        vestEndGradMatRef.current.opacity = 0.015 * openingFrac;
      }
    };
    syncSpill(getIntroProgress());
    return subscribeIntroProgress(syncSpill);
  }, []);

  const wallThick = 0.14;
  const anteLeftJambW = anteW / 2 - outerOpenW / 2;
  const anteRightJambW = anteW / 2 - outerOpenW / 2;
  const anteHeaderH = anteH - outerOpenH;
  const anteCenterZ = outerZ - anteD / 2;
  const vestCenterZ = (outerZ + frontZ) / 2;

  return (
    <group name="intro-sequence-stage" visible>
      {/* Outer double matte-black steel fire doors matching reference door.png */}
      <OuterDoubleDoors />

      {/* Antechamber (where user stands at progress = 0 facing +z toward the double doors) */}
      <group name="intro-antechamber">
        {/* Carpeted floor */}
        <mesh position={[doorCenterX, -0.05, anteCenterZ]}>
          <boxGeometry args={[anteW, 0.1, anteD]} />
          <meshStandardMaterial
            map={carpetTex}
            normalMap={carpetNormalTex}
            normalScale={surfaceDetail ? normalScale : flatScale}
            color="#ffffff"
            roughness={0.94}
            metalness={0.02}
          />
        </mesh>

        {/* Neutral dark ceiling */}
        <mesh position={[doorCenterX, anteH + 0.05, anteCenterZ]}>
          <boxGeometry args={[anteW, 0.1, anteD]} />
          <meshStandardMaterial color="#0a0a0b" roughness={0.95} metalness={0.02} />
        </mesh>

        {/* Charcoal #232325 back & side walls (contrasts clearly against matte black steel doors) */}
        <mesh position={[doorCenterX, anteH / 2, outerZ - anteD - wallThick / 2]}>
          <boxGeometry args={[anteW, anteH, wallThick]} />
          <meshStandardMaterial
            color="#232325"
            normalMap={wallNormalTex}
            normalScale={surfaceDetail ? normalScale : flatScale}
            roughness={0.86}
            metalness={0.02}
          />
        </mesh>
        <mesh position={[doorCenterX - anteW / 2 - wallThick / 2, anteH / 2, anteCenterZ]}>
          <boxGeometry args={[wallThick, anteH, anteD]} />
          <meshStandardMaterial
            color="#232325"
            normalMap={wallNormalTex}
            normalScale={surfaceDetail ? normalScale : flatScale}
            roughness={0.86}
            metalness={0.02}
          />
        </mesh>
        <mesh position={[doorCenterX + anteW / 2 + wallThick / 2, anteH / 2, anteCenterZ]}>
          <boxGeometry args={[wallThick, anteH, anteD]} />
          <meshStandardMaterial
            color="#232325"
            normalMap={wallNormalTex}
            normalScale={surfaceDetail ? normalScale : flatScale}
            roughness={0.86}
            metalness={0.02}
          />
        </mesh>

        {/* Charcoal #232325 door wall with clean aperture for OuterDoubleDoors */}
        <mesh
          position={[
            doorCenterX - outerOpenW / 2 - anteRightJambW / 2,
            anteH / 2,
            outerZ,
          ]}
        >
          <boxGeometry args={[anteRightJambW, anteH, wallThick]} />
          <meshStandardMaterial
            color="#232325"
            normalMap={wallNormalTex}
            normalScale={surfaceDetail ? normalScale : flatScale}
            roughness={0.86}
            metalness={0.02}
          />
        </mesh>
        <mesh
          position={[
            doorCenterX + outerOpenW / 2 + anteLeftJambW / 2,
            anteH / 2,
            outerZ,
          ]}
        >
          <boxGeometry args={[anteLeftJambW, anteH, wallThick]} />
          <meshStandardMaterial
            color="#232325"
            normalMap={wallNormalTex}
            normalScale={surfaceDetail ? normalScale : flatScale}
            roughness={0.86}
            metalness={0.02}
          />
        </mesh>
        <mesh
          position={[doorCenterX, outerOpenH + anteHeaderH / 2, outerZ]}
        >
          <boxGeometry args={[outerOpenW, anteHeaderH, wallThick]} />
          <meshStandardMaterial
            color="#232325"
            normalMap={wallNormalTex}
            normalScale={surfaceDetail ? normalScale : flatScale}
            roughness={0.86}
            metalness={0.02}
          />
        </mesh>

        {/* Static soft radial neutral-white wall gradient framing the outer doors (door hole cut out) */}
        <mesh
          position={[doorCenterX, wallDecalH / 2, outerZ - wallThick / 2 - 0.008]}
          rotation={[0, Math.PI, 0]}
          renderOrder={2}
        >
          <planeGeometry args={[wallDecalW, wallDecalH]} />
          <meshBasicMaterial
            map={wallDecalTex}
            color="#f0efec"
            transparent
            opacity={0.34}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
          />
        </mesh>

        {/* Subtle static neutral light line along center seam & threshold when closed */}
        <mesh
          position={[doorCenterX, 1.1, outerZ - 0.029]}
          rotation={[0, Math.PI, 0]}
          renderOrder={3}
        >
          <planeGeometry args={[0.006, 2.16]} />
          <meshBasicMaterial
            ref={seamLineMatRef}
            color="#e8e8ec"
            transparent
            opacity={0.09}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
          />
        </mesh>
        <mesh
          position={[doorCenterX, 0.006, outerZ - 0.032]}
          rotation={[0, Math.PI, 0]}
          renderOrder={3}
        >
          <planeGeometry args={[1.96, 0.012]} />
          <meshBasicMaterial
            ref={floorLeakMatRef}
            color="#e8e8ec"
            transparent
            opacity={0.11}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Dark neutral vestibule corridor connecting outer doors to hall front-left side door */}
      <group name="intro-vestibule">
        <mesh position={[doorCenterX, -0.05, vestCenterZ]}>
          <boxGeometry args={[vestW, 0.1, vestL]} />
          <meshStandardMaterial
            map={carpetTex}
            normalMap={carpetNormalTex}
            normalScale={surfaceDetail ? normalScale : flatScale}
            color="#ffffff"
            roughness={0.94}
            metalness={0.02}
          />
        </mesh>
        <mesh position={[doorCenterX, vestH + 0.05, vestCenterZ]}>
          <boxGeometry args={[vestW, 0.1, vestL]} />
          <meshStandardMaterial color="#0a0a0b" roughness={0.95} metalness={0.02} />
        </mesh>
        <mesh position={[doorCenterX - vestW / 2 - wallThick / 2, vestH / 2, vestCenterZ]}>
          <boxGeometry args={[wallThick, vestH, vestL]} />
          <meshStandardMaterial
            color="#151516"
            normalMap={wallNormalTex}
            normalScale={surfaceDetail ? normalScale : flatScale}
            roughness={0.92}
            metalness={0.02}
          />
        </mesh>
        <mesh position={[doorCenterX + vestW / 2 + wallThick / 2, vestH / 2, vestCenterZ]}>
          <boxGeometry args={[wallThick, vestH, vestL]} />
          <meshStandardMaterial
            color="#151516"
            normalMap={wallNormalTex}
            normalScale={surfaceDetail ? normalScale : flatScale}
            roughness={0.92}
            metalness={0.02}
          />
        </mesh>

        {/* End-wall surround around the hall side doorway (seals corridor cleanly up to FRONT_WALL_Z) */}
        <mesh position={[doorCenterX - HALL.doorWidth / 2 - (vestW / 2 - HALL.doorWidth / 2) / 2, vestH / 2, frontZ - 0.05]}>
          <boxGeometry args={[vestW / 2 - HALL.doorWidth / 2, vestH, 0.08]} />
          <meshStandardMaterial
            color="#151516"
            normalMap={wallNormalTex}
            normalScale={surfaceDetail ? normalScale : flatScale}
            roughness={0.92}
            metalness={0.02}
          />
        </mesh>
        <mesh position={[doorCenterX + HALL.doorWidth / 2 + (vestW / 2 - HALL.doorWidth / 2) / 2, vestH / 2, frontZ - 0.05]}>
          <boxGeometry args={[vestW / 2 - HALL.doorWidth / 2, vestH, 0.08]} />
          <meshStandardMaterial
            color="#151516"
            normalMap={wallNormalTex}
            normalScale={surfaceDetail ? normalScale : flatScale}
            roughness={0.92}
            metalness={0.02}
          />
        </mesh>
        <mesh position={[doorCenterX, HALL.doorHeight + (vestH - HALL.doorHeight) / 2, frontZ - 0.05]}>
          <boxGeometry args={[HALL.doorWidth + 0.02, vestH - HALL.doorHeight, 0.08]} />
          <meshStandardMaterial
            color="#151516"
            normalMap={wallNormalTex}
            normalScale={surfaceDetail ? normalScale : flatScale}
            roughness={0.92}
            metalness={0.02}
          />
        </mesh>

        {/* Neutral-white tiny static ceiling pin downlights inside vestibule */}
        <instancedMesh
          ref={ceilingPinsRef}
          args={[undefined, undefined, PIN_LIGHT_COUNT]}
        >
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial
            color="#2a2a28"
            emissive="#e6e4df"
            emissiveIntensity={0.42}
            toneMapped={false}
          />
        </instancedMesh>

        {/* Progress-driven static floor spill wedge inside vestibule */}
        <mesh
          position={[doorCenterX, 0.008, outerZ + 2.5]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={2}
        >
          <planeGeometry args={[2.6, 5.2]} />
          <meshBasicMaterial
            ref={vestFloorWedgeMatRef}
            map={spillTex}
            color="#ebeae6"
            transparent
            opacity={0.012}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
          />
        </mesh>

        {/* Subtle floor wash near hall doorway (progress-driven, zero center hotspot on door leaf) */}
        <mesh
          position={[doorCenterX, 0.01, frontZ - 0.9]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={2}
        >
          <planeGeometry args={[2.4, 2.2]} />
          <meshBasicMaterial
            ref={vestEndGradMatRef}
            map={spillTex}
            color="#e8e8ee"
            transparent
            opacity={0}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

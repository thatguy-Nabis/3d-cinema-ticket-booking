'use client';

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import { Html } from '@react-three/drei';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import gsap from 'gsap';
import * as THREE from 'three';
import { PALETTE } from '@/config/palette.config';
import {
  CURRENCY,
  MAX_SEATS_PER_BOOKING,
  tierForRow,
} from '@/config/pricing.config';
import { ALL_SEATS, SEAT_BY_ID } from '@/lib/seatLayout';
import { QUALITY_CONFIG } from '@/lib/quality';
import { useBookingStore } from '@/store/useBookingStore';
import {
  CHAIR_CUSHION_BOTTOM_Y,
  createChairGeometry,
} from './builders/createChairGeometry';
import {
  createContactShadowTexture,
  createFabricBumpTexture,
  createSelectionRingTexture,
} from './builders/createTextures';

const EMPTY_TAKEN: readonly string[] = [];
const DRAG_THRESHOLD_PX = 6;

const SEAT_INDEX_BY_ID = new Map<string, number>(
  ALL_SEATS.map((seat, idx) => [seat.id, idx]),
);

const COLOR_AVAILABLE = new THREE.Color(PALETTE.seatAvailable);
const COLOR_HOVER = new THREE.Color(PALETTE.seatHover);
const COLOR_SELECTED = new THREE.Color(PALETTE.seatSelected);
const COLOR_POV = new THREE.Color(PALETTE.seatPov);
const COLOR_POV_BRIGHT = new THREE.Color('#93c5fd');
const COLOR_TAKEN = new THREE.Color('#4a4640');
const COLOR_RIPPLE_FLASH = new THREE.Color('#ffffff');
const COLOR_RIPPLE_WAVE = new THREE.Color('#7dd3fc');
const SHEEN_COLOR = new THREE.Color('#2d2d30');

const CHAIR_SHADER_CACHE_KEY = 'cinema-chair-tint-mask-v1';
const getChairShaderCacheKey = () => CHAIR_SHADER_CACHE_KEY;

function configureChairMaterialShader(
  shader: THREE.WebGLProgramParametersWithUniforms,
) {
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
attribute float aTintMask;
attribute float aEmissiveScale;
varying float vTintMask;
varying vec3 vStatusColor;
varying float vEmissiveScale;`,
    )
    .replace(
      '#include <color_vertex>',
      `#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
  vColor = vec4( 1.0 );
#endif
#ifdef USE_COLOR
  vColor.rgb *= color;
#endif
vTintMask = aTintMask;
vEmissiveScale = aEmissiveScale;
#ifdef USE_INSTANCING_COLOR
  vStatusColor = instanceColor.rgb;
#else
  vStatusColor = vec3( 1.0 );
#endif`,
    );

  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
varying float vTintMask;
varying vec3 vStatusColor;
varying float vEmissiveScale;`,
    )
    .replace(
      '#include <color_fragment>',
      `#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
  diffuseColor.rgb *= mix( vColor.rgb, vStatusColor, clamp( vTintMask * 0.65, 0.0, 1.0 ) );
#endif`,
    )
    .replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
roughnessFactor = mix( 0.50, 0.68, step( 0.05, vTintMask ) );`,
    )
    .replace(
      '#include <metalnessmap_fragment>',
      `#include <metalnessmap_fragment>
metalnessFactor = mix( 0.20, 0.0, step( 0.05, vTintMask ) );`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
totalEmissiveRadiance += vStatusColor * vTintMask * vEmissiveScale;`,
    );
}

export function Seats() {
  const invalidate = useThree((s) => s.invalidate);

  const appState = useBookingStore((s) => s.appState);
  const viewMode = useBookingStore((s) => s.viewMode);
  const isTransitioning = useBookingStore((s) => s.isTransitioning);
  const checkoutOpen = useBookingStore((s) => s.checkoutOpen);
  const showtimeId = useBookingStore((s) => s.showtimeId);
  const takenIds = useBookingStore(
    (s) => s.takenByShowtime[s.showtimeId] ?? EMPTY_TAKEN,
  );
  const selectedSeatIds = useBookingStore((s) => s.selectedSeatIds);
  const hoveredSeatId = useBookingStore((s) => s.hoveredSeatId);
  const povSeatId = useBookingStore((s) => s.povSeatId);
  const seatAnimEvent = useBookingStore((s) => s.seatAnimEvent);
  const confirmRippleEvent = useBookingStore((s) => s.confirmRippleEvent);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const quality = useBookingStore((s) => s.quality);
  const surfaceDetail = QUALITY_CONFIG[quality].surfaceDetail;

  const toggleSeat = useBookingStore((s) => s.toggleSeat);
  const setHoveredSeat = useBookingStore((s) => s.setHoveredSeat);
  const enterSeatPov = useBookingStore((s) => s.enterSeatPov);
  const showToast = useBookingStore((s) => s.showToast);

  const seatsRef = useRef<THREE.InstancedMesh>(null);
  const shadowsRef = useRef<THREE.InstancedMesh>(null);
  const ringsRef = useRef<THREE.InstancedMesh>(null);
  const chairMatRef = useRef<THREE.MeshPhysicalMaterial>(null);

  const chairGeometry = useMemo(() => {
    const geo = createChairGeometry('standard');
    geo.setAttribute(
      'aEmissiveScale',
      new THREE.InstancedBufferAttribute(new Float32Array(ALL_SEATS.length), 1),
    );
    return geo;
  }, []);
  const shadowTexture = useMemo(() => createContactShadowTexture(), []);
  const ringTexture = useMemo(() => createSelectionRingTexture(), []);
  const fabricBumpTexture = useMemo(() => createFabricBumpTexture(), []);

  // Pre-allocated transform helpers (never allocate inside useFrame)
  const scratch = useMemo(
    () => ({
      dummy: new THREE.Object3D(),
      mat: new THREE.Matrix4(),
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      scale: new THREE.Vector3(),
      color: new THREE.Color(),
      baseColor: new THREE.Color(),
      rippleDistances: new Float32Array(ALL_SEATS.length),
      rippleBookedFlags: new Uint8Array(ALL_SEATS.length),
      rippleBaseColors: Array.from(
        { length: ALL_SEATS.length },
        () => new THREE.Color(),
      ),
    }),
    [],
  );

  const animTimelineRef = useRef<gsap.core.Timeline | null>(null);
  const rippleTweenRef = useRef<gsap.core.Tween | null>(null);

  useEffect(() => {
    return () => {
      animTimelineRef.current?.kill();
      rippleTweenRef.current?.kill();
      chairGeometry.dispose();
      shadowTexture.dispose();
      ringTexture.dispose();
      fabricBumpTexture.dispose();
      document.body.style.cursor = 'auto';
    };
  }, [chairGeometry, fabricBumpTexture, ringTexture, shadowTexture]);

  // Initialize static instance transforms from ALL_SEATS (single source of truth)
  useLayoutEffect(() => {
    const seatsMesh = seatsRef.current;
    const shadowsMesh = shadowsRef.current;
    if (!seatsMesh || !shadowsMesh) return;

    const { dummy } = scratch;

    ALL_SEATS.forEach((seat, idx) => {
      dummy.position.set(
        seat.position.x,
        seat.position.y + CHAIR_CUSHION_BOTTOM_Y,
        seat.position.z,
      );
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      seatsMesh.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(seat.position.x, seat.position.y + 0.006, seat.position.z + 0.04);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(1.1, 1.1, 1);
      dummy.updateMatrix();
      shadowsMesh.setMatrixAt(idx, dummy.matrix);
    });

    seatsMesh.instanceMatrix.needsUpdate = true;
    seatsMesh.computeBoundingBox();
    seatsMesh.computeBoundingSphere();
    shadowsMesh.instanceMatrix.needsUpdate = true;
    invalidate();
  }, [invalidate, scratch]);

  // Re-compile material & redraw immediately when bump detail toggles across quality tiers
  useLayoutEffect(() => {
    if (chairMatRef.current) {
      chairMatRef.current.needsUpdate = true;
    }
    invalidate();
  }, [invalidate, surfaceDetail]);

  // Sync instanceColor + aEmissiveScale whenever selection, taken seats, hover, or POV seat changes
  useLayoutEffect(() => {
    const seatsMesh = seatsRef.current;
    if (!seatsMesh) return;

    const emissiveAttr = seatsMesh.geometry.getAttribute(
      'aEmissiveScale',
    ) as THREE.InstancedBufferAttribute | undefined;

    const takenSet = new Set(takenIds);
    const selectedSet = new Set(selectedSeatIds);
    const applyRowFalloff = appState !== 'SEAT_POV';

    ALL_SEATS.forEach((seat, idx) => {
      let target = COLOR_AVAILABLE;
      let emissiveScale = 0.17;
      const baseFalloff = applyRowFalloff
        ? Math.max(0.58, 1 - seat.rowIndex * 0.048)
        : 1;
      let falloff = baseFalloff;

      if (takenSet.has(seat.id)) {
        target = COLOR_TAKEN;
        emissiveScale = 0;
        falloff = applyRowFalloff ? Math.max(0.72, 1 - seat.rowIndex * 0.03) : 1;
      } else if (seat.id === povSeatId) {
        target = COLOR_POV;
        emissiveScale = 0.26;
        falloff = 1;
      } else if (selectedSet.has(seat.id)) {
        target = COLOR_SELECTED;
        emissiveScale = 0.22;
        falloff = applyRowFalloff ? Math.max(0.86, baseFalloff) : 1;
      } else if (seat.id === hoveredSeatId) {
        target = COLOR_HOVER;
        emissiveScale = 0.24;
        falloff = applyRowFalloff ? Math.max(0.84, baseFalloff) : 1;
      }

      scratch.baseColor.copy(target).multiplyScalar(falloff);
      seatsMesh.setColorAt(idx, scratch.baseColor);
      if (emissiveAttr) {
        emissiveAttr.setX(idx, emissiveScale * falloff);
      }
    });

    if (seatsMesh.instanceColor) {
      seatsMesh.instanceColor.needsUpdate = true;
    }
    if (emissiveAttr) {
      emissiveAttr.needsUpdate = true;
    }
    invalidate();
  }, [
    appState,
    hoveredSeatId,
    invalidate,
    povSeatId,
    scratch,
    selectedSeatIds,
    showtimeId,
    takenIds,
  ]);

  // Sync glow ring slots for selected seats (max 8; use mesh.count to avoid scale-0 matrices)
  useLayoutEffect(() => {
    const ringsMesh = ringsRef.current;
    if (!ringsMesh) return;

    const { dummy } = scratch;
    let activeCount = 0;
    for (let i = 0; i < MAX_SEATS_PER_BOOKING && i < selectedSeatIds.length; i++) {
      const seatId = selectedSeatIds[i];
      const seat = seatId ? SEAT_BY_ID.get(seatId) : undefined;
      if (!seat) continue;
      dummy.position.set(
        seat.position.x,
        seat.position.y + 0.01,
        seat.position.z + 0.02,
      );
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(0.82, 0.82, 1);
      dummy.updateMatrix();
      ringsMesh.setMatrixAt(activeCount++, dummy.matrix);
    }

    ringsMesh.count = activeCount;
    ringsMesh.instanceMatrix.needsUpdate = true;
    invalidate();
  }, [invalidate, scratch, selectedSeatIds]);

  // Per-instance GSAP animation on select / deselect / taken-click
  useEffect(() => {
    if (!seatAnimEvent || reducedMotion) return;
    const seatsMesh = seatsRef.current;
    if (!seatsMesh) return;

    const idx = SEAT_INDEX_BY_ID.get(seatAnimEvent.seatId);
    const seat = SEAT_BY_ID.get(seatAnimEvent.seatId);
    if (idx === undefined || !seat) return;

    animTimelineRef.current?.kill();

    const baseX = seat.position.x;
    const baseY = seat.position.y + CHAIR_CUSHION_BOTTOM_Y;
    const baseZ = seat.position.z;
    const { mat, pos, quat, scale } = scratch;

    const applyTransform = (dx: number, s: number) => {
      pos.set(baseX + dx, baseY, baseZ);
      quat.identity();
      scale.set(s, s, s);
      mat.compose(pos, quat, scale);
      seatsMesh.setMatrixAt(idx, mat);
      seatsMesh.instanceMatrix.needsUpdate = true;
      invalidate();
    };

    const proxy = { dx: 0, s: 1 };
    const tl = gsap.timeline({
      onComplete: () => {
        applyTransform(0, 1);
      },
    });

    if (seatAnimEvent.type === 'select') {
      tl.to(proxy, {
        s: 1.08,
        duration: 0.11,
        ease: 'power2.out',
        onUpdate: () => applyTransform(0, proxy.s),
      }).to(proxy, {
        s: 1.0,
        duration: 0.14,
        ease: 'power2.inOut',
        onUpdate: () => applyTransform(0, proxy.s),
      });
    } else if (seatAnimEvent.type === 'deselect') {
      proxy.s = 1.04;
      tl.to(proxy, {
        s: 0.94,
        duration: 0.1,
        ease: 'power2.out',
        onUpdate: () => applyTransform(0, proxy.s),
      }).to(proxy, {
        s: 1.0,
        duration: 0.1,
        ease: 'power2.inOut',
        onUpdate: () => applyTransform(0, proxy.s),
      });
    } else {
      // Taken click: +-0.02 m horizontal shake over ~250 ms
      tl.to(proxy, {
        dx: -0.02,
        duration: 0.05,
        ease: 'sine.inOut',
        onUpdate: () => applyTransform(proxy.dx, 1),
      })
        .to(proxy, {
          dx: 0.02,
          duration: 0.07,
          ease: 'sine.inOut',
          onUpdate: () => applyTransform(proxy.dx, 1),
        })
        .to(proxy, {
          dx: -0.014,
          duration: 0.06,
          ease: 'sine.inOut',
          onUpdate: () => applyTransform(proxy.dx, 1),
        })
        .to(proxy, {
          dx: 0,
          duration: 0.06,
          ease: 'sine.out',
          onUpdate: () => applyTransform(proxy.dx, 1),
        });
    }

    animTimelineRef.current = tl;
    return () => {
      tl.kill();
      applyTransform(0, 1);
    };
  }, [invalidate, reducedMotion, scratch, seatAnimEvent]);

  // Confirm-booking ripple wave across all 150 seats (§11.3)
  useEffect(() => {
    if (!confirmRippleEvent || reducedMotion || viewMode !== '3d') return;
    const seatsMesh = seatsRef.current;
    if (!seatsMesh || confirmRippleEvent.seatIds.length === 0) return;

    rippleTweenRef.current?.kill();

    const bookedSet = new Set(confirmRippleEvent.seatIds);
    const origins = confirmRippleEvent.seatIds
      .map((id) => SEAT_BY_ID.get(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));
    if (origins.length === 0) return;

    const {
      mat,
      pos,
      quat,
      scale,
      color,
      rippleDistances,
      rippleBookedFlags,
      rippleBaseColors,
    } = scratch;

    const currentTaken = new Set(
      useBookingStore.getState().takenByShowtime[
        useBookingStore.getState().showtimeId
      ] ?? [],
    );

    ALL_SEATS.forEach((seat, idx) => {
      const isBooked = bookedSet.has(seat.id);
      rippleBookedFlags[idx] = isBooked ? 1 : 0;

      if (isBooked) {
        rippleBaseColors[idx].copy(COLOR_SELECTED);
      } else if (currentTaken.has(seat.id)) {
        rippleBaseColors[idx].copy(COLOR_TAKEN);
      } else {
        rippleBaseColors[idx].copy(COLOR_AVAILABLE);
      }

      let minDist = Infinity;
      for (const origin of origins) {
        const dx = seat.position.x - origin.position.x;
        const dy = seat.position.y - origin.position.y;
        const dz = seat.position.z - origin.position.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < minDist) minDist = d;
      }
      rippleDistances[idx] = minDist;
    });

    const proxy = { t: 0 };
    const bandWidth = 2.4;

    rippleTweenRef.current = gsap.to(proxy, {
      t: 1,
      duration: 1.15,
      ease: 'power2.out',
      onUpdate: () => {
        const t = proxy.t;
        const radius = t * 15.0;
        const fadeOut = 1 - t;

        for (let idx = 0; idx < ALL_SEATS.length; idx++) {
          const seat = ALL_SEATS[idx];
          let s = 1;

          if (rippleBookedFlags[idx] === 1) {
            if (t < 0.25) {
              color
                .copy(COLOR_SELECTED)
                .lerp(COLOR_RIPPLE_FLASH, t / 0.25);
            } else {
              color
                .copy(COLOR_RIPPLE_FLASH)
                .lerp(COLOR_TAKEN, (t - 0.25) / 0.75);
            }
            s = 1 + 0.1 * Math.sin(Math.min(t / 0.45, 1) * Math.PI);
          } else {
            const diff = Math.abs(rippleDistances[idx] - radius);
            if (diff < bandWidth) {
              const band = 0.5 + 0.5 * Math.cos((diff / bandWidth) * Math.PI);
              color
                .copy(rippleBaseColors[idx])
                .lerp(COLOR_RIPPLE_WAVE, band * fadeOut * 0.85);
              s = 1 + 0.06 * band * fadeOut;
            } else {
              color.copy(rippleBaseColors[idx]);
            }
          }

          seatsMesh.setColorAt(idx, color);
          pos.set(
            seat.position.x,
            seat.position.y + CHAIR_CUSHION_BOTTOM_Y,
            seat.position.z,
          );
          quat.identity();
          scale.set(s, s, s);
          mat.compose(pos, quat, scale);
          seatsMesh.setMatrixAt(idx, mat);
        }

        if (seatsMesh.instanceColor) {
          seatsMesh.instanceColor.needsUpdate = true;
        }
        seatsMesh.instanceMatrix.needsUpdate = true;
        invalidate();
      },
      onComplete: () => {
        for (let idx = 0; idx < ALL_SEATS.length; idx++) {
          const seat = ALL_SEATS[idx];
          if (rippleBookedFlags[idx] === 1) {
            seatsMesh.setColorAt(idx, COLOR_TAKEN);
            const emissiveAttr = seatsMesh.geometry.getAttribute(
              'aEmissiveScale',
            ) as THREE.InstancedBufferAttribute | undefined;
            if (emissiveAttr) {
              emissiveAttr.setX(idx, 0);
              emissiveAttr.needsUpdate = true;
            }
          } else {
            seatsMesh.setColorAt(idx, rippleBaseColors[idx]);
          }
          pos.set(
            seat.position.x,
            seat.position.y + CHAIR_CUSHION_BOTTOM_Y,
            seat.position.z,
          );
          quat.identity();
          scale.set(1, 1, 1);
          mat.compose(pos, quat, scale);
          seatsMesh.setMatrixAt(idx, mat);
        }
        if (seatsMesh.instanceColor) {
          seatsMesh.instanceColor.needsUpdate = true;
        }
        seatsMesh.instanceMatrix.needsUpdate = true;
        invalidate();
      },
    });

    return () => {
      rippleTweenRef.current?.kill();
    };
  }, [confirmRippleEvent, invalidate, reducedMotion, scratch, viewMode]);

  // Subtle glow-ring & POV cyan pulse synced to rendered frames
  useFrame(({ clock }) => {
    const ringsMesh = ringsRef.current;
    if (ringsMesh && selectedSeatIds.length > 0 && !reducedMotion) {
      const pulse = 0.8 + 0.08 * Math.sin(clock.elapsedTime * 3.0);
      const { dummy } = scratch;

      for (
        let i = 0;
        i < selectedSeatIds.length && i < MAX_SEATS_PER_BOOKING;
        i++
      ) {
        const seat = SEAT_BY_ID.get(selectedSeatIds[i]);
        if (!seat) continue;
        dummy.position.set(
          seat.position.x,
          seat.position.y + 0.01,
          seat.position.z + 0.02,
        );
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.set(pulse, pulse, 1);
        dummy.updateMatrix();
        ringsMesh.setMatrixAt(i, dummy.matrix);
      }
      ringsMesh.instanceMatrix.needsUpdate = true;
    }

    const seatsMesh = seatsRef.current;
    if (seatsMesh && povSeatId && !reducedMotion) {
      const idx = SEAT_INDEX_BY_ID.get(povSeatId);
      if (idx !== undefined) {
        const wave =
          0.5 + 0.5 * Math.sin((clock.elapsedTime * Math.PI * 2) / 1.5);
        scratch.color.copy(COLOR_POV).lerp(COLOR_POV_BRIGHT, wave * 0.55);
        seatsMesh.setColorAt(idx, scratch.color);
        if (seatsMesh.instanceColor) {
          seatsMesh.instanceColor.needsUpdate = true;
        }
      }
    }
  });

  // Reset hover/cursor when leaving 3D MAP or opening checkout modal
  useEffect(() => {
    if (viewMode !== '3d' || appState !== 'MAP' || checkoutOpen) {
      document.body.style.cursor = 'auto';
    }
  }, [appState, checkoutOpen, viewMode]);

  const takenSet = useMemo(() => new Set(takenIds), [takenIds]);
  const pickingActive =
    viewMode === '3d' &&
    appState === 'MAP' &&
    !isTransitioning &&
    !checkoutOpen;

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (!pickingActive || e.instanceId === undefined) return;
    if (e.delta > DRAG_THRESHOLD_PX) return;
    e.stopPropagation();

    const seat = ALL_SEATS[e.instanceId];
    if (!seat) return;

    const result = toggleSeat(seat.id);
    if (result === 'selected') {
      enterSeatPov(seat.id);
    } else if (result === 'taken') {
      showToast('That seat is already taken');
    } else if (result === 'limit') {
      showToast(`You can select up to ${MAX_SEATS_PER_BOOKING} seats`);
    }
  };

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (!pickingActive) return;
    e.stopPropagation();
    if (e.instanceId === undefined) return;
    const seat = ALL_SEATS[e.instanceId];
    if (!seat) return;

    if (hoveredSeatId !== seat.id) {
      setHoveredSeat(seat.id);
    }
    document.body.style.cursor = takenSet.has(seat.id)
      ? 'not-allowed'
      : 'pointer';
  };

  const handlePointerOut = () => {
    if (viewMode !== '3d') return;
    setHoveredSeat(null);
    document.body.style.cursor = 'auto';
  };

  const hoveredSeat = hoveredSeatId ? SEAT_BY_ID.get(hoveredSeatId) : undefined;
  const hoveredIsTaken = hoveredSeat ? takenSet.has(hoveredSeat.id) : false;
  const hoveredTier = hoveredSeat ? tierForRow(hoveredSeat.row) : undefined;

  return (
    <group name="auditorium-seats">
      {/* All 150 seats in ONE InstancedMesh */}
      <instancedMesh
        ref={seatsRef}
        args={[chairGeometry, undefined, ALL_SEATS.length]}
        frustumCulled={false}
        onClick={handleClick}
        onPointerOver={handlePointerMove}
        onPointerMove={handlePointerMove}
        onPointerOut={handlePointerOut}
      >
        <meshPhysicalMaterial
          ref={chairMatRef}
          color="#ffffff"
          vertexColors
          bumpMap={surfaceDetail ? fabricBumpTexture : null}
          bumpScale={surfaceDetail ? 0.6 : 0}
          roughness={0.65}
          metalness={0.04}
          sheen={0.4}
          sheenRoughness={0.75}
          sheenColor={SHEEN_COLOR}
          onBeforeCompile={configureChairMaterialShader}
          customProgramCacheKey={getChairShaderCacheKey}
        />
      </instancedMesh>

      {/* Under-seat baked radial contact shadows (1 draw call) */}
      <instancedMesh
        ref={shadowsRef}
        args={[undefined, undefined, ALL_SEATS.length]}
        frustumCulled={false}
        renderOrder={1}
      >
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          map={shadowTexture}
          transparent
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
          opacity={0.9}
        />
      </instancedMesh>

      {/* Soft pulsing glow rings under selected seats (1 draw call, max 8) */}
      <instancedMesh
        ref={ringsRef}
        args={[undefined, undefined, MAX_SEATS_PER_BOOKING]}
        frustumCulled={false}
        renderOrder={3}
      >
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          map={ringTexture}
          transparent
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </instancedMesh>

      {/* Single distance-independent hover label */}
      {pickingActive && hoveredSeat && hoveredTier && (
        <Html
          position={[
            hoveredSeat.position.x,
            hoveredSeat.position.y + 1.32,
            hoveredSeat.position.z,
          ]}
          center
          style={{ pointerEvents: 'none' }}
        >
          <div className="glass glass-compact pointer-events-none whitespace-nowrap px-2.5 py-1 text-[11px] font-medium text-[var(--text)] [--r:10px]">
            {hoveredIsTaken
              ? `${hoveredSeat.id} · Taken`
              : `${hoveredSeat.id} · ${hoveredTier.label} · ${CURRENCY} ${hoveredTier.price}`}
          </div>
        </Html>
      )}
    </group>
  );
}

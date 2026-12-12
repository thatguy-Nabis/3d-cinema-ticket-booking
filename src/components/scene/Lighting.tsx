'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import gsap from 'gsap';
import * as THREE from 'three';
import { HALL_DERIVED } from '@/config/hall.config';
import {
  getIntroProgress,
  subscribeIntroProgress,
} from '@/lib/introProgress';
import { introTimeline } from '@/lib/introTimeline';
import {
  useBookingStore,
  type HouseLightsMode,
} from '@/store/useBookingStore';

const HOUSE_DOORS_INTENSITY = 0.25;
const HOUSE_MAP_INTENSITY = 0.42;
const HOUSE_PASS_INTENSITY = 0.1;
const HOUSE_POV_INTENSITY = 0.035;

const BOUNCE_MAP_INTENSITY = 14 * HALL_DERIVED.screenBounceScale;
const BOUNCE_PASS_INTENSITY = 8 * HALL_DERIVED.screenBounceScale;
const BOUNCE_POV_INTENSITY = 44 * HALL_DERIVED.screenBounceScale;

const KEY_DOORS_INTENSITY = 1.25;
const KEY_MAP_INTENSITY = 0.45;
const KEY_PASS_INTENSITY = 0.08;
const KEY_POV_INTENSITY = 0.02;

const DOORS_KEY_POS = new THREE.Vector3(
  HALL_DERIVED.hallDoorCenterX + 1.85,
  3.45,
  HALL_DERIVED.outerDoorZ - 4.7,
);
const DOORS_KEY_TARGET = new THREE.Vector3(
  HALL_DERIVED.hallDoorCenterX,
  1.15,
  HALL_DERIVED.outerDoorZ,
);
const HALL_KEY_POS = new THREE.Vector3(3.4, 8.2, 2.2);
const HALL_KEY_TARGET = new THREE.Vector3(0, 0, 0);

/**
 * Steady 3-light auditorium rig (zero time-based flicker):
 * - Light 1: HemisphereLight (neutral house fill)
 * - Light 2: PointLight (steady neutral-white screen bounce, state-driven only)
 * - Light 3: DirectionalLight (neutral sculpting key light in MAP / DOORS, dimmed in POV)
 */
export function Lighting() {
  const invalidate = useThree((s) => s.invalidate);

  const appState = useBookingStore((s) => s.appState);
  const houseLightsMode = useBookingStore((s) => s.houseLightsMode);
  const setHouseLightsMode = useBookingStore((s) => s.setHouseLightsMode);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const showToast = useBookingStore((s) => s.showToast);

  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const bounceRef = useRef<THREE.PointLight>(null);
  const keyLightRef = useRef<THREE.DirectionalLight>(null);
  const keyTarget = useMemo(() => new THREE.Object3D(), []);
  const houseTweenRef = useRef<gsap.core.Tween | null>(null);
  const bounceTweenRef = useRef<gsap.core.Tween | null>(null);
  const keyTweenRef = useRef<gsap.core.Tween | null>(null);

  // Attach DirectionalLight target once
  useLayoutEffect(() => {
    if (keyLightRef.current) {
      keyLightRef.current.target = keyTarget;
      keyTarget.updateMatrixWorld();
    }
  }, [keyTarget]);

  // Steady progress-driven lighting during DOORS (fades smoothly to LOBBY between 0.7 and 1.0)
  useLayoutEffect(() => {
    const hemi = hemiRef.current;
    const bounce = bounceRef.current;
    const keyLight = keyLightRef.current;
    if (appState !== 'DOORS') {
      if (keyLight) {
        keyLight.position.copy(HALL_KEY_POS);
      }
      keyTarget.position.copy(HALL_KEY_TARGET);
      keyTarget.updateMatrixWorld();
      return;
    }

    houseTweenRef.current?.kill();
    bounceTweenRef.current?.kill();
    keyTweenRef.current?.kill();

    const applyDoorsLighting = (p: number) => {
      const { lightingMix } = introTimeline(p);
      if (hemi) {
        hemi.intensity = THREE.MathUtils.lerp(
          HOUSE_DOORS_INTENSITY,
          HOUSE_MAP_INTENSITY,
          lightingMix,
        );
      }
      if (bounce) {
        bounce.intensity = BOUNCE_MAP_INTENSITY;
      }
      if (keyLight) {
        keyLight.intensity = THREE.MathUtils.lerp(
          KEY_DOORS_INTENSITY,
          KEY_MAP_INTENSITY,
          lightingMix,
        );
        keyLight.position.lerpVectors(DOORS_KEY_POS, HALL_KEY_POS, lightingMix);
      }
      keyTarget.position.lerpVectors(
        DOORS_KEY_TARGET,
        HALL_KEY_TARGET,
        lightingMix,
      );
      keyTarget.updateMatrixWorld();
    };

    applyDoorsLighting(getIntroProgress());
    invalidate();
    return subscribeIntroProgress(applyDoorsLighting);
  }, [appState, invalidate, keyTarget]);

  // State-driven GSAP transitions only (no per-frame sampling or jitter)
  useEffect(() => {
    if (appState === 'DOORS') return;
    const hemi = hemiRef.current;
    const bounce = bounceRef.current;
    const keyLight = keyLightRef.current;
    if (!hemi) return;

    houseTweenRef.current?.kill();
    bounceTweenRef.current?.kill();
    keyTweenRef.current?.kill();

    const targetHemi =
      houseLightsMode === 'pov'
        ? HOUSE_POV_INTENSITY
        : houseLightsMode === 'pass'
          ? HOUSE_PASS_INTENSITY
          : HOUSE_MAP_INTENSITY;

    const targetBounce =
      houseLightsMode === 'pov'
        ? BOUNCE_POV_INTENSITY
        : houseLightsMode === 'pass'
          ? BOUNCE_PASS_INTENSITY
          : BOUNCE_MAP_INTENSITY;

    const targetKey =
      houseLightsMode === 'pov'
        ? KEY_POV_INTENSITY
        : houseLightsMode === 'pass'
          ? KEY_PASS_INTENSITY
          : KEY_MAP_INTENSITY;

    const duration = reducedMotion
      ? 0
      : houseLightsMode === 'pov'
        ? 2.2
        : houseLightsMode === 'pass'
          ? 1.4
          : 1.5;

    if (duration === 0) {
      hemi.intensity = targetHemi;
      if (bounce) bounce.intensity = targetBounce;
      if (keyLight) keyLight.intensity = targetKey;
      invalidate();
      return;
    }

    houseTweenRef.current = gsap.to(hemi, {
      intensity: targetHemi,
      duration,
      ease: 'power2.inOut',
      onUpdate: () => invalidate(),
    });

    if (bounce) {
      bounceTweenRef.current = gsap.to(bounce, {
        intensity: targetBounce,
        duration,
        ease: 'power2.inOut',
        onUpdate: () => invalidate(),
      });
    }

    if (keyLight) {
      keyTweenRef.current = gsap.to(keyLight, {
        intensity: targetKey,
        duration,
        ease: 'power2.inOut',
        onUpdate: () => invalidate(),
      });
    }

    return () => {
      houseTweenRef.current?.kill();
      bounceTweenRef.current?.kill();
      keyTweenRef.current?.kill();
    };
  }, [appState, houseLightsMode, invalidate, reducedMotion]);

  // Debug hotkey 'L' to test house-light dimming
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const curState = useBookingStore.getState().appState;
      if (
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        curState === 'LEADER' ||
        curState === 'DOORS'
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key.toLowerCase() === 'l') {
        const next: HouseLightsMode =
          useBookingStore.getState().houseLightsMode === 'map' ? 'pov' : 'map';
        setHouseLightsMode(next);
        showToast(
          next === 'pov'
            ? 'House lights dimmed (5%)'
            : 'House lights restored (40%)',
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setHouseLightsMode, showToast]);

  return (
    <group name="auditorium-lighting">
      <primitive object={keyTarget} />

      {/* Light 1 of 3 max: Dim neutral house HemisphereLight */}
      <hemisphereLight
        ref={hemiRef}
        name="house-hemisphere"
        args={['#d8d6d2', '#0b0b0c', HOUSE_MAP_INTENSITY]}
      />

      {/* Light 2 of 3 max: Steady neutral-white screen-bounce PointLight */}
      <pointLight
        ref={bounceRef}
        name="screen-bounce-point"
        position={[
          0,
          HALL_DERIVED.screenCenterY + 0.15,
          2.3 + (HALL_DERIVED.screenCurveDepth - 0.6) * 0.5,
        ]}
        color="#e8e8ee"
        intensity={BOUNCE_MAP_INTENSITY}
        distance={27}
        decay={1.45}
      />

      {/* Light 3 of 3 max: Neutral sculpting key light in MAP/DOORS (almost off in POV) */}
      <directionalLight
        ref={keyLightRef}
        name="key-directional"
        position={[3.4, 8.2, 2.2]}
        color="#f2f0ec"
        intensity={KEY_MAP_INTENSITY}
      />
    </group>
  );
}

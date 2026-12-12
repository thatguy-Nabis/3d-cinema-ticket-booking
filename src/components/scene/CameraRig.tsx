'use client';

import { useEffect, useRef, type ComponentRef } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import gsap from 'gsap';
import * as THREE from 'three';
import { CAMERA_POSES, HALL_INTERIOR_BOUNDS } from '@/config/hall.config';
import { triggerDarkFailsafe } from '@/lib/curtainController';
import { useDebugFlags } from '@/lib/debugFlags';
import { logDebugEvent } from '@/lib/debugInstrumentation';
import { CAMERA_TIMINGS } from '@/lib/easing';
import { SEAT_BY_ID } from '@/lib/seatLayout';
import {
  clampPositionToHall,
  directionToYawPitch,
  shortestAngleDelta,
  yawPitchToDirection,
} from '@/lib/seatNavigation';
import { useBookingStore, type AppState } from '@/store/useBookingStore';

const MAX_YAW_RAD = THREE.MathUtils.degToRad(55);
const MAX_PITCH_RAD = THREE.MathUtils.degToRad(25);
const KEY_LOOK_STEP_RAD = THREE.MathUtils.degToRad(4.5);

const MAP_MIN_DIST = 4.8;
const MAP_MAX_DIST = 10.2;

type OrbitControlsInstance = ComponentRef<typeof OrbitControls>;

type RigState = {
  initialized: boolean;
  prevAppState: AppState;
  prevPovSeatId: string | null;
  isAnimating: boolean;
  lobbyTime: number;
  lookTarget: THREE.Vector3;
  timeline: gsap.core.Timeline | null;
  bumpTween: gsap.core.Tween | null;
  zoom: {
    targetDistance: number;
    currentDistance: number;
    active: boolean;
  };
  head: {
    targetYaw: number;
    targetPitch: number;
    currentYaw: number;
    currentPitch: number;
    dragging: boolean;
    lastX: number;
    lastY: number;
  };
  scratch: {
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    midPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endTarget: THREE.Vector3;
    baseForward: THREE.Vector3;
    rightVec: THREE.Vector3;
    upVec: THREE.Vector3;
    dirVec: THREE.Vector3;
    curveSample: THREE.Vector3;
    lastValidPos: THREE.Vector3;
    lastValidTarget: THREE.Vector3;
    lastValidFov: number;
  };
};

function isVecFinite(v: THREE.Vector3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

function isCameraPoseFinite(cam: THREE.PerspectiveCamera): boolean {
  return (
    isVecFinite(cam.position) &&
    Number.isFinite(cam.fov) &&
    cam.fov > 5 &&
    cam.fov < 160 &&
    Number.isFinite(cam.quaternion.x) &&
    Number.isFinite(cam.quaternion.y) &&
    Number.isFinite(cam.quaternion.z) &&
    Number.isFinite(cam.quaternion.w) &&
    cam.projectionMatrix.elements.every(Number.isFinite)
  );
}

function safeNormalize(vec: THREE.Vector3, fallbackX = 0, fallbackY = 0, fallbackZ = -1): boolean {
  const lenSq = vec.lengthSq();
  if (!Number.isFinite(lenSq) || lenSq < 1e-10) {
    vec.set(fallbackX, fallbackY, fallbackZ);
    return false;
  }
  vec.divideScalar(Math.sqrt(lenSq));
  return true;
}

function createInitialRigState(): RigState {
  return {
    initialized: false,
    prevAppState: 'LOBBY',
    prevPovSeatId: null,
    isAnimating: false,
    lobbyTime: 0,
    lookTarget: new THREE.Vector3(...CAMERA_POSES.lobby.target),
    timeline: null,
    bumpTween: null,
    zoom: {
      targetDistance: 8.8,
      currentDistance: 8.8,
      active: false,
    },
    head: {
      targetYaw: 0,
      targetPitch: 0,
      currentYaw: 0,
      currentPitch: 0,
      dragging: false,
      lastX: 0,
      lastY: 0,
    },
    scratch: {
      startPos: new THREE.Vector3(),
      endPos: new THREE.Vector3(),
      midPos: new THREE.Vector3(),
      startTarget: new THREE.Vector3(),
      endTarget: new THREE.Vector3(),
      baseForward: new THREE.Vector3(),
      rightVec: new THREE.Vector3(),
      upVec: new THREE.Vector3(0, 1, 0),
      dirVec: new THREE.Vector3(),
      curveSample: new THREE.Vector3(),
      lastValidPos: new THREE.Vector3(...CAMERA_POSES.lobby.position),
      lastValidTarget: new THREE.Vector3(...CAMERA_POSES.lobby.target),
      lastValidFov: CAMERA_POSES.lobby.fov,
    },
  };
}

export function CameraRig() {
  const getThree = useThree((s) => s.get);
  const { driftDisabled } = useDebugFlags();

  const appState = useBookingStore((s) => s.appState);
  const viewMode = useBookingStore((s) => s.viewMode);
  const povSeatId = useBookingStore((s) => s.povSeatId);
  const checkoutOpen = useBookingStore((s) => s.checkoutOpen);
  const isTransitioning = useBookingStore((s) => s.isTransitioning);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const povBumpEvent = useBookingStore((s) => s.povBumpEvent);
  const setIsTransitioning = useBookingStore((s) => s.setIsTransitioning);

  const controlsRef = useRef<OrbitControlsInstance | null>(null);
  const rigRef = useRef<RigState | null>(null);

  const getRig = (): RigState => {
    if (!rigRef.current) {
      rigRef.current = createInitialRigState();
    }
    return rigRef.current;
  };

  // Initial pose setup on mount
  useEffect(() => {
    const rig = getRig();
    if (rig.initialized) return;
    rig.initialized = true;

    const { camera, invalidate } = getThree();
    const persp = camera as THREE.PerspectiveCamera;
    if (appState === 'LEADER' || appState === 'DOORS') {
      return;
    }
    if (appState === 'LOBBY') {
      camera.position.set(...CAMERA_POSES.lobby.position);
      rig.lookTarget.set(...CAMERA_POSES.lobby.target);
      persp.fov = CAMERA_POSES.lobby.fov;
    } else {
      camera.position.set(...CAMERA_POSES.map.position);
      rig.lookTarget.set(...CAMERA_POSES.map.target);
      persp.fov = CAMERA_POSES.map.fov;
      if (controlsRef.current) {
        controlsRef.current.target.copy(rig.lookTarget);
        controlsRef.current.update();
        const d = camera.position.distanceTo(controlsRef.current.target);
        rig.zoom.currentDistance = d;
        rig.zoom.targetDistance = d;
      }
    }
    clampPositionToHall(camera.position);
    camera.lookAt(rig.lookTarget);
    persp.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    invalidate();
  }, [appState, getThree]);

  // Cleanup tweens on unmount
  useEffect(() => {
    return () => {
      rigRef.current?.timeline?.kill();
      rigRef.current?.bumpTween?.kill();
    };
  }, []);

  // State-driven Steadicam GSAP flights across all views
  useEffect(() => {
    const rig = getRig();
    const prevState = rig.prevAppState;
    const prevSeatId = rig.prevPovSeatId;
    rig.prevAppState = appState;
    rig.prevPovSeatId = povSeatId;

    if (prevState === appState && prevSeatId === povSeatId) {
      return;
    }

    rig.timeline?.kill();
    rig.bumpTween?.kill();
    rig.zoom.active = false;

    const { camera, invalidate } = getThree();
    const persp = camera as THREE.PerspectiveCamera;

    if (appState === 'LEADER' || appState === 'DOORS') {
      rig.isAnimating = false;
      setIsTransitioning(false);
      return;
    }

    if (prevState === 'DOORS' && appState === 'LOBBY') {
      camera.position.set(...CAMERA_POSES.lobby.position);
      rig.lookTarget.set(...CAMERA_POSES.lobby.target);
      persp.fov = CAMERA_POSES.lobby.fov;
      persp.updateProjectionMatrix();
      camera.lookAt(rig.lookTarget);
      camera.updateMatrixWorld(true);
      rig.lobbyTime = 0;
      rig.isAnimating = false;
      setIsTransitioning(false);
      invalidate();
      return;
    }

    const { startPos, endPos, midPos, startTarget, endTarget, curveSample } =
      rig.scratch;

    startPos.copy(camera.position);
    startTarget.copy(rig.lookTarget);
    const startFov = persp.fov;

    let endFov: number = CAMERA_POSES.map.fov;
    let duration: number = CAMERA_TIMINGS.LOBBY_TO_MAP;
    let ease: string = CAMERA_TIMINGS.EASE_FLIGHT;
    let arcPeakY: number | null = null;
    let curve: THREE.CatmullRomCurve3 | null = null;
    let tieBreakSign: 1 | -1 = 1;

    if (appState === 'LOBBY') {
      endPos.set(...CAMERA_POSES.lobby.position);
      endTarget.set(...CAMERA_POSES.lobby.target);
      endFov = CAMERA_POSES.lobby.fov;
      duration = CAMERA_TIMINGS.LOBBY_TO_MAP;
      rig.lobbyTime = 0;
    } else if (appState === 'MAP') {
      endPos.set(...CAMERA_POSES.map.position);
      endTarget.set(...CAMERA_POSES.map.target);
      endFov = CAMERA_POSES.map.fov;

      if (prevState === 'SEAT_POV') {
        duration = CAMERA_TIMINGS.POV_TO_MAP;
        const arcSide: 1 | -1 = startPos.x >= 0 ? 1 : -1;
        tieBreakSign = arcSide;
        midPos.set(
          THREE.MathUtils.lerp(startPos.x, endPos.x, 0.5) + arcSide * 1.15,
          Math.min(
            Math.max(startPos.y, endPos.y) + 1.15,
            HALL_INTERIOR_BOUNDS.maxY,
          ),
          THREE.MathUtils.lerp(startPos.z, endPos.z, 0.5),
        );
        clampPositionToHall(midPos);
        curve = new THREE.CatmullRomCurve3([
          startPos.clone(),
          midPos.clone(),
          endPos.clone(),
        ]);
      } else {
        duration = CAMERA_TIMINGS.LOBBY_TO_MAP;
      }
    } else if (appState === 'SEAT_POV' && povSeatId) {
      const nextSeat = SEAT_BY_ID.get(povSeatId);
      if (!nextSeat) return;

      endPos.set(nextSeat.eye.x, nextSeat.eye.y, nextSeat.eye.z);
      endTarget.set(
        nextSeat.povTarget.x,
        nextSeat.povTarget.y,
        nextSeat.povTarget.z,
      );
      endFov = CAMERA_POSES.povFov;

      rig.head.targetYaw = 0;
      rig.head.targetPitch = 0;
      rig.head.currentYaw = 0;
      rig.head.currentPitch = 0;
      rig.head.dragging = false;

      if (prevState === 'SEAT_POV' && prevSeatId) {
        const prevSeat = SEAT_BY_ID.get(prevSeatId);
        if (prevSeat && prevSeat.row === nextSeat.row) {
          duration = CAMERA_TIMINGS.LATERAL_GLIDE;
          ease = CAMERA_TIMINGS.EASE_GLIDE;
        } else {
          duration = CAMERA_TIMINGS.CROSS_ROW_ARC;
          ease = CAMERA_TIMINGS.EASE_GLIDE;
          arcPeakY = Math.min(
            Math.max(startPos.y, endPos.y) + 1.4,
            HALL_INTERIOR_BOUNDS.maxY,
          );
        }
      } else {
        // Swoop from front seat-facing MAP view via crane arc into selected seat POV
        duration = CAMERA_TIMINGS.TO_POV;
        ease = CAMERA_TIMINGS.EASE_FLIGHT;
        const arcSide: 1 | -1 = endPos.x >= 0 ? 1 : -1;
        tieBreakSign = (-arcSide) as 1 | -1;
        midPos.set(
          THREE.MathUtils.lerp(startPos.x, endPos.x, 0.48) + arcSide * 1.15,
          Math.min(
            Math.max(startPos.y, endPos.y) + 1.15,
            HALL_INTERIOR_BOUNDS.maxY,
          ),
          THREE.MathUtils.lerp(startPos.z, endPos.z, 0.48),
        );
        clampPositionToHall(midPos);
        curve = new THREE.CatmullRomCurve3([
          startPos.clone(),
          midPos.clone(),
          endPos.clone(),
        ]);
      }
    } else if (appState === 'PASS') {
      rig.scratch.dirVec.subVectors(startPos, startTarget);
      safeNormalize(rig.scratch.dirVec, 0, 0.2, 1);
      endPos.copy(startPos).addScaledVector(rig.scratch.dirVec, 1.4);
      endPos.y += 0.45;
      clampPositionToHall(endPos);
      endTarget.copy(startTarget);
      endFov = 54;
      duration = CAMERA_TIMINGS.TO_PASS;
      ease = CAMERA_TIMINGS.EASE_GLIDE;
    } else {
      return;
    }

    if (reducedMotion || viewMode !== '3d') {
      duration = reducedMotion ? CAMERA_TIMINGS.REDUCED_DURATION : 0;
    }

    if (duration === 0) {
      camera.position.copy(endPos);
      clampPositionToHall(camera.position);
      rig.lookTarget.copy(endTarget);
      persp.fov = endFov;
      persp.updateProjectionMatrix();
      camera.lookAt(rig.lookTarget);
      camera.updateMatrixWorld(true);
      if (appState === 'MAP' && controlsRef.current) {
        controlsRef.current.target.copy(rig.lookTarget);
        controlsRef.current.update();
        const d = camera.position.distanceTo(controlsRef.current.target);
        rig.zoom.currentDistance = d;
        rig.zoom.targetDistance = d;
      }
      rig.isAnimating = false;
      setIsTransitioning(false);
      invalidate();
      return;
    }

    const startAngles = directionToYawPitch(startPos, startTarget);
    const endAngles = directionToYawPitch(endPos, endTarget);
    const deltaYaw = shortestAngleDelta(
      startAngles.yaw,
      endAngles.yaw,
      tieBreakSign,
    );

    rig.isAnimating = true;
    setIsTransitioning(true);
    gsap.ticker.tick();

    const progress = { t: 0 };
    const tl = gsap.timeline({
      onUpdate: () => {
        const p = progress.t;
        if (curve) {
          curve.getPoint(p, curveSample);
          camera.position.copy(curveSample);
        } else if (arcPeakY !== null) {
          const inv = 1 - p;
          camera.position.x = THREE.MathUtils.lerp(startPos.x, endPos.x, p);
          camera.position.z = THREE.MathUtils.lerp(startPos.z, endPos.z, p);
          camera.position.y =
            inv * inv * startPos.y +
            2 * inv * p * arcPeakY +
            p * p * endPos.y;
        } else {
          camera.position.lerpVectors(startPos, endPos, p);
        }
        clampPositionToHall(camera.position);

        // Spherical yaw/pitch interpolation keeps horizon level during 180-deg turns
        const yaw = startAngles.yaw + deltaYaw * p;
        const pitch = THREE.MathUtils.lerp(
          startAngles.pitch,
          endAngles.pitch,
          p,
        );
        yawPitchToDirection(yaw, pitch, rig.scratch.dirVec);
        rig.lookTarget
          .copy(camera.position)
          .addScaledVector(rig.scratch.dirVec, 8);

        persp.fov = THREE.MathUtils.lerp(startFov, endFov, p);
        persp.updateProjectionMatrix();
        camera.lookAt(rig.lookTarget);
        camera.updateMatrixWorld(true);
        invalidate();
      },
      onComplete: () => {
        camera.position.copy(endPos);
        clampPositionToHall(camera.position);
        rig.lookTarget.copy(endTarget);
        persp.fov = endFov;
        persp.updateProjectionMatrix();
        camera.lookAt(rig.lookTarget);
        camera.updateMatrixWorld(true);

        if (appState === 'MAP' && controlsRef.current) {
          controlsRef.current.target.copy(rig.lookTarget);
          controlsRef.current.update();
          const d = camera.position.distanceTo(controlsRef.current.target);
          rig.zoom.currentDistance = d;
          rig.zoom.targetDistance = d;
        }
        rig.isAnimating = false;
        setIsTransitioning(false);
        invalidate();
      },
    });

    tl.to(progress, {
      t: 1,
      duration,
      ease,
    });

    rig.timeline = tl;
  }, [
    appState,
    getThree,
    povSeatId,
    reducedMotion,
    setIsTransitioning,
    viewMode,
  ]);

  // Smooth damped wheel zoom in MAP (replaces stepped OrbitControls wheel ticks)
  const orbitEnabled =
    appState === 'MAP' &&
    viewMode === '3d' &&
    !isTransitioning &&
    !checkoutOpen;

  // Re-sync OrbitControls target, camera world matrix, and one demand frame when MAP interaction enables
  useEffect(() => {
    if (!orbitEnabled) return;
    const rig = getRig();
    const { camera, invalidate } = getThree();
    const syncOnce = () => {
      if (controlsRef.current) {
        controlsRef.current.target.copy(rig.lookTarget);
        controlsRef.current.update();
      }
      camera.updateMatrixWorld(true);
      invalidate();
    };
    syncOnce();
    const rafId = window.requestAnimationFrame(syncOnce);

    const { gl } = getThree();
    const dom = gl.domElement;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (rig.isAnimating || !controlsRef.current) return;

      if (!rig.zoom.active) {
        const currDist = camera.position.distanceTo(controlsRef.current.target);
        rig.zoom.currentDistance = currDist;
        rig.zoom.targetDistance = currDist;
      }

      rig.zoom.targetDistance = THREE.MathUtils.clamp(
        rig.zoom.targetDistance + event.deltaY * 0.0045,
        MAP_MIN_DIST,
        MAP_MAX_DIST,
      );
      rig.zoom.active = true;
      invalidate();
    };

    dom.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.cancelAnimationFrame(rafId);
      dom.removeEventListener('wheel', onWheel);
    };
  }, [getThree, orbitEnabled]);

  // Row-end bump feedback inside SEAT_POV
  useEffect(() => {
    if (
      !povBumpEvent ||
      reducedMotion ||
      appState !== 'SEAT_POV' ||
      !povSeatId
    ) {
      return;
    }
    const rig = getRig();
    const seat = SEAT_BY_ID.get(povSeatId);
    if (!seat || rig.isAnimating) return;

    const { camera, invalidate } = getThree();
    rig.bumpTween?.kill();
    gsap.ticker.tick();
    const proxy = { dx: 0 };
    const targetOffset = povBumpEvent.dir * 0.03;

    rig.bumpTween = gsap.to(proxy, {
      dx: targetOffset,
      duration: 0.11,
      yoyo: true,
      repeat: 1,
      ease: 'sine.inOut',
      onUpdate: () => {
        camera.position.x = seat.eye.x + proxy.dx;
        invalidate();
      },
      onComplete: () => {
        camera.position.x = seat.eye.x;
        invalidate();
      },
    });
  }, [appState, getThree, povBumpEvent, povSeatId, reducedMotion]);

  // SEAT_POV slow, weighted head-turn look controls (paused whenever CheckoutPanel is open)
  useEffect(() => {
    if (appState !== 'SEAT_POV' || viewMode !== '3d' || checkoutOpen) {
      return;
    }

    const rig = getRig();
    const { gl, invalidate } = getThree();
    const dom = gl.domElement;

    const onPointerDown = (e: PointerEvent) => {
      if (rig.isAnimating || e.button !== 0) return;
      rig.head.dragging = true;
      rig.head.lastX = e.clientX;
      rig.head.lastY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!rig.head.dragging || rig.isAnimating) return;
      const dx = e.clientX - rig.head.lastX;
      const dy = e.clientY - rig.head.lastY;
      rig.head.lastX = e.clientX;
      rig.head.lastY = e.clientY;

      rig.head.targetYaw = THREE.MathUtils.clamp(
        rig.head.targetYaw - dx * 0.0014,
        -MAX_YAW_RAD,
        MAX_YAW_RAD,
      );
      rig.head.targetPitch = THREE.MathUtils.clamp(
        rig.head.targetPitch - dy * 0.0012,
        -MAX_PITCH_RAD,
        MAX_PITCH_RAD,
      );
      invalidate();
    };

    const onPointerUp = () => {
      rig.head.dragging = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (rig.isAnimating || !(e.shiftKey || e.altKey)) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      let handled = false;
      if (e.key === 'ArrowLeft') {
        rig.head.targetYaw = THREE.MathUtils.clamp(
          rig.head.targetYaw + KEY_LOOK_STEP_RAD,
          -MAX_YAW_RAD,
          MAX_YAW_RAD,
        );
        handled = true;
      } else if (e.key === 'ArrowRight') {
        rig.head.targetYaw = THREE.MathUtils.clamp(
          rig.head.targetYaw - KEY_LOOK_STEP_RAD,
          -MAX_YAW_RAD,
          MAX_YAW_RAD,
        );
        handled = true;
      } else if (e.key === 'ArrowUp') {
        rig.head.targetPitch = THREE.MathUtils.clamp(
          rig.head.targetPitch + KEY_LOOK_STEP_RAD,
          -MAX_PITCH_RAD,
          MAX_PITCH_RAD,
        );
        handled = true;
      } else if (e.key === 'ArrowDown') {
        rig.head.targetPitch = THREE.MathUtils.clamp(
          rig.head.targetPitch - KEY_LOOK_STEP_RAD,
          -MAX_PITCH_RAD,
          MAX_PITCH_RAD,
        );
        handled = true;
      }

      if (handled) {
        e.preventDefault();
        invalidate();
      }
    };

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      rig.head.dragging = false;
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [appState, checkoutOpen, getThree, viewMode]);

  // Per-frame LOBBY drift, MAP damped zoom + wall clamping, and SEAT_POV damped head turn
  useFrame((state, delta) => {
    if (viewMode !== '3d' || appState === 'LEADER' || appState === 'DOORS') {
      return;
    }
    const rig = getRig();
    if (rig.isAnimating) return;

    const { camera, invalidate } = state;

    if (appState === 'LOBBY') {
      if (reducedMotion || driftDisabled) return;
      rig.lobbyTime += Math.min(delta, 0.05);
      const w = (Math.PI * 2) / 56;
      const t = rig.lobbyTime;
      const [bx, by, bz] = CAMERA_POSES.lobby.position;
      const [tx, ty, tz] = CAMERA_POSES.lobby.target;

      camera.position.set(
        bx + 0.28 * Math.sin(t * w),
        by + 0.10 * Math.sin(t * w * 1.3),
        bz + 0.22 * Math.cos(t * w * 0.8),
      );
      clampPositionToHall(camera.position);

      rig.lookTarget.set(
        tx + 0.20 * Math.sin(t * w * 0.7),
        ty + 0.06 * Math.cos(t * w * 1.1),
        tz,
      );
      camera.lookAt(rig.lookTarget);
      invalidate();
      return;
    }

    if (appState === 'MAP') {
      const controls = controlsRef.current;
      if (rig.zoom.active && controls) {
        const dt = Math.min(delta, 0.05);
        const alpha = reducedMotion ? 1 : 1 - Math.exp(-6.0 * dt);
        rig.zoom.currentDistance +=
          (rig.zoom.targetDistance - rig.zoom.currentDistance) * alpha;

        rig.scratch.dirVec.subVectors(camera.position, controls.target);
        safeNormalize(rig.scratch.dirVec, 0, 0.4, -1);
        camera.position
          .copy(controls.target)
          .addScaledVector(rig.scratch.dirVec, rig.zoom.currentDistance);
        clampPositionToHall(camera.position);

        const clampedDist = camera.position.distanceTo(controls.target);
        if (Math.abs(clampedDist - rig.zoom.currentDistance) > 0.02) {
          rig.zoom.currentDistance = clampedDist;
          rig.zoom.targetDistance = clampedDist;
        }

        controls.update();

        if (Math.abs(rig.zoom.targetDistance - rig.zoom.currentDistance) > 0.003) {
          invalidate();
        } else {
          rig.zoom.currentDistance = rig.zoom.targetDistance;
          rig.zoom.active = false;
        }
      } else {
        clampPositionToHall(camera.position);
      }
      return;
    }

    if (appState === 'SEAT_POV' && povSeatId) {
      const seat = SEAT_BY_ID.get(povSeatId);
      if (!seat) return;

      const { head, scratch } = rig;
      const yawDiff = head.targetYaw - head.currentYaw;
      const pitchDiff = head.targetPitch - head.currentPitch;

      if (Math.abs(yawDiff) > 0.0004 || Math.abs(pitchDiff) > 0.0004) {
        const alpha = reducedMotion
          ? 1
          : 1 - Math.exp(-6.5 * Math.min(delta, 0.05));
        head.currentYaw += yawDiff * alpha;
        head.currentPitch += pitchDiff * alpha;
        invalidate();
      } else {
        head.currentYaw = head.targetYaw;
        head.currentPitch = head.targetPitch;
      }

      scratch.baseForward.set(
        seat.povTarget.x - seat.eye.x,
        seat.povTarget.y - seat.eye.y,
        seat.povTarget.z - seat.eye.z,
      );
      safeNormalize(scratch.baseForward, 0, 0.1, -1);
      scratch.rightVec.crossVectors(scratch.baseForward, scratch.upVec);
      safeNormalize(scratch.rightVec, 1, 0, 0);

      scratch.dirVec
        .copy(scratch.baseForward)
        .applyAxisAngle(scratch.rightVec, -head.currentPitch)
        .applyAxisAngle(scratch.upVec, head.currentYaw);

      rig.lookTarget.copy(camera.position).addScaledVector(scratch.dirVec, 8);
      camera.lookAt(rig.lookTarget);
    }

    // Production guard: keep last valid pose and never expose a non-finite frame
    const persp = camera as THREE.PerspectiveCamera;
    if (isCameraPoseFinite(persp) && isVecFinite(rig.lookTarget)) {
      rig.scratch.lastValidPos.copy(persp.position);
      rig.scratch.lastValidTarget.copy(rig.lookTarget);
      rig.scratch.lastValidFov = persp.fov;
    } else {
      logDebugEvent('non-finite', 'camera-pose-restored');
      persp.position.copy(rig.scratch.lastValidPos);
      rig.lookTarget.copy(rig.scratch.lastValidTarget);
      persp.fov = rig.scratch.lastValidFov;
      persp.updateProjectionMatrix();
      persp.lookAt(rig.lookTarget);
      triggerDarkFailsafe(() => invalidate());
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={orbitEnabled}
      enablePan={false}
      enableZoom={false}
      enableDamping
      dampingFactor={0.045}
      rotateSpeed={0.38}
      minDistance={MAP_MIN_DIST}
      maxDistance={MAP_MAX_DIST}
      minPolarAngle={0.55}
      maxPolarAngle={1.38}
      minAzimuthAngle={Math.PI - Math.PI / 3.2}
      maxAzimuthAngle={Math.PI + Math.PI / 3.2}
      onChange={() => {
        const rig = getRig();
        if (rig.isAnimating || appState !== 'MAP') return;
        const { camera } = getThree();
        clampPositionToHall(camera.position);
        if (controlsRef.current) {
          rig.lookTarget.copy(controlsRef.current.target);
        }
      }}
    />
  );
}

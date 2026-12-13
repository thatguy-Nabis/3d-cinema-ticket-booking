'use client';

import dynamic from 'next/dynamic';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CAMERA_POSES } from '@/config/hall.config';
import {
  animateCurtainOpacity,
  closeCurtainImmediate,
  notifySceneRenderedFrame,
  registerSceneFrameBridge,
} from '@/lib/curtainController';
import { useDebugFlags } from '@/lib/debugFlags';
import {
  logDebugEvent,
  registerRendererStatsProvider,
  sampleFlashCanvas,
} from '@/lib/debugInstrumentation';
import {
  computeDoorScreenRectForViewport,
  computeDoorScreenRectFromCamera,
  setDoorScreenRect,
} from '@/lib/doorScreenRect';
import {
  computeCappedDpr,
  detectDeviceClass,
  detectSoftwareWebGL,
} from '@/lib/initialQuality';
import {
  getIntroProgress,
  jumpIntroProgress,
  subscribeIntroProgress,
} from '@/lib/introProgress';
import { introTimeline } from '@/lib/introTimeline';
import { jobScheduler } from '@/lib/jobScheduler';
import { updateS3Progress, updateS4Progress } from '@/lib/loadManager';
import { QUALITY_CONFIG, QualityEvaluator } from '@/lib/quality';
import { prebuildReelAssetsSliced } from '@/lib/reelAssetsCache';
import {
  getReelDebugStats,
  isDoorsFirstFramePainted,
  scrubReelTransitionTime,
} from '@/lib/reelController';
import { getAllCachedTextures } from '@/lib/sceneAssetsCache';
import { useBookingStore, type QualityTier } from '@/store/useBookingStore';
import { CameraRig } from './CameraRig';
import { Hall } from './Hall';
import { Vestibule } from './Vestibule';

THREE.ColorManagement.enabled = true;

const TONE_MAPPING_EXPOSURE = 1.0;

const DynamicScenePostprocessing = dynamic(
  () =>
    import('./ScenePostprocessing').then((mod) => mod.ScenePostprocessing),
  { ssr: false, loading: () => null },
);

type SceneProps = {
  hasVideoFile: boolean;
  debugMode: boolean;
};

/**
 * Baked low-intensity procedural neutral dark auditorium environment map (PMREM,
 * generated once without pulling drei/three-stdlib HDR/EXR loaders).
 */
function ProceduralEnvironment() {
  const getThree = useThree((s) => s.get);

  useEffect(() => {
    const { gl, scene } = getThree();
    const pmrem = new THREE.PMREMGenerator(gl);
    const envScene = new THREE.Scene();

    const makeLightPlane = (
      hex: string,
      intensity: number,
      scale: [number, number, number],
      position: [number, number, number],
      rotation?: [number, number, number],
    ) => {
      const col = new THREE.Color(hex).multiplyScalar(intensity);
      const geo = new THREE.PlaneGeometry(scale[0], scale[1]);
      const mat = new THREE.MeshBasicMaterial({
        color: col,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(position[0], position[1], position[2]);
      if (rotation) {
        mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
      }
      envScene.add(mesh);
      return { geo, mat };
    };

    const disposables = [
      makeLightPlane('#dcdad6', 1.2, [10, 4.5, 1], [0, 3.2, -10]),
      makeLightPlane('#6e6e70', 0.35, [12, 1.8, 1], [-10, 3.4, 2], [0, Math.PI / 2, 0]),
      makeLightPlane('#6e6e70', 0.35, [12, 1.8, 1], [10, 3.4, 2], [0, -Math.PI / 2, 0]),
      makeLightPlane('#858588', 0.35, [12, 14, 1], [0, 10, 0], [Math.PI / 2, 0, 0]),
    ];

    const envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.15;

    for (const item of disposables) {
      item.geo.dispose();
      item.mat.dispose();
    }
    pmrem.dispose();

    return () => {
      if (scene.environment === envRT.texture) {
        scene.environment = null;
      }
      envRT.dispose();
    };
  }, [getThree]);

  return null;
}

function waitForCountdownSettled(signal: { cancelled: boolean }): Promise<void> {
  const s = useBookingStore.getState();
  if (s.appState !== 'LEADER' || s.introPhase !== 'counting') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const unsub = useBookingStore.subscribe((state) => {
      if (
        signal.cancelled ||
        state.appState !== 'LEADER' ||
        state.introPhase !== 'counting'
      ) {
        unsub();
        resolve();
      }
    });
  });
}

function SceneWarmup({ pinnedQuality }: { pinnedQuality: QualityTier | null }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const advance = useThree((s) => s.advance);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    const signal = { cancelled: false };
    let rafId = 0;

    rafId = window.requestAnimationFrame(async () => {
      if (signal.cancelled) return;

      // A5: Detect software WebGL renderers early -> switch to low & surface 2D notice
      const sw = detectSoftwareWebGL(gl.getContext());
      if (sw.isSoftware) {
        const store = useBookingStore.getState();
        store.setSoftwareRenderer(true);
        if (!pinnedQuality) {
          store.setQuality('low');
          store.setQualityFallbackNotice(
            'Software 3D renderer detected — 2D seat chart may be smoother',
          );
        }
      }

      updateS3Progress(0.2);

      // S3: Stagger texture uploads 2 per frame-budget slice so countdown never freezes
      const textures = getAllCachedTextures();
      const batchSize = 2;
      const glWithInit = gl as THREE.WebGLRenderer & {
        initTexture?: (t: THREE.Texture) => void;
      };
      if (typeof glWithInit.initTexture === 'function') {
        for (let i = 0; i < textures.length; i += batchSize) {
          if (signal.cancelled) return;
          const batch = textures.slice(i, i + batchSize);
          await jobScheduler.schedule(() => {
            if (signal.cancelled) return;
            for (const tex of batch) {
              glWithInit.initTexture?.(tex);
            }
            const frac =
              0.2 +
              0.4 *
                Math.min(
                  1,
                  (i + batch.length) / Math.max(1, textures.length),
                );
            updateS3Progress(frac);
          });
        }
      }

      if (signal.cancelled) return;
      const state = useBookingStore.getState();
      const persp = camera as THREE.PerspectiveCamera;

      const setCameraPose = (
        pos: readonly [number, number, number],
        target: readonly [number, number, number],
        fov: number,
      ) => {
        persp.position.set(pos[0], pos[1], pos[2]);
        persp.fov = fov;
        persp.updateProjectionMatrix();
        persp.lookAt(target[0], target[1], target[2]);
        persp.updateMatrixWorld();
      };

      const startPose = introTimeline(0);
      if (state.appState === 'LEADER' || state.appState === 'DOORS') {
        setCameraPose(
          startPose.camera.position,
          startPose.camera.target,
          startPose.camera.fov,
        );
        const rect = computeDoorScreenRectFromCamera(scene, persp);
        if (rect) {
          setDoorScreenRect(rect);
        }
      }

      // S3: Parallel shader compilation if supported (avoid synchronous gl.compile during active countdown)
      logDebugEvent('shader-compile', 'warmup-during-leader');
      const glWithAsync = gl as THREE.WebGLRenderer & {
        compileAsync?: (s: THREE.Object3D, c: THREE.Camera) => Promise<void>;
      };
      if (typeof glWithAsync.compileAsync === 'function') {
        try {
          await glWithAsync.compileAsync(scene, camera);
        } catch {
          // ignore; fallback compile runs after countdown settles
        }
      }

      if (signal.cancelled) return;
      updateS3Progress(1);
      updateS4Progress(0.1);

      // S4 part 1: Pre-render tiny Canvas 2D film-reel sprites in <= 4 ms slices while countdown runs
      const curState = useBookingStore.getState();
      if (curState.webglOk && !curState.reducedMotion && curState.reelMounted) {
        await prebuildReelAssetsSliced((frac) => {
          updateS4Progress(0.1 + frac * 0.45);
        });
      } else {
        updateS4Progress(0.55);
      }

      // Defer blocking synchronous WebGL warm-up renders (advance / shader link) until 3->2->1 finishes
      await waitForCountdownSettled(signal);
      if (signal.cancelled) return;

      await jobScheduler.schedule(() => {
        if (signal.cancelled) return;
        try {
          advance(performance.now());
        } catch {
          gl.render(scene, camera);
        }
        updateS4Progress(0.8);
      });

      if (signal.cancelled) return;
      await jobScheduler.schedule(() => {
        if (signal.cancelled) return;
        if (useBookingStore.getState().appState === 'LEADER') {
          setCameraPose(
            CAMERA_POSES.lobby.position,
            CAMERA_POSES.lobby.target,
            CAMERA_POSES.lobby.fov,
          );
        }
        try {
          advance(performance.now());
        } catch {
          gl.render(scene, camera);
        }
        if (useBookingStore.getState().appState === 'LEADER') {
          setCameraPose(
            startPose.camera.position,
            startPose.camera.target,
            startPose.camera.fov,
          );
        }
        updateS4Progress(0.95);
      });

      if (signal.cancelled) return;
      notifySceneRenderedFrame(gl.info.render.frame);
      if (useBookingStore.getState().appState !== 'LEADER') {
        invalidate();
      }
      updateS4Progress(1);
    });

    return () => {
      signal.cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [advance, camera, gl, invalidate, pinnedQuality, scene]);

  return null;
}

function SceneFrameTracker({ debugMode }: { debugMode: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const advance = useThree((s) => s.advance);
  const quality = useBookingStore((s) => s.quality);

  const nonFiniteLoggedRef = useRef<boolean>(false);
  const firstResizeSkippedRef = useRef<boolean>(false);
  const frameTickRef = useRef<number>(1);

  useEffect(() => {
    const unregFrame = registerSceneFrameBridge(invalidate, frameTickRef.current);
    const unregStats = registerRendererStatsProvider(() => ({
      drawCalls: gl.info.render.calls,
      triangles: gl.info.render.triangles,
      geometries: gl.info.memory.geometries,
      textures: gl.info.memory.textures,
    }));
    return () => {
      unregFrame();
      unregStats();
    };
  }, [gl, invalidate]);

  useLayoutEffect(() => {
    if (!firstResizeSkippedRef.current) {
      firstResizeSkippedRef.current = true;
      return;
    }
    if (useBookingStore.getState().appState === 'LEADER') return;

    logDebugEvent(
      'resize-or-dpr',
      `${size.width}x${size.height}@${gl.getPixelRatio()} (${quality})`,
    );
    try {
      advance(performance.now());
    } catch {
      gl.render(scene, camera);
    }
    invalidate();
  }, [advance, camera, gl, invalidate, quality, scene, size.height, size.width]);

  useFrame(() => {
    frameTickRef.current += 1;
    notifySceneRenderedFrame(frameTickRef.current);

    if (!debugMode) return;
    sampleFlashCanvas(gl.domElement);

    const persp = camera as THREE.PerspectiveCamera;
    const camFinite =
      Number.isFinite(persp.position.x) &&
      Number.isFinite(persp.position.y) &&
      Number.isFinite(persp.position.z) &&
      Number.isFinite(persp.fov) &&
      persp.projectionMatrix.elements.every(Number.isFinite);

    if (!camFinite && !nonFiniteLoggedRef.current) {
      nonFiniteLoggedRef.current = true;
      logDebugEvent('non-finite', 'camera-or-projection');
    }
  });

  return null;
}

function QualityAndPerfMonitor({
  debugMode,
  pinnedQuality,
}: {
  debugMode: boolean;
  pinnedQuality: QualityTier | null;
}) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const appState = useBookingStore((s) => s.appState);
  const reelMounted = useBookingStore((s) => s.reelMounted);
  const quality = useBookingStore((s) => s.quality);
  const viewMode = useBookingStore((s) => s.viewMode);
  const isTransitioning = useBookingStore((s) => s.isTransitioning);
  const setQuality = useBookingStore((s) => s.setQuality);
  const setViewMode = useBookingStore((s) => s.setViewMode);
  const setQualityFallbackNotice = useBookingStore(
    (s) => s.setQualityFallbackNotice,
  );
  const setPerfStats = useBookingStore((s) => s.setPerfStats);

  const evaluatorRef = useRef<QualityEvaluator | null>(null);
  const lastDebugEmitRef = useRef<number>(0);

  useEffect(() => {
    if (!evaluatorRef.current) {
      evaluatorRef.current = new QualityEvaluator(quality, 20);
    } else {
      evaluatorRef.current.setTier(quality);
    }
    if (appState !== 'LEADER') {
      invalidate();
    }
  }, [appState, invalidate, quality]);

  useFrame((_, delta) => {
    if (viewMode !== '3d' || appState === 'LEADER') return;
    if (!evaluatorRef.current) {
      evaluatorRef.current = new QualityEvaluator(quality, 20);
    }
    const evaluator = evaluatorRef.current;

    // A5: Never switch quality tier while leader, reel transition, or camera flights run
    const lockTierSwitch =
      Boolean(pinnedQuality) || isTransitioning || reelMounted;

    if (!lockTierSwitch) {
      const result = evaluator.step(delta);
      if (result.tier !== quality) {
        setQuality(result.tier);
      }
      if (result.fallbackTo2D) {
        setViewMode('2d');
        setQualityFallbackNotice('3D view paused to keep things smooth');
        return;
      }
    }

    if (debugMode) {
      const now = performance.now();
      if (now - lastDebugEmitRef.current >= 400) {
        lastDebugEmitRef.current = now;
        setPerfStats({
          fps: Math.round(evaluator.fps),
          drawCalls: gl.info.render.calls,
          triangles: gl.info.render.triangles,
          textures: gl.info.memory.textures,
          geometries: gl.info.memory.geometries,
        });
      }
    }
  });

  return null;
}

type IntroDebugApi = {
  appState: string;
  progress: number;
  setProgress: (p: number) => void;
  camera: {
    position: number[];
    target: number[];
    fov: number;
  };
  renderCount: number;
  doorWorldBox: {
    min: number[];
    max: number[];
  };
  doorInFrustum: boolean;
  doorScreenRect: {
    left: number;
    right: number;
    top: number;
    bottom: number;
  };
  lights: Array<{ name: string; intensity: number }>;
  sceneChildrenVisible: Record<string, boolean>;
  renderStats: {
    drawCalls: number;
    triangles: number;
    textures: number;
    geometries: number;
  };
  setTransitionTime: (t: number) => void;
  doorsFirstFramePainted: boolean;
  reelOverlayMounted: boolean;
  reelDebugStats: {
    k: number;
    omegaEff: number;
    sTotal: number;
    sF: number;
    avgDrawMs: number;
    maxDrawMs: number;
    drawSampleCount: number;
    overlayOpacityBeforePainted: boolean;
  };
};

declare global {
  interface Window {
    __introDebug?: IntroDebugApi;
  }
}

function IntroSceneController({ debugMode }: { debugMode: boolean }) {
  const getThree = useThree((s) => s.get);
  const size = useThree((s) => s.size);
  const appState = useBookingStore((s) => s.appState);
  const renderCountRef = useRef<number>(0);

  useEffect(() => {
    if (appState !== 'LEADER' && appState !== 'DOORS') return;
    const { scene } = getThree();
    const rect = computeDoorScreenRectForViewport(scene, size.width, size.height);
    if (rect) {
      setDoorScreenRect(rect);
    }
  }, [appState, getThree, size.height, size.width]);

  useFrame(() => {
    if (useBookingStore.getState().appState === 'DOORS') {
      renderCountRef.current += 1;
    }
  });

  useLayoutEffect(() => {
    if (appState !== 'DOORS') return;
    renderCountRef.current = 0;

    const { camera, invalidate } = getThree();
    const applyPose = (p: number) => {
      if (useBookingStore.getState().appState !== 'DOORS') return;
      const sample = introTimeline(p);
      const persp = camera as THREE.PerspectiveCamera;
      persp.position.set(...sample.camera.position);
      if (Math.abs(persp.fov - sample.camera.fov) > 0.001) {
        persp.fov = sample.camera.fov;
        persp.updateProjectionMatrix();
      }
      persp.lookAt(...sample.camera.target);
      persp.updateMatrixWorld();
      invalidate();
    };

    applyPose(getIntroProgress());
    const raf1 = window.requestAnimationFrame(() => invalidate());

    const unsub = subscribeIntroProgress((p) => {
      applyPose(p);
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      unsub();
    };
  }, [appState, getThree]);

  useEffect(() => {
    if (!debugMode) return;

    const projScreenMatrix = new THREE.Matrix4();
    const frustum = new THREE.Frustum();
    const box = new THREE.Box3();

    const api: IntroDebugApi = {
      get appState() {
        return useBookingStore.getState().appState;
      },
      get progress() {
        return getIntroProgress();
      },
      setProgress(p: number) {
        const clamped = Math.max(0, Math.min(1, p));
        jumpIntroProgress(clamped);
        const store = useBookingStore.getState();
        const { camera, invalidate } = getThree();
        if (store.appState === 'DOORS') {
          const sample = introTimeline(clamped);
          const persp = camera as THREE.PerspectiveCamera;
          persp.position.set(...sample.camera.position);
          persp.fov = sample.camera.fov;
          persp.updateProjectionMatrix();
          persp.lookAt(...sample.camera.target);
          persp.updateMatrixWorld();
          invalidate();
          if (clamped >= 0.999) {
            store.completeIntro();
          }
        }
      },
      get camera() {
        const { camera } = getThree();
        const persp = camera as THREE.PerspectiveCamera;
        const p = getIntroProgress();
        const sample = introTimeline(p);
        const tgt =
          useBookingStore.getState().appState === 'DOORS'
            ? sample.camera.target
            : (() => {
                const dir = new THREE.Vector3();
                persp.getWorldDirection(dir);
                return [
                  persp.position.x + dir.x * 5,
                  persp.position.y + dir.y * 5,
                  persp.position.z + dir.z * 5,
                ];
              })();
        return {
          position: [
            Number(persp.position.x.toFixed(4)),
            Number(persp.position.y.toFixed(4)),
            Number(persp.position.z.toFixed(4)),
          ],
          target: [
            Number(tgt[0].toFixed(4)),
            Number(tgt[1].toFixed(4)),
            Number(tgt[2].toFixed(4)),
          ],
          fov: Number(persp.fov.toFixed(3)),
        };
      },
      get renderCount() {
        return renderCountRef.current;
      },
      get doorWorldBox() {
        const { scene } = getThree();
        const doorsObj = scene.getObjectByName('intro-outer-doors');
        if (!doorsObj) {
          return { min: [0, 0, 0], max: [0, 0, 0] };
        }
        doorsObj.updateWorldMatrix(true, true);
        box.setFromObject(doorsObj);
        return {
          min: [
            Number(box.min.x.toFixed(4)),
            Number(box.min.y.toFixed(4)),
            Number(box.min.z.toFixed(4)),
          ],
          max: [
            Number(box.max.x.toFixed(4)),
            Number(box.max.y.toFixed(4)),
            Number(box.max.z.toFixed(4)),
          ],
        };
      },
      get doorInFrustum() {
        const { scene, camera } = getThree();
        const doorsObj = scene.getObjectByName('intro-outer-doors');
        if (!doorsObj) return false;
        doorsObj.updateWorldMatrix(true, true);
        camera.updateMatrixWorld();
        projScreenMatrix.multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse,
        );
        frustum.setFromProjectionMatrix(projScreenMatrix);
        box.setFromObject(doorsObj);
        return frustum.intersectsBox(box);
      },
      get doorScreenRect() {
        const { scene, camera } = getThree();
        const rect = computeDoorScreenRectFromCamera(scene, camera);
        if (!rect) {
          return { left: 0, right: 0, top: 0, bottom: 0 };
        }
        return {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
        };
      },
      get lights() {
        const { scene } = getThree();
        const result: Array<{ name: string; intensity: number }> = [];
        scene.traverse((obj) => {
          if ((obj as THREE.Light).isLight) {
            const light = obj as THREE.Light;
            result.push({
              name: light.name || light.type,
              intensity: Number(light.intensity.toFixed(4)),
            });
          }
        });
        return result;
      },
      get sceneChildrenVisible() {
        const { scene } = getThree();
        const isObjVisible = (name: string) => {
          const obj = scene.getObjectByName(name);
          if (!obj) return false;
          let cur: THREE.Object3D | null = obj;
          while (cur) {
            if (!cur.visible) return false;
            cur = cur.parent;
          }
          return true;
        };
        return {
          hall: isObjVisible('cinema-hall-root'),
          vestibule: isObjVisible('intro-vestibule'),
          outerDoors: isObjVisible('intro-outer-doors'),
          antechamber: isObjVisible('intro-antechamber'),
        };
      },
      get renderStats() {
        const { gl } = getThree();
        return {
          drawCalls: gl.info.render.calls,
          triangles: gl.info.render.triangles,
          textures: gl.info.memory.textures,
          geometries: gl.info.memory.geometries,
        };
      },
      setTransitionTime(t: number) {
        scrubReelTransitionTime(t);
      },
      get doorsFirstFramePainted() {
        return isDoorsFirstFramePainted();
      },
      get reelOverlayMounted() {
        return useBookingStore.getState().reelMounted;
      },
      get reelDebugStats() {
        return getReelDebugStats();
      },
    };

    window.__introDebug = api;
    return () => {
      if (window.__introDebug === api) {
        delete window.__introDebug;
      }
    };
  }, [debugMode, getThree]);

  return null;
}

export function Scene({ hasVideoFile, debugMode }: SceneProps) {
  const appState = useBookingStore((s) => s.appState);
  const vestibuleMounted = useBookingStore((s) => s.vestibuleMounted);
  const quality = useBookingStore((s) => s.quality);
  const viewMode = useBookingStore((s) => s.viewMode);
  const setWebglOk = useBookingStore((s) => s.setWebglOk);
  const setQualityFallbackNotice = useBookingStore(
    (s) => s.setQualityFallbackNotice,
  );

  const debugFlags = useDebugFlags();
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight || 720 : 720,
    deviceClass: detectDeviceClass(),
  }));

  useEffect(() => {
    const onResize = () => {
      setViewport({
        w: window.innerWidth || 1280,
        h: window.innerHeight || 720,
        deviceClass: detectDeviceClass(),
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const effectiveDpr = computeCappedDpr(
    quality,
    viewport.w,
    viewport.h,
    viewport.deviceClass,
    typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    debugFlags.forceDpr1,
  );
  const bloomConfig = QUALITY_CONFIG[quality].bloom;
  const contextLossTimerRef = useRef<number | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      if (contextLossTimerRef.current !== null) {
        window.clearTimeout(contextLossTimerRef.current);
      }
      cleanupRef.current?.();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-0 h-dvh w-screen bg-black"
      aria-hidden={viewMode !== '3d' || appState === 'LEADER'}
      style={{
        visibility: 'visible',
        pointerEvents: viewMode === '3d' && appState !== 'LEADER' ? 'auto' : 'none',
      }}
    >
      <Canvas
        frameloop={appState === 'LEADER' ? 'never' : 'demand'}
        shadows={false}
        dpr={effectiveDpr}
        gl={{
          alpha: false,
          antialias: true,
          powerPreference: 'high-performance',
          stencil: false,
          preserveDrawingBuffer: debugMode,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: TONE_MAPPING_EXPOSURE,
          outputColorSpace: THREE.SRGBColorSpace,
        }}
        camera={{
          fov: CAMERA_POSES.lobby.fov,
          near: 0.1,
          far: 80,
          position: [...CAMERA_POSES.lobby.position],
        }}
        onCreated={({ gl, scene, camera, invalidate }) => {
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = TONE_MAPPING_EXPOSURE;

          const canvas = gl.domElement;

          const onLost = (event: Event) => {
            event.preventDefault();
            logDebugEvent('webglcontextlost');
            closeCurtainImmediate();
            if (contextLossTimerRef.current !== null) {
              window.clearTimeout(contextLossTimerRef.current);
            }
            contextLossTimerRef.current = window.setTimeout(() => {
              setWebglOk(false);
              setQualityFallbackNotice(
                '3D graphics context was lost — switched to 2D chart',
              );
              void animateCurtainOpacity(0, 0.25, 'power2.out');
            }, 1200);
          };

          const onRestored = () => {
            logDebugEvent('webglcontextrestored');
            if (contextLossTimerRef.current !== null) {
              window.clearTimeout(contextLossTimerRef.current);
              contextLossTimerRef.current = null;
            }
            gl.render(scene, camera);
            invalidate();
            void animateCurtainOpacity(0, 0.3, 'power2.out');
          };

          canvas.addEventListener('webglcontextlost', onLost);
          canvas.addEventListener('webglcontextrestored', onRestored);
          cleanupRef.current = () => {
            canvas.removeEventListener('webglcontextlost', onLost);
            canvas.removeEventListener('webglcontextrestored', onRestored);
          };
        }}
      >
        <color attach="background" args={['#030304']} />
        <fogExp2 attach="fog" args={['#040405', 0.02]} />

        {/* Baked low-intensity neutral dark auditorium environment map (generated once via PMREMGenerator) */}
        <ProceduralEnvironment />

        <SceneWarmup pinnedQuality={debugFlags.pinnedQuality} />
        <SceneFrameTracker debugMode={debugMode} />
        <QualityAndPerfMonitor
          debugMode={debugMode}
          pinnedQuality={debugFlags.pinnedQuality}
        />
        <IntroSceneController debugMode={debugMode} />

        <CameraRig />

        <Hall hasVideoFile={hasVideoFile} />
        {vestibuleMounted && <Vestibule />}

        {/* Dynamically loaded Bloom composer; keep mounted once present and set intensity to 0 on low tier */}
        {!debugFlags.bloomDisabled && (
          <DynamicScenePostprocessing
            intensity={bloomConfig.enabled ? bloomConfig.intensity : 0}
            radius={bloomConfig.radius}
          />
        )}
      </Canvas>
    </div>
  );
}

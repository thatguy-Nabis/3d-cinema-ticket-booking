'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { Environment, Lightformer } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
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
  getIntroProgress,
  jumpIntroProgress,
  subscribeIntroProgress,
} from '@/lib/introProgress';
import { introTimeline } from '@/lib/introTimeline';
import { QUALITY_CONFIG, QualityEvaluator } from '@/lib/quality';
import {
  getReelDebugStats,
  isDoorsFirstFramePainted,
  scrubReelTransitionTime,
} from '@/lib/reelController';
import { useBookingStore, type QualityTier } from '@/store/useBookingStore';
import { CameraRig } from './CameraRig';
import { Hall } from './Hall';
import { Vestibule } from './Vestibule';

THREE.ColorManagement.enabled = true;

const TONE_MAPPING_EXPOSURE = 1.0;

type SceneProps = {
  hasVideoFile: boolean;
  debugMode: boolean;
};

function SceneWarmup() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const advance = useThree((s) => s.advance);
  const invalidate = useThree((s) => s.invalidate);
  const setSceneReady = useBookingStore((s) => s.setSceneReady);

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;

    rafId = window.requestAnimationFrame(async () => {
      if (cancelled) return;
      const state = useBookingStore.getState();
      const persp = camera as THREE.PerspectiveCamera;

      // Pre-warm DOORS pose & EffectComposer Bloom passes while covered by IntroLeader
      if (state.appState === 'LEADER' || state.appState === 'DOORS') {
        const startPose = introTimeline(0);
        persp.position.set(...startPose.camera.position);
        persp.fov = startPose.camera.fov;
        persp.updateProjectionMatrix();
        persp.lookAt(...startPose.camera.target);
        persp.updateMatrixWorld();
        const rect = computeDoorScreenRectFromCamera(scene, persp);
        if (rect) {
          setDoorScreenRect(rect);
        }
      }

      logDebugEvent('shader-compile', 'warmup-during-leader');
      try {
        const glWithAsync = gl as THREE.WebGLRenderer & {
          compileAsync?: (
            s: THREE.Object3D,
            c: THREE.Camera,
          ) => Promise<void>;
        };
        if (typeof glWithAsync.compileAsync === 'function') {
          await glWithAsync.compileAsync(scene, camera);
        } else {
          gl.compile(scene, camera);
        }
      } catch {
        gl.compile(scene, camera);
      }

      if (cancelled) return;
      try {
        // Warm up EffectComposer half-float targets & Bloom shaders too (still hidden under leader)
        advance(performance.now());
      } catch {
        gl.render(scene, camera);
      }
      notifySceneRenderedFrame(gl.info.render.frame);
      if (useBookingStore.getState().appState !== 'LEADER') {
        invalidate();
      }
      setSceneReady(true);
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [advance, camera, gl, invalidate, scene, setSceneReady]);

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

  // Synchronous render on dpr/resize changes so buffer clearing under frameloop="demand" never shows blank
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

    // Check finite camera & light invariants in debug mode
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

    if (!pinnedQuality && !isTransitioning) {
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

  // Keep projected outer door screen rect fresh across resizes (used in production for match-cut)
  useEffect(() => {
    if (appState !== 'LEADER' && appState !== 'DOORS') return;
    const { scene } = getThree();
    const rect = computeDoorScreenRectForViewport(scene, size.width, size.height);
    if (rect) {
      setDoorScreenRect(rect);
    }
  }, [appState, getThree, size.height, size.width]);

  // Increment renderCount each time a WebGL frame is drawn while in DOORS
  useFrame(() => {
    if (useBookingStore.getState().appState === 'DOORS') {
      renderCountRef.current += 1;
    }
  });

  // Drive DOORS camera via transient progress & ensure immediate first frames render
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

  // Expose ?debug=1 intro diagnostics & setProgress(p) hook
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
  const effectiveDpr = debugFlags.forceDpr1 ? 1 : QUALITY_CONFIG[quality].dpr;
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

        {/* Baked low-intensity neutral dark auditorium environment map (generated once) */}
        <Environment resolution={128} frames={1} environmentIntensity={0.15}>
          <Lightformer
            form="rect"
            intensity={1.2}
            color="#dcdad6"
            scale={[10, 4.5, 1]}
            position={[0, 3.2, -10]}
          />
          <Lightformer
            form="rect"
            intensity={0.35}
            color="#6e6e70"
            scale={[12, 1.8, 1]}
            position={[-10, 3.4, 2]}
            rotation={[0, Math.PI / 2, 0]}
          />
          <Lightformer
            form="rect"
            intensity={0.35}
            color="#6e6e70"
            scale={[12, 1.8, 1]}
            position={[10, 3.4, 2]}
            rotation={[0, -Math.PI / 2, 0]}
          />
          <Lightformer
            form="rect"
            intensity={0.35}
            color="#858588"
            scale={[12, 14, 1]}
            position={[0, 10, 0]}
            rotation={[Math.PI / 2, 0, 0]}
          />
        </Environment>

        <SceneWarmup />
        <SceneFrameTracker debugMode={debugMode} />
        <QualityAndPerfMonitor
          debugMode={debugMode}
          pinnedQuality={debugFlags.pinnedQuality}
        />
        <IntroSceneController debugMode={debugMode} />

        <CameraRig />

        <Hall hasVideoFile={hasVideoFile} />
        {vestibuleMounted && <Vestibule />}

        {/* Keep EffectComposer permanently mounted; adjust Bloom intensity to 0 on low tier */}
        {!debugFlags.bloomDisabled && (
          <EffectComposer multisampling={0} frameBufferType={THREE.HalfFloatType}>
            <Bloom
              mipmapBlur
              resolutionScale={0.5}
              luminanceThreshold={0.95}
              luminanceSmoothing={0.18}
              intensity={bloomConfig.enabled ? bloomConfig.intensity : 0}
              radius={Math.max(0.01, bloomConfig.radius)}
            />
          </EffectComposer>
        )}
      </Canvas>
    </div>
  );
}

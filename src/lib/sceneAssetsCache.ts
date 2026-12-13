import * as THREE from 'three';
import { HALL, HALL_DERIVED } from '@/config/hall.config';
import { createChairGeometry } from '@/components/scene/builders/createChairGeometry';
import {
  createCurvedMaskingBorderGeometry,
  createCurvedScreenGeometry,
  createCurvedStagePlatformGeometry,
  createCurvedStageStripGeometry,
} from '@/components/scene/builders/createScreenGeometry';
import {
  createAcousticFabricNormalTexture,
  createAntechamberWallDecalTexture,
  createCarpetNormalTexture,
  createCarpetTexture,
  createContactShadowTexture,
  createExitSignTexture,
  createFabricBumpTexture,
  createLinearAoTexture,
  createRowLettersAtlasTexture,
  createRowLettersGeometry,
  createScreenPerforationTexture,
  createSelectionRingTexture,
  createSoftRadialSpillTexture,
} from '@/components/scene/builders/createTextures';
import { jobScheduler } from './jobScheduler';
import type {
  SceneGeometryKey,
  SceneTextureKey,
  SerializedGeometryData,
  WorkerAssetsMessage,
} from '@/workers/sceneAssets.worker';

export type AssetsBuildMode =
  | 'pending'
  | 'worker-offscreencanvas'
  | 'main-thread-sliced';

const texturesCache = new Map<SceneTextureKey, THREE.Texture>();
const geometriesCache = new Map<SceneGeometryKey, THREE.BufferGeometry>();
let assetsBuildMode: AssetsBuildMode = 'pending';
let buildPromise: Promise<void> | null = null;

function configureTextureDefaults(key: SceneTextureKey, tex: THREE.Texture): THREE.Texture {
  switch (key) {
    case 'carpet':
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(7, 9);
      break;
    case 'carpetNormal':
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(14, 18);
      break;
    case 'fabricBump':
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(4, 4);
      break;
    case 'acousticFabricNormal':
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(3, 3);
      break;
    case 'screenPerforation':
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(
        36 * HALL_DERIVED.screenScale,
        15 * HALL_DERIVED.screenScale,
      );
      break;
    case 'antechamberWallDecal':
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      break;
    case 'contactShadow':
    case 'linearAo':
    case 'softRadialSpill':
    case 'selectionRing':
    case 'rowLettersAtlas':
    case 'exitSign':
      tex.colorSpace = THREE.SRGBColorSpace;
      break;
  }
  tex.needsUpdate = true;
  return tex;
}

function hydrateBitmapTexture(key: SceneTextureKey, bitmap: ImageBitmap): THREE.Texture {
  const tex = new THREE.Texture(bitmap);
  tex.flipY = false;
  return configureTextureDefaults(key, tex);
}

function hydrateSerializedGeometry(data: SerializedGeometryData): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  for (const attr of data.attributes) {
    geom.setAttribute(
      attr.name,
      new THREE.BufferAttribute(attr.array, attr.itemSize),
    );
  }
  if (data.index) {
    geom.setIndex(new THREE.BufferAttribute(data.index, 1));
  }
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

function buildSingleTextureSync(key: SceneTextureKey): THREE.Texture {
  const existing = texturesCache.get(key);
  if (existing) return existing;

  const outerOpenW = HALL.outerDoorLeafWidth * 2 + 0.06;
  const outerOpenH = HALL.outerDoorHeight + 0.04;

  let created: THREE.Texture;
  switch (key) {
    case 'contactShadow':
      created = createContactShadowTexture();
      break;
    case 'linearAo':
      created = createLinearAoTexture();
      break;
    case 'softRadialSpill':
      created = createSoftRadialSpillTexture();
      break;
    case 'screenPerforation':
      created = createScreenPerforationTexture();
      break;
    case 'fabricBump':
      created = createFabricBumpTexture();
      break;
    case 'acousticFabricNormal':
      created = createAcousticFabricNormalTexture();
      break;
    case 'carpet':
      created = createCarpetTexture();
      break;
    case 'carpetNormal':
      created = createCarpetNormalTexture();
      break;
    case 'selectionRing':
      created = createSelectionRingTexture();
      break;
    case 'rowLettersAtlas':
      created = createRowLettersAtlasTexture('#e8e2d4');
      break;
    case 'exitSign':
      created = createExitSignTexture();
      break;
    case 'antechamberWallDecal':
      created = createAntechamberWallDecalTexture(
        5.4,
        HALL.antechamberHeight,
        outerOpenW,
        outerOpenH,
      );
      break;
  }
  texturesCache.set(key, created);
  return created;
}

function buildSingleGeometrySync(key: SceneGeometryKey): THREE.BufferGeometry {
  const existing = geometriesCache.get(key);
  if (existing) return existing;

  let created: THREE.BufferGeometry;
  switch (key) {
    case 'chairStandard':
      created = createChairGeometry('standard');
      break;
    case 'screenCurved':
      created = createCurvedScreenGeometry(
        HALL_DERIVED.screenWidth,
        HALL_DERIVED.screenHeight,
        HALL_DERIVED.screenCurveDepth,
        96,
        24,
      );
      break;
    case 'screenBorder':
      created = createCurvedMaskingBorderGeometry(
        HALL_DERIVED.screenBorderWidth,
        0.08,
        0.04,
      );
      break;
    case 'screenStage':
      created = createCurvedStagePlatformGeometry(
        HALL_DERIVED.screenStageWidth,
        0.22,
        0.62,
        HALL.frontWallZ,
        0.03,
        64,
      );
      break;
    case 'screenStageStrip':
      created = createCurvedStageStripGeometry(
        HALL_DERIVED.screenStageWidth - 0.16,
        0.22 - 0.045,
        0.626,
        0.01,
        64,
      );
      break;
    case 'rowLetters':
      created = createRowLettersGeometry(
        -(HALL.seatBlockWidth / 2) - 0.55,
        HALL.seatBlockWidth / 2 + 0.55,
        HALL.seatBlockWidth / 2 + HALL_DERIVED.rowJOverhangRight + 0.55,
      );
      break;
  }
  geometriesCache.set(key, created);
  return created;
}

export function getSceneTexture(key: SceneTextureKey): THREE.Texture {
  return buildSingleTextureSync(key);
}

export function getSceneGeometry(key: SceneGeometryKey): THREE.BufferGeometry {
  return buildSingleGeometrySync(key);
}

export function getAllCachedTextures(): THREE.Texture[] {
  return Array.from(texturesCache.values());
}

export function getAssetsBuildMode(): AssetsBuildMode {
  return assetsBuildMode;
}

async function runWorkerBuild(onProgress?: (fraction: number) => void): Promise<boolean> {
  if (
    typeof Worker === 'undefined' ||
    typeof OffscreenCanvas === 'undefined' ||
    typeof createImageBitmap === 'undefined'
  ) {
    return false;
  }

  return new Promise<boolean>((resolve) => {
    let worker: Worker | null = null;
    try {
      worker = new Worker(
        new URL('../workers/sceneAssets.worker.ts', import.meta.url),
        { type: 'module' },
      );
    } catch {
      resolve(false);
      return;
    }

    const cleanup = () => {
      if (worker) {
        worker.terminate();
        worker = null;
      }
    };

    const timeout = window.setTimeout(() => {
      cleanup();
      resolve(false);
    }, 10000);

    worker.onmessage = async (event: MessageEvent<WorkerAssetsMessage>) => {
      const msg = event.data;
      if (msg.type === 'progress') {
        onProgress?.(Math.min(0.85, (msg.done / msg.total) * 0.85));
        return;
      }
      if (msg.type === 'error') {
        window.clearTimeout(timeout);
        cleanup();
        resolve(false);
        return;
      }
      if (msg.type === 'complete') {
        window.clearTimeout(timeout);
        cleanup();

        const texEntries = Object.entries(msg.textures) as Array<
          [SceneTextureKey, ImageBitmap]
        >;
        for (const [key, bitmap] of texEntries) {
          await jobScheduler.schedule(() => {
            if (!texturesCache.has(key)) {
              texturesCache.set(key, hydrateBitmapTexture(key, bitmap));
            } else {
              bitmap.close();
            }
          });
        }

        const geoEntries = Object.entries(msg.geometries) as Array<
          [SceneGeometryKey, SerializedGeometryData]
        >;
        for (const [key, data] of geoEntries) {
          await jobScheduler.schedule(() => {
            if (!geometriesCache.has(key)) {
              geometriesCache.set(key, hydrateSerializedGeometry(data));
            }
          });
        }

        onProgress?.(1);
        assetsBuildMode = 'worker-offscreencanvas';
        resolve(true);
      }
    };

    worker.onerror = () => {
      window.clearTimeout(timeout);
      cleanup();
      resolve(false);
    };

    worker.postMessage({ start: true });
  });
}

async function runMainThreadSlicedBuild(
  onProgress?: (fraction: number) => void,
): Promise<void> {
  const texKeys: SceneTextureKey[] = [
    'contactShadow',
    'linearAo',
    'softRadialSpill',
    'selectionRing',
    'exitSign',
    'rowLettersAtlas',
    'antechamberWallDecal',
    'screenPerforation',
    'fabricBump',
    'acousticFabricNormal',
    'carpetNormal',
    'carpet',
  ];
  const geoKeys: SceneGeometryKey[] = [
    'chairStandard',
    'screenCurved',
    'screenBorder',
    'screenStage',
    'screenStageStrip',
    'rowLetters',
  ];

  const total = texKeys.length + geoKeys.length;
  let done = 0;

  for (const key of texKeys) {
    await jobScheduler.schedule(() => {
      buildSingleTextureSync(key);
      done += 1;
      onProgress?.(done / total);
    });
  }
  for (const key of geoKeys) {
    await jobScheduler.schedule(() => {
      buildSingleGeometrySync(key);
      done += 1;
      onProgress?.(done / total);
    });
  }

  assetsBuildMode = 'main-thread-sliced';
  onProgress?.(1);
}

/**
 * Generates and caches all procedural 3D textures & heavy geometries once per session
 * using the Web Worker + OffscreenCanvas path when supported, or <= 4 ms frame-budget slices.
 */
export function buildAllSceneAssets(
  onProgress?: (fraction: number) => void,
): Promise<void> {
  if (buildPromise) return buildPromise;

  buildPromise = (async () => {
    const ok = await runWorkerBuild(onProgress);
    if (!ok) {
      await runMainThreadSlicedBuild(onProgress);
    }
  })();

  return buildPromise;
}

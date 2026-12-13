import * as THREE from 'three';
import { HALL, HALL_DERIVED } from '@/config/hall.config';
import { createChairGeometry } from '@/components/scene/builders/createChairGeometry';
import {
  createCurvedMaskingBorderGeometry,
  createCurvedScreenGeometry,
  createCurvedStagePlatformGeometry,
  createCurvedStageStripGeometry,
} from '@/components/scene/builders/createScreenGeometry';
import { createRowLettersGeometry } from '@/components/scene/builders/createTextures';
import {
  paintAcousticFabricNormal,
  paintAntechamberWallDecal,
  paintCarpetAlbedo,
  paintCarpetNormal,
  paintContactShadow,
  paintExitSign,
  paintFabricBump,
  paintLinearAo,
  paintRowLettersAtlas,
  paintScreenPerforation,
  paintSelectionRing,
  paintSoftRadialSpill,
  type AnyCanvas2DContext,
} from '@/components/scene/builders/proceduralTexturePainters';

export type SceneTextureKey =
  | 'contactShadow'
  | 'linearAo'
  | 'softRadialSpill'
  | 'screenPerforation'
  | 'fabricBump'
  | 'acousticFabricNormal'
  | 'carpet'
  | 'carpetNormal'
  | 'selectionRing'
  | 'rowLettersAtlas'
  | 'exitSign'
  | 'antechamberWallDecal';

export type SceneGeometryKey =
  | 'chairStandard'
  | 'screenCurved'
  | 'screenBorder'
  | 'screenStage'
  | 'screenStageStrip'
  | 'rowLetters';

export type SerializedGeometryData = {
  attributes: Array<{
    name: string;
    array: Float32Array;
    itemSize: number;
  }>;
  index: Uint32Array | Uint16Array | null;
};

export type WorkerAssetsMessage =
  | {
      type: 'progress';
      done: number;
      total: number;
    }
  | {
      type: 'complete';
      textures: Record<SceneTextureKey, ImageBitmap>;
      geometries: Record<SceneGeometryKey, SerializedGeometryData>;
    }
  | {
      type: 'error';
      message: string;
    };

async function renderOffscreenBitmap(
  width: number,
  height: number,
  painter: (ctx: AnyCanvas2DContext) => void,
): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    painter(ctx);
  }
  return createImageBitmap(canvas, { imageOrientation: 'flipY' });
}

function serializeGeometry(
  geom: THREE.BufferGeometry,
  transferables: Transferable[],
): SerializedGeometryData {
  const attributes: SerializedGeometryData['attributes'] = [];
  for (const [name, attr] of Object.entries(geom.attributes)) {
    if (!(attr instanceof THREE.BufferAttribute)) continue;
    const raw = attr.array;
    const copy = new Float32Array(raw.length);
    copy.set(raw as ArrayLike<number>);
    transferables.push(copy.buffer);
    attributes.push({ name, array: copy, itemSize: attr.itemSize });
  }

  let index: Uint32Array | Uint16Array | null = null;
  if (geom.index) {
    const rawIdx = geom.index.array;
    const copyIdx =
      rawIdx instanceof Uint32Array
        ? new Uint32Array(rawIdx)
        : new Uint16Array(rawIdx);
    transferables.push(copyIdx.buffer);
    index = copyIdx;
  }

  geom.dispose();
  return { attributes, index };
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent) => void) | null;
  postMessage: (message: WorkerAssetsMessage, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async () => {
  try {
    if (typeof OffscreenCanvas === 'undefined') {
      workerScope.postMessage({
        type: 'error',
        message: 'OffscreenCanvas unsupported in worker',
      });
      return;
    }

    const total = 18;
    let done = 0;
    const bump = () => {
      done += 1;
      workerScope.postMessage({
        type: 'progress',
        done,
        total,
      });
    };

    const textures = {} as Record<SceneTextureKey, ImageBitmap>;
    const outerOpenW = HALL.outerDoorLeafWidth * 2 + 0.06;
    const outerOpenH = HALL.outerDoorHeight + 0.04;

    const texSpecs: Array<[SceneTextureKey, number, number, (ctx: AnyCanvas2DContext) => void]> = [
      ['contactShadow', 128, 128, (ctx) => paintContactShadow(ctx, 128)],
      ['linearAo', 64, 64, (ctx) => paintLinearAo(ctx, 64)],
      ['softRadialSpill', 256, 256, (ctx) => paintSoftRadialSpill(ctx, 256)],
      ['selectionRing', 64, 64, (ctx) => paintSelectionRing(ctx, 64)],
      ['exitSign', 256, 128, (ctx) => paintExitSign(ctx, 256, 128)],
      ['rowLettersAtlas', 512, 64, (ctx) => paintRowLettersAtlas(ctx, '#e8e2d4', 512, 64)],
      [
        'antechamberWallDecal',
        512,
        512,
        (ctx) =>
          paintAntechamberWallDecal(ctx, 5.4, HALL.antechamberHeight, outerOpenW, outerOpenH, 512),
      ],
      ['screenPerforation', 512, 512, (ctx) => paintScreenPerforation(ctx, 512)],
      ['fabricBump', 512, 512, (ctx) => paintFabricBump(ctx, 512)],
      ['acousticFabricNormal', 512, 512, (ctx) => paintAcousticFabricNormal(ctx, 512)],
      ['carpetNormal', 512, 512, (ctx) => paintCarpetNormal(ctx, 512)],
      ['carpet', 1024, 1024, (ctx) => paintCarpetAlbedo(ctx, 1024)],
    ];

    const transferables: Transferable[] = [];
    for (const [key, w, h, painter] of texSpecs) {
      const bitmap = await renderOffscreenBitmap(w, h, painter);
      textures[key] = bitmap;
      transferables.push(bitmap);
      bump();
    }

    const geometries = {
      chairStandard: serializeGeometry(createChairGeometry('standard'), transferables),
      screenCurved: serializeGeometry(
        createCurvedScreenGeometry(
          HALL_DERIVED.screenWidth,
          HALL_DERIVED.screenHeight,
          HALL_DERIVED.screenCurveDepth,
          96,
          24,
        ),
        transferables,
      ),
      screenBorder: serializeGeometry(
        createCurvedMaskingBorderGeometry(HALL_DERIVED.screenBorderWidth, 0.08, 0.04),
        transferables,
      ),
      screenStage: serializeGeometry(
        createCurvedStagePlatformGeometry(
          HALL_DERIVED.screenStageWidth,
          0.22,
          0.62,
          HALL.frontWallZ,
          0.03,
          64,
        ),
        transferables,
      ),
      screenStageStrip: serializeGeometry(
        createCurvedStageStripGeometry(
          HALL_DERIVED.screenStageWidth - 0.16,
          0.22 - 0.045,
          0.626,
          0.01,
          64,
        ),
        transferables,
      ),
      rowLetters: serializeGeometry(
        createRowLettersGeometry(
          -(HALL.seatBlockWidth / 2) - 0.55,
          HALL.seatBlockWidth / 2 + 0.55,
          HALL.seatBlockWidth / 2 + HALL_DERIVED.rowJOverhangRight + 0.55,
        ),
        transferables,
      ),
    } satisfies Record<SceneGeometryKey, SerializedGeometryData>;
    done = total;
    workerScope.postMessage({ type: 'progress', done, total });

    workerScope.postMessage(
      {
        type: 'complete',
        textures,
        geometries,
      },
      transferables,
    );
  } catch (err) {
    workerScope.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
  }
};

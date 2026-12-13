import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HALL, HALL_DERIVED } from '@/config/hall.config';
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
} from './proceduralTexturePainters';

function buildCanvasTexture(
  width: number,
  height: number,
  painter: (ctx: AnyCanvas2DContext) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    painter(ctx);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const texture = buildCanvasTexture(128, 128, (ctx) => paintContactShadow(ctx, 128));
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createLinearAoTexture(): THREE.CanvasTexture {
  const texture = buildCanvasTexture(64, 64, (ctx) => paintLinearAo(ctx, 64));
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createSoftRadialSpillTexture(): THREE.CanvasTexture {
  const texture = buildCanvasTexture(256, 256, (ctx) => paintSoftRadialSpill(ctx, 256));
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createScreenPerforationTexture(): THREE.CanvasTexture {
  const texture = buildCanvasTexture(512, 512, (ctx) =>
    paintScreenPerforation(ctx, 512),
  );
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(
    36 * HALL_DERIVED.screenScale,
    15 * HALL_DERIVED.screenScale,
  );
  return texture;
}

export function createFabricBumpTexture(): THREE.CanvasTexture {
  const texture = buildCanvasTexture(512, 512, (ctx) => paintFabricBump(ctx, 512));
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 4);
  return texture;
}

export function createAcousticFabricNormalTexture(): THREE.CanvasTexture {
  const texture = buildCanvasTexture(512, 512, (ctx) =>
    paintAcousticFabricNormal(ctx, 512),
  );
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  return texture;
}

export function createCarpetTexture(): THREE.CanvasTexture {
  const texture = buildCanvasTexture(1024, 1024, (ctx) =>
    paintCarpetAlbedo(ctx, 1024),
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(7, 9);
  return texture;
}

export function createCarpetNormalTexture(): THREE.CanvasTexture {
  const texture = buildCanvasTexture(512, 512, (ctx) => paintCarpetNormal(ctx, 512));
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(14, 18);
  return texture;
}

export function createVerticalGradientBoxGeometry(
  width: number,
  height: number,
  depth: number,
  bottomFactor: number = 0.78,
  topFactor: number = 1.08,
): THREE.BufferGeometry {
  const geom = new THREE.BoxGeometry(width, height, depth);
  const pos = geom.attributes.position;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const halfH = Math.max(0.001, height / 2);

  for (let i = 0; i < count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) + halfH) / (2 * halfH), 0, 1);
    const shade = THREE.MathUtils.lerp(bottomFactor, topFactor, t);
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geom;
}

export function createSelectionRingTexture(): THREE.CanvasTexture {
  const texture = buildCanvasTexture(64, 64, (ctx) => paintSelectionRing(ctx, 64));
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createRowLettersAtlasTexture(
  glowHex: string = '#e8e2d4',
): THREE.CanvasTexture {
  const texture = buildCanvasTexture(512, 64, (ctx) =>
    paintRowLettersAtlas(ctx, glowHex, 512, 64),
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createRowLettersGeometry(
  leftAnchorX: number,
  rightAnchorX: number,
  rowJRightAnchorX: number = rightAnchorX,
): THREE.BufferGeometry {
  const quads: THREE.BufferGeometry[] = [];
  const totalRows = HALL.rows.length;

  HALL.rows.forEach((row, rowIndex) => {
    const u0 = rowIndex / totalRows;
    const u1 = (rowIndex + 1) / totalRows;
    const rightX = row === 'J' ? rowJRightAnchorX : rightAnchorX;

    const riserFrontZ =
      HALL.frontRowZ + rowIndex * HALL.rowPitchZ - HALL.rowPitchZ * 0.52 - 0.014;
    const yPos =
      rowIndex === 0
        ? 0.13
        : rowIndex * HALL.riserRise - HALL.riserRise * 0.48;

    for (const xPos of [leftAnchorX, rightX]) {
      const plane = new THREE.PlaneGeometry(0.18, 0.18);
      const uv = plane.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i);
        uv.setX(i, u0 + u * (u1 - u0));
      }
      uv.needsUpdate = true;
      plane.rotateY(Math.PI);
      if (rowIndex === 0) {
        plane.rotateX(0.35);
      }
      plane.translate(xPos, yPos, riserFrontZ);
      quads.push(plane);
    }
  });

  const merged = mergeGeometries(quads, false);
  for (const quad of quads) {
    quad.dispose();
  }
  if (!merged) {
    throw new Error('Failed to merge row letter quads');
  }
  return merged;
}

export function createExitSignTexture(): THREE.CanvasTexture {
  const texture = buildCanvasTexture(256, 128, (ctx) => paintExitSign(ctx, 256, 128));
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createAntechamberWallDecalTexture(
  planeW: number,
  planeH: number,
  doorW: number,
  doorH: number,
): THREE.CanvasTexture {
  const texture = buildCanvasTexture(512, 512, (ctx) =>
    paintAntechamberWallDecal(ctx, planeW, planeH, doorW, doorH, 512),
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

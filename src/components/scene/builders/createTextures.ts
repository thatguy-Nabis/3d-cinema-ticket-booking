import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HALL, HALL_DERIVED } from '@/config/hall.config';

/**
 * 128x128 soft radial contact-shadow texture placed under each chair.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    grad.addColorStop(0.5, 'rgba(0, 0, 0, 0.24)');
    grad.addColorStop(0.82, 'rgba(0, 0, 0, 0.06)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * 64x64 linear ambient-occlusion gradient strip for riser bases and wall corners.
 * Dense at v = 0 (y = height on canvas) and fades cleanly to 0 at v = 1 (y = 0).
 */
export function createLinearAoTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const grad = ctx.createLinearGradient(0, size, 0, 0);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
    grad.addColorStop(0.45, 'rgba(0, 0, 0, 0.16)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * 256x256 pure white radial falloff texture reaching 0 before the quad border
 * so additive screen spill, ceiling bounce, and EXIT glow have zero visible edges.
 */
export function createSoftRadialSpillTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const half = size / 2;

    for (let y = 0; y < size; y++) {
      const dy = (y - half + 0.5) / half;
      for (let x = 0; x < size; x++) {
        const dx = (x - half + 0.5) / half;
        const r = Math.hypot(dx, dy);
        const norm = THREE.MathUtils.clamp(1 - r / 0.94, 0, 1);
        const alpha = Math.pow(norm, 2.4);
        const idx = (y * size + x) * 4;
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
        data[idx + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * 512x512 tileable acoustic perforated screen micro-dot pattern (linear multiplier).
 * Subtle enough to avoid moiré at MAP distance while giving real texture in POV.
 */
export function createScreenPerforationTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const pitch = 16;

    for (let y = 0; y < size; y++) {
      const row = Math.floor(y / pitch);
      const yCell = ((y % pitch) / pitch) - 0.5;
      const stagger = row % 2 === 0 ? 0 : pitch * 0.5;
      for (let x = 0; x < size; x++) {
        const sx = (x + stagger) % pitch;
        const xCell = (sx / pitch) - 0.5;
        const dist = Math.hypot(xCell, yCell);
        const hole = dist < 0.24 ? 1 - THREE.MathUtils.smoothstep(dist, 0.08, 0.24) : 0;
        const val = Math.round(255 - hole * 36);
        const idx = (y * size + x) * 4;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(
    36 * HALL_DERIVED.screenScale,
    15 * HALL_DERIVED.screenScale,
  );
  texture.needsUpdate = true;
  return texture;
}

/**
 * 512x512 woven cinema upholstery / leather micro-grain bump texture.
 */
export function createFabricBumpTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      const warpPhase = Math.floor(y / 4) % 2;
      for (let x = 0; x < size; x++) {
        const weftPhase = Math.floor(x / 4) % 2;
        const weave = (warpPhase ^ weftPhase) === 0 ? 18 : -18;
        const threadRibbon =
          (Math.sin((x / 4) * Math.PI) + Math.sin((y / 4) * Math.PI)) * 9;
        const h = ((x * 73856093) ^ (y * 19349663)) >>> 0;
        const grain = ((h % 33) - 16) * 0.9;
        const val = Math.max(
          30,
          Math.min(225, Math.round(128 + weave + threadRibbon + grain)),
        );
        const idx = (y * size + x) * 4;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 4);
  texture.needsUpdate = true;
  return texture;
}

/**
 * 512x512 acoustic fabric normal map for wall panels, front screen wall, and
 * matte velvet masking border. Linear color space.
 */
export function createAcousticFabricNormalTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;

    const weaveAt = (x: number, y: number) => {
      const wx = Math.sin((x / 4) * Math.PI) * 0.35;
      const wy = Math.sin((y / 4) * Math.PI) * 0.35;
      const h = (((x & 511) * 2654435761) ^ ((y & 511) * 2246822519)) >>> 0;
      const grain = ((h % 15) - 7) * 0.035;
      return wx + wy + grain;
    };

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = weaveAt(x + 1, y) - weaveAt(x - 1, y);
        const dy = weaveAt(x, y + 1) - weaveAt(x, y - 1);
        const nx = -dx * 0.9;
        const ny = -dy * 0.9;
        const nz = 1.0;
        const invLen = 1 / Math.hypot(nx, ny, nz);

        const idx = (y * size + x) * 4;
        data[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
        data[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
        data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  texture.needsUpdate = true;
  return texture;
}

/**
 * 1024x1024 dark neutral charcoal auditorium carpet (#141213 base / #1b1819 pattern)
 * with repeating geometric motif, tuft noise, and subtle aisle wear.
 */
export function createCarpetTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const cell = 64;

    for (let y = 0; y < size; y++) {
      const cy = (y % cell) / cell - 0.5;
      const uBand = Math.sin((y / size) * Math.PI * 2) * 0.5 + 0.5;
      for (let x = 0; x < size; x++) {
        const cx = (x % cell) / cell - 0.5;
        const manhattan = Math.abs(cx) + Math.abs(cy);
        const inDiamond = manhattan > 0.36 && manhattan < 0.48;
        const innerDot = manhattan < 0.1;

        const h = ((x * 374761393) ^ (y * 668265263)) >>> 0;
        const tuft = ((h & 15) - 7) * 0.65;
        const laneWear = Math.sin((x / size) * Math.PI) * 3.0 + uBand * 1.4;

        // Neutral #141213 (20, 18, 19) -> #1b1819 (27, 24, 25)
        let r = 20;
        let g = 18;
        let b = 19;
        if (inDiamond) {
          r = 28;
          g = 25;
          b = 26;
        } else if (innerDot) {
          r = 24;
          g = 22;
          b = 23;
        }

        const idx = (y * size + x) * 4;
        data[idx] = Math.max(8, Math.min(255, Math.round(r + tuft + laneWear)));
        data[idx + 1] = Math.max(8, Math.min(255, Math.round(g + tuft + laneWear)));
        data[idx + 2] = Math.max(8, Math.min(255, Math.round(b + tuft + laneWear)));
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(7, 9);
  texture.needsUpdate = true;
  return texture;
}

/**
 * 512x512 procedural tangent-space normal map matching carpet tuft & geometric weave.
 * Linear color space (no SRGBColorSpace).
 */
export function createCarpetNormalTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const heightAt = (x: number, y: number) => {
      const gx = (x & 3) / 4;
      const gy = (y & 3) / 4;
      const weave = Math.sin(gx * Math.PI * 2) * 0.25 + Math.sin(gy * Math.PI * 2) * 0.25;
      const cellX = (x % 32) / 32 - 0.5;
      const cellY = (y % 32) / 32 - 0.5;
      const diamond =
        Math.exp(-Math.pow((Math.abs(cellX) + Math.abs(cellY) - 0.42) * 14, 2)) * 0.45;
      const h = (((x & 511) * 73856093) ^ ((y & 511) * 19349663)) >>> 0;
      const noise = ((h % 19) - 9) * 0.03;
      return weave + diamond + noise;
    };

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = heightAt(x + 1, y) - heightAt(x - 1, y);
        const dy = heightAt(x, y + 1) - heightAt(x, y - 1);
        const nx = -dx * 1.4;
        const ny = -dy * 1.4;
        const nz = 1.0;
        const invLen = 1 / Math.hypot(nx, ny, nz);

        const idx = (y * size + x) * 4;
        data[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
        data[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
        data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(14, 18);
  texture.needsUpdate = true;
  return texture;
}

/**
 * BoxGeometry baked with a vertical vertex-color brightness gradient
 * (darker at floor, lighter toward top).
 */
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

/**
 * 64x64 hollow soft yellow selection ring decal under selected seats.
 */
export function createSelectionRingTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(
      half,
      half,
      size * 0.24,
      half,
      half,
      half,
    );
    grad.addColorStop(0, 'rgba(245, 230, 66, 0)');
    grad.addColorStop(0.45, 'rgba(245, 230, 66, 0.72)');
    grad.addColorStop(0.72, 'rgba(245, 230, 66, 0.24)');
    grad.addColorStop(1, 'rgba(245, 230, 66, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * 512x64 emissive atlas containing row letters A..J in 10 equal slots.
 * Warm neutral off-white (#e8e2d4).
 */
export function createRowLettersAtlasTexture(
  glowHex: string = '#e8e2d4',
): THREE.CanvasTexture {
  const width = 512;
  const height = 64;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, width, height);
    const cellWidth = width / HALL.rows.length;
    ctx.font = '700 36px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = glowHex;
    ctx.shadowBlur = 3;
    ctx.fillStyle = '#e8e2d4';

    HALL.rows.forEach((row, index) => {
      ctx.fillText(row, (index + 0.5) * cellWidth, height / 2 + 1);
    });
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Builds one merged BufferGeometry for all 20 riser row-letter markers (A..J on both ends).
 * Faces -z (toward the front of the hall / seat-facing MAP view) on the riser step fronts.
 */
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

/**
 * 256x128 cinema green EXIT sign texture (#22c55e) for the back-wall doorway.
 */
export function createExitSignTexture(): THREE.CanvasTexture {
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#06130b';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, width - 16, height - 16);

    ctx.font = '800 62px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#22c55e';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#4ade80';
    ctx.fillText('EXIT', width / 2, height / 2 + 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

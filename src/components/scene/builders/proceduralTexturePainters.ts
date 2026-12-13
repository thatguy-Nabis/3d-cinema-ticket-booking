import { HALL } from '@/config/hall.config';

export type AnyCanvas2DContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(x: number, min: number, max: number): number {
  if (x <= min) return 0;
  if (x >= max) return 1;
  const t = (x - min) / (max - min);
  return t * t * (3 - 2 * t);
}

export function paintContactShadow(ctx: AnyCanvas2DContext, size = 128): void {
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  grad.addColorStop(0.5, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(0.82, 'rgba(0, 0, 0, 0.06)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
}

export function paintLinearAo(ctx: AnyCanvas2DContext, size = 64): void {
  const grad = ctx.createLinearGradient(0, size, 0, 0);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
  grad.addColorStop(0.45, 'rgba(0, 0, 0, 0.16)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
}

export function paintSoftRadialSpill(ctx: AnyCanvas2DContext, size = 256): void {
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = size / 2;

  for (let y = 0; y < size; y++) {
    const dy = (y - half + 0.5) / half;
    for (let x = 0; x < size; x++) {
      const dx = (x - half + 0.5) / half;
      const r = Math.hypot(dx, dy);
      const norm = clamp(1 - r / 0.94, 0, 1);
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

export function paintScreenPerforation(ctx: AnyCanvas2DContext, size = 512): void {
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const pitch = 16;

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / pitch);
    const yCell = (y % pitch) / pitch - 0.5;
    const stagger = row % 2 === 0 ? 0 : pitch * 0.5;
    for (let x = 0; x < size; x++) {
      const sx = (x + stagger) % pitch;
      const xCell = sx / pitch - 0.5;
      const dist = Math.hypot(xCell, yCell);
      const hole = dist < 0.24 ? 1 - smoothstep(dist, 0.08, 0.24) : 0;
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

export function paintFabricBump(ctx: AnyCanvas2DContext, size = 512): void {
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

export function paintAcousticFabricNormal(ctx: AnyCanvas2DContext, size = 512): void {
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

export function paintCarpetAlbedo(ctx: AnyCanvas2DContext, size = 1024): void {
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

export function paintCarpetNormal(ctx: AnyCanvas2DContext, size = 512): void {
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const heightAt = (x: number, y: number) => {
    const gx = (x & 3) / 4;
    const gy = (y & 3) / 4;
    const weave =
      Math.sin(gx * Math.PI * 2) * 0.25 + Math.sin(gy * Math.PI * 2) * 0.25;
    const cellX = (x % 32) / 32 - 0.5;
    const cellY = (y % 32) / 32 - 0.5;
    const diamond =
      Math.exp(-Math.pow((Math.abs(cellX) + Math.abs(cellY) - 0.42) * 14, 2)) *
      0.45;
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

export function paintSelectionRing(ctx: AnyCanvas2DContext, size = 64): void {
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, size * 0.24, half, half, half);
  grad.addColorStop(0, 'rgba(245, 230, 66, 0)');
  grad.addColorStop(0.45, 'rgba(245, 230, 66, 0.72)');
  grad.addColorStop(0.72, 'rgba(245, 230, 66, 0.24)');
  grad.addColorStop(1, 'rgba(245, 230, 66, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
}

export function paintRowLettersAtlas(
  ctx: AnyCanvas2DContext,
  glowHex = '#e8e2d4',
  width = 512,
  height = 64,
): void {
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

export function paintExitSign(
  ctx: AnyCanvas2DContext,
  width = 256,
  height = 128,
): void {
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

export function paintAntechamberWallDecal(
  ctx: AnyCanvas2DContext,
  planeW: number,
  planeH: number,
  doorW: number,
  doorH: number,
  size = 512,
): void {
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;
  const grad = ctx.createRadialGradient(cx, cy, size * 0.08, cx, cy, size * 0.5);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(242, 242, 240, 0.58)');
  grad.addColorStop(0.7, 'rgba(220, 220, 224, 0.16)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const holeW = (doorW / planeW) * size;
  const holeH = (doorH / planeH) * size;
  const holeX = (size - holeW) / 2;
  const holeBottomUV = 0.01 / planeH;
  const holeY = size * (1 - holeBottomUV) - holeH;
  ctx.clearRect(holeX, holeY, holeW, holeH);
}

import { INTRO } from '@/config/intro.config';
import type { QualityTier } from '@/store/useBookingStore';
import type { DoorScreenRect } from './doorScreenRectStore';
import {
  buildTapePath,
  samplePathAtArcLength,
  type ReelConfig,
  type ReelTimelineState,
} from './reelTimeline';
import { mulberry32 } from './rng';

export type DustParticle = {
  xFrac: number;
  yFrac: number;
  radiusPx: number;
  vxFrac: number;
  vyFrac: number;
  alpha: number;
};

export type ReelAssets = {
  grainCanvas: HTMLCanvasElement;
  grainPattern: CanvasPattern | null;
  bgCanvas: HTMLCanvasElement;
  bgAspectKey: string;
  reelAlbedoCanvas: HTMLCanvasElement;
  reelScratchCanvas: HTMLCanvasElement;
  dustParticles: DustParticle[];
  disposed: boolean;
};

function makeOffscreenCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function buildGrainTile(): HTMLCanvasElement {
  const size = 256;
  const canvas = makeOffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;
  const rand = mulberry32(7331);
  const count = size * size;
  const vals = new Int16Array(count);
  let sum = 0;

  for (let i = 0; i < count; i++) {
    const v = Math.round((rand() - 0.5) * 68);
    vals[i] = v;
    sum += v;
  }

  // Exact zero-mean correction so overlay blending never shifts global luminance
  const meanShift = Math.round(sum / count);
  for (let i = 0; i < count; i++) {
    const g = Math.max(0, Math.min(255, 128 + vals[i] - meanShift));
    const idx = i * 4;
    data[idx] = g;
    data[idx + 1] = g;
    data[idx + 2] = g;
    data[idx + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

export function buildStaticBackground(
  viewportWidth: number,
  viewportHeight: number,
): HTMLCanvasElement {
  const maxW = 1280;
  const scale = Math.min(1, maxW / Math.max(1, viewportWidth));
  const w = Math.max(320, Math.round(viewportWidth * scale));
  const h = Math.max(180, Math.round(viewportHeight * scale));
  const canvas = makeOffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return canvas;

  // Base dark warm brown-black (#0d0a08 -> #050403 edges)
  const edgeGrad = ctx.createLinearGradient(0, 0, w, h);
  edgeGrad.addColorStop(0, '#070605');
  edgeGrad.addColorStop(0.5, '#0d0a08');
  edgeGrad.addColorStop(1, '#050403');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle cool-navy painterly tint at top-left (#0f1a24 @ ~25%)
  const navyGrad = ctx.createRadialGradient(
    w * 0.14,
    h * 0.12,
    w * 0.02,
    w * 0.14,
    h * 0.12,
    w * 0.58,
  );
  navyGrad.addColorStop(0, 'rgba(15, 26, 36, 0.25)');
  navyGrad.addColorStop(0.6, 'rgba(15, 26, 36, 0.09)');
  navyGrad.addColorStop(1, 'rgba(15, 26, 36, 0)');
  ctx.fillStyle = navyGrad;
  ctx.fillRect(0, 0, w, h);

  // Warm center-table painterly glow (#1c140d)
  const centerGlow = ctx.createRadialGradient(
    w * 0.45,
    h * 0.54,
    w * 0.03,
    w * 0.45,
    h * 0.54,
    w * 0.58,
  );
  centerGlow.addColorStop(0, '#1c140d');
  centerGlow.addColorStop(0.45, 'rgba(28, 20, 13, 0.55)');
  centerGlow.addColorStop(1, 'rgba(13, 10, 8, 0)');
  ctx.fillStyle = centerGlow;
  ctx.fillRect(0, 0, w, h);

  // Faint warm haze gradient rising from the right edge (static)
  const rightHaze = ctx.createRadialGradient(
    w * 0.96,
    h * 0.52,
    h * 0.04,
    w * 0.86,
    h * 0.54,
    w * 0.5,
  );
  rightHaze.addColorStop(0, 'rgba(128, 86, 44, 0.16)');
  rightHaze.addColorStop(0.55, 'rgba(78, 52, 26, 0.07)');
  rightHaze.addColorStop(1, 'rgba(40, 26, 14, 0)');
  ctx.fillStyle = rightHaze;
  ctx.fillRect(0, 0, w, h);

  // Subtle seeded oil-paint brushstroke variation (static)
  const rand = mulberry32(3109);
  for (let i = 0; i < 420; i++) {
    const bx = rand() * w;
    const by = rand() * h;
    const bw = 20 + rand() * 85;
    const bh = 3 + rand() * 14;
    const warm = rand() > 0.45;
    ctx.fillStyle = warm
      ? `rgba(42, 29, 17, ${(0.015 + rand() * 0.03).toFixed(3)})`
      : `rgba(8, 8, 10, ${(0.02 + rand() * 0.04).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(bx, by, bw, bh, (rand() - 0.5) * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft black vignette (55% at corners)
  const vig = ctx.createRadialGradient(
    w * 0.48,
    h * 0.5,
    w * 0.24,
    w * 0.5,
    h * 0.5,
    Math.hypot(w, h) * 0.56,
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(0.68, 'rgba(0, 0, 0, 0.22)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  return canvas;
}

/**
 * Draws a single rotationally symmetric sector cutout path centered at (0,0).
 */
function traceRoundedAnnularSector(
  ctx: CanvasRenderingContext2D,
  rInner: number,
  rOuter: number,
  aStart: number,
  aEnd: number,
  cornerR: number,
): void {
  const cMid = 0.5 * (aStart + aEnd);
  const daInner = cornerR / rInner;
  const daOuter = cornerR / rOuter;

  const a0Out = aStart + daOuter;
  const a1Out = aEnd - daOuter;
  const a0In = aStart + daInner;
  const a1In = aEnd - daInner;

  const xStartOut = Math.cos(aStart) * (rOuter - cornerR);
  const yStartOut = Math.sin(aStart) * (rOuter - cornerR);
  const xStartOutArc = Math.cos(a0Out) * rOuter;
  const yStartOutArc = Math.sin(a0Out) * rOuter;

  const xEndOut = Math.cos(aEnd) * (rOuter - cornerR);
  const yEndOut = Math.sin(aEnd) * (rOuter - cornerR);

  const xEndIn = Math.cos(aEnd) * (rInner + cornerR);
  const yEndIn = Math.sin(aEnd) * (rInner + cornerR);
  const xEndInArc = Math.cos(a1In) * rInner;
  const yEndInArc = Math.sin(a1In) * rInner;

  const xStartIn = Math.cos(aStart) * (rInner + cornerR);
  const yStartIn = Math.sin(aStart) * (rInner + cornerR);

  ctx.beginPath();
  ctx.moveTo(xStartOut, yStartOut);
  ctx.quadraticCurveTo(
    Math.cos(aStart) * rOuter,
    Math.sin(aStart) * rOuter,
    xStartOutArc,
    yStartOutArc,
  );
  if (a1Out > a0Out) {
    ctx.arc(0, 0, rOuter, a0Out, a1Out, false);
  } else {
    ctx.lineTo(Math.cos(cMid) * rOuter, Math.sin(cMid) * rOuter);
  }
  ctx.quadraticCurveTo(
    Math.cos(aEnd) * rOuter,
    Math.sin(aEnd) * rOuter,
    xEndOut,
    yEndOut,
  );
  ctx.lineTo(xEndIn, yEndIn);
  ctx.quadraticCurveTo(
    Math.cos(aEnd) * rInner,
    Math.sin(aEnd) * rInner,
    xEndInArc,
    yEndInArc,
  );
  if (a1In > a0In) {
    ctx.arc(0, 0, rInner, a1In, a0In, true);
  } else {
    ctx.lineTo(Math.cos(cMid) * rInner, Math.sin(cMid) * rInner);
  }
  ctx.quadraticCurveTo(
    Math.cos(aStart) * rInner,
    Math.sin(aStart) * rInner,
    xStartIn,
    yStartIn,
  );
  ctx.closePath();
}

/**
 * Pre-renders the 1024x1024 aged-brass reel sprite with strictly rotationally symmetric albedo.
 * Directional lighting is applied dynamically in world space via `source-atop` so it never rotates.
 */
export function buildReelAlbedoSprite(): HTMLCanvasElement {
  const size = 1024;
  const canvas = makeOffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const cx = size * 0.5;
  const cy = size * 0.5;
  const R = size * 0.48; // Leave tiny AA bleed margin inside 1024x1024

  ctx.save();
  ctx.translate(cx, cy);

  // Base aged brass disc
  const brassGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
  brassGrad.addColorStop(0, '#5d4d27');
  brassGrad.addColorStop(0.24, '#7d6936');
  brassGrad.addColorStop(0.28, '#4a3d1f');
  brassGrad.addColorStop(0.32, '#9c8243');
  brassGrad.addColorStop(0.62, '#b89a54');
  brassGrad.addColorStop(0.86, '#7a6532');
  brassGrad.addColorStop(0.93, '#a88c4a');
  brassGrad.addColorStop(0.97, '#d6bd7a');
  brassGrad.addColorStop(1, '#4a3d1f');

  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.fillStyle = brassGrad;
  ctx.fill();

  // Subtle concentric lathe wear rings + patina texture (rotationally balanced)
  const rand = mulberry32(4219);
  for (let i = 0; i < 65; i++) {
    const rr = (0.12 + rand() * 0.87) * R;
    ctx.beginPath();
    ctx.arc(0, 0, rr, 0, Math.PI * 2);
    ctx.strokeStyle =
      rand() > 0.5
        ? `rgba(214, 189, 122, ${(0.03 + rand() * 0.06).toFixed(3)})`
        : `rgba(45, 34, 16, ${(0.04 + rand() * 0.08).toFixed(3)})`;
    ctx.lineWidth = 0.8 + rand() * 2.2;
    ctx.stroke();
  }

  // Green-copper patina & tarnish speckles in crevices (#4f6b52 ~6% alpha)
  for (let i = 0; i < 420; i++) {
    const a = rand() * Math.PI * 2;
    const rad = (0.16 + Math.pow(rand(), 0.7) * 0.8) * R;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    const pr = 2 + rand() * 9;
    ctx.fillStyle =
      rand() > 0.35
        ? `rgba(79, 107, 82, ${(0.04 + rand() * 0.05).toFixed(3)})`
        : `rgba(54, 42, 20, ${(0.06 + rand() * 0.08).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Punch 6 rounded sector cutouts (r = 0.30..0.86, 42 deg each, 18 deg spokes)
  const sectorStep = (Math.PI * 2) / 6; // 60 deg
  const cutoutSpan = (42 * Math.PI) / 180;
  const rCutIn = 0.3 * R;
  const rCutOut = 0.86 * R;
  const cornerR = 0.058 * R;

  for (let s = 0; s < 6; s++) {
    const centerA = s * sectorStep;
    const aStart = centerA - cutoutSpan * 0.5;
    const aEnd = centerA + cutoutSpan * 0.5;

    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    traceRoundedAnnularSector(ctx, rCutIn, rCutOut, aStart, aEnd, cornerR);
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.restore();

    // Inner bevel + worn bright edge around each cutout
    traceRoundedAnnularSector(
      ctx,
      rCutIn - 1.5,
      rCutOut + 1.5,
      aStart - 0.004,
      aEnd + 0.004,
      cornerR,
    );
    ctx.strokeStyle = 'rgba(214, 189, 122, 0.52)';
    ctx.lineWidth = 3;
    ctx.stroke();

    traceRoundedAnnularSector(ctx, rCutIn, rCutOut, aStart, aEnd, cornerR);
    ctx.strokeStyle = 'rgba(42, 31, 14, 0.72)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Outer rolled-lip ring detail (r = 0.93..1.0)
  ctx.beginPath();
  ctx.arc(0, 0, 0.93 * R, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(42, 31, 14, 0.72)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 0.965 * R, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(214, 189, 122, 0.45)';
  ctx.lineWidth = 5;
  ctx.stroke();

  // Hub outer collar & raised ring (r = 0.28)
  ctx.beginPath();
  ctx.arc(0, 0, 0.28 * R, 0, Math.PI * 2);
  ctx.fillStyle = '#6b5a2e';
  ctx.fill();
  ctx.strokeStyle = '#2d2210';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 0.235 * R, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(214, 189, 122, 0.5)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Ring of 8 small holes at r = 0.19 (radius 0.018)
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  for (let hIdx = 0; hIdx < 8; hIdx++) {
    const a = (hIdx * Math.PI * 2) / 8;
    ctx.beginPath();
    ctx.arc(
      Math.cos(a) * 0.19 * R,
      Math.sin(a) * 0.19 * R,
      0.018 * R,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  // Center spindle bore
  ctx.beginPath();
  ctx.arc(0, 0, 0.024 * R, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Rim highlight around those 8 hub holes
  for (let hIdx = 0; hIdx < 8; hIdx++) {
    const a = (hIdx * Math.PI * 2) / 8;
    ctx.beginPath();
    ctx.arc(
      Math.cos(a) * 0.19 * R,
      Math.sin(a) * 0.19 * R,
      0.018 * R,
      0,
      Math.PI * 2,
    );
    ctx.strokeStyle = 'rgba(42, 31, 14, 0.75)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Three small hub bolts at r = 0.26
  for (let bIdx = 0; bIdx < 3; bIdx++) {
    const a = (bIdx * Math.PI * 2) / 3 + Math.PI / 6;
    const bx = Math.cos(a) * 0.258 * R;
    const by = Math.sin(a) * 0.258 * R;
    ctx.beginPath();
    ctx.arc(bx, by, 0.014 * R, 0, Math.PI * 2);
    ctx.fillStyle = '#b89a54';
    ctx.fill();
    ctx.strokeStyle = '#2d2210';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Central spindle boss (r = 0.06)
  const bossGrad = ctx.createRadialGradient(0, 0, 0.024 * R, 0, 0, 0.062 * R);
  bossGrad.addColorStop(0, '#967c3f');
  bossGrad.addColorStop(0.65, '#d6bd7a');
  bossGrad.addColorStop(1, '#4a3d1f');
  ctx.beginPath();
  ctx.arc(0, 0, 0.06 * R, 0, Math.PI * 2);
  ctx.fillStyle = bossGrad;
  ctx.fill();
  ctx.strokeStyle = '#2b200e';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.restore();
  return canvas;
}

export function buildDustParticles(): DustParticle[] {
  const rand = mulberry32(9901);
  const particles: DustParticle[] = [];
  for (let i = 0; i < 20; i++) {
    particles.push({
      xFrac: 0.56 + rand() * 0.42,
      yFrac: 0.14 + rand() * 0.72,
      radiusPx: 0.9 + rand() * 1.6,
      vxFrac: (rand() - 0.5) * 0.008,
      vyFrac: -0.004 - rand() * 0.008,
      alpha: 0.16 + rand() * 0.22,
    });
  }
  return particles;
}

export function createReelAssets(
  viewportWidth: number,
  viewportHeight: number,
): ReelAssets {
  const grainCanvas = buildGrainTile();
  const bgCanvas = buildStaticBackground(viewportWidth, viewportHeight);
  const reelAlbedoCanvas = buildReelAlbedoSprite();
  const reelScratchCanvas = makeOffscreenCanvas(640, 640);
  const dustParticles = buildDustParticles();

  return {
    grainCanvas,
    grainPattern: null,
    bgCanvas,
    bgAspectKey: `${Math.round(viewportWidth)}x${Math.round(viewportHeight)}`,
    reelAlbedoCanvas,
    reelScratchCanvas,
    dustParticles,
    disposed: false,
  };
}

export function disposeReelAssets(assets: ReelAssets | null): void {
  if (!assets || assets.disposed) return;
  assets.disposed = true;
  assets.grainPattern = null;
  for (const canvas of [
    assets.grainCanvas,
    assets.bgCanvas,
    assets.reelAlbedoCanvas,
    assets.reelScratchCanvas,
  ]) {
    canvas.width = 0;
    canvas.height = 0;
  }
  assets.dustParticles.length = 0;
}

/**
 * Draws the resolution-independent vector door composition inside a frame window.
 * Uses full 3D-projected coordinates (`doorRect`) mapped into the centered viewport-aspect
 * sub-rect (`vw x vh`) so the final full-screen hold aligns pixel-for-pixel with the 3D scene.
 */
export function drawDoorPicture(
  ctx: CanvasRenderingContext2D,
  picX: number,
  picY: number,
  picW: number,
  picH: number,
  doorRect: DoorScreenRect,
  viewportAspect: number,
  tintAlpha: number,
): void {
  const vh = Math.min(picW / Math.max(0.2, viewportAspect), picH);
  const vw = vh * viewportAspect;
  const vx = picX + (picW - vw) * 0.5;
  const vy = picY + (picH - vh) * 0.5;

  const mapX = (nx: number) => vx + nx * vw;
  const mapY = (ny: number) => vy + ny * vh;

  const dx = mapX(doorRect.left);
  const dy = mapY(doorRect.top);
  const dw = Math.max(2, (doorRect.right - doorRect.left) * vw);
  const dh = Math.max(2, (doorRect.bottom - doorRect.top) * vh);
  const floorY = mapY(doorRect.floorY);

  // 1. Charcoal wall (#0e0e10 base + upper-centered elliptical radial glow matching Vestibule)
  ctx.fillStyle = '#0e0e10';
  ctx.fillRect(picX, picY, picW, picH);

  const gx = mapX(doorRect.wallGlow.cx);
  const gy = mapY(doorRect.wallGlow.cy);
  const grx = Math.max(4, doorRect.wallGlow.rx * vw);
  const gry = Math.max(4, doorRect.wallGlow.ry * vh);

  ctx.save();
  ctx.translate(gx, gy);
  ctx.scale(1, gry / grx);
  const wallGlow = ctx.createRadialGradient(0, 0, grx * 0.08, 0, 0, grx * 1.08);
  wallGlow.addColorStop(0, '#78787c');
  wallGlow.addColorStop(0.32, '#535357');
  wallGlow.addColorStop(0.66, '#232326');
  wallGlow.addColorStop(1, '#0e0e10');
  ctx.fillStyle = wallGlow;
  ctx.beginPath();
  ctx.arc(0, 0, grx * 1.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 2. Dark carpet floor strip below the projected wall-floor horizon
  const floorH = Math.max(0, picY + picH - floorY);
  if (floorH > 0.2) {
    const floorGrad = ctx.createLinearGradient(0, floorY, 0, picY + picH);
    floorGrad.addColorStop(0, '#121011');
    floorGrad.addColorStop(0.4, '#131112');
    floorGrad.addColorStop(1, '#0a090a');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(picX, floorY, picW, floorH);
  }

  // 3. Outer thin black steel casing frame (exact projected outer bounds)
  ctx.fillStyle = '#09090b';
  ctx.fillRect(dx, dy, dw, dh);
  ctx.strokeStyle = 'rgba(54, 54, 58, 0.45)';
  ctx.lineWidth = Math.max(0.5, dw * 0.003);
  ctx.strokeRect(dx, dy, dw, dh);

  // Reveal gap inside frame
  const ax = mapX(doorRect.innerAperture.left);
  const ay = mapY(doorRect.innerAperture.top);
  const aw = Math.max(1.5, (doorRect.innerAperture.right - doorRect.innerAperture.left) * vw);
  const ah = Math.max(1.5, (doorRect.innerAperture.bottom - doorRect.innerAperture.top) * vh);
  const sx = mapX(doorRect.seamX);

  const revealPadX = Math.max(0.4, (ax - dx) * 0.35);
  const revealPadY = Math.max(0.4, (ay - dy) * 0.35);
  ctx.fillStyle = '#030304';
  ctx.fillRect(
    ax - revealPadX,
    ay - revealPadY,
    aw + revealPadX * 2,
    ah + revealPadY,
  );

  // 4. Two satin-black steel leaves separated by exact center seam
  const seamW = Math.max(0.6, dw * 0.0035);
  const leftW = Math.max(0.5, sx - seamW * 0.5 - ax);
  const rightX = sx + seamW * 0.5;
  const rightW = Math.max(0.5, ax + aw - rightX);

  const leftLeafGrad = ctx.createLinearGradient(ax, ay, ax + leftW, ay + ah);
  leftLeafGrad.addColorStop(0, '#1b1b1d');
  leftLeafGrad.addColorStop(0.5, '#141416');
  leftLeafGrad.addColorStop(1, '#0e0e10');
  ctx.fillStyle = leftLeafGrad;
  ctx.fillRect(ax, ay, leftW, ah);

  const rightLeafGrad = ctx.createLinearGradient(rightX, ay, rightX + rightW, ay + ah);
  rightLeafGrad.addColorStop(0, '#18181a');
  rightLeafGrad.addColorStop(0.55, '#121214');
  rightLeafGrad.addColorStop(1, '#0c0c0e');
  ctx.fillStyle = rightLeafGrad;
  ctx.fillRect(rightX, ay, rightW, ah);

  // Faint soft specular blotch on upper-left leaf matching 3D environment lightformer
  const blotch = ctx.createRadialGradient(
    ax + leftW * 0.35,
    ay + ah * 0.24,
    leftW * 0.04,
    ax + leftW * 0.35,
    ay + ah * 0.24,
    leftW * 0.52,
  );
  blotch.addColorStop(0, 'rgba(255, 255, 255, 0.035)');
  blotch.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = blotch;
  ctx.fillRect(ax, ay, leftW, ah * 0.6);

  // 5. Center seam (neutral vertical edge bleed matching Vestibule seam line)
  ctx.fillStyle = 'rgba(178, 178, 184, 0.48)';
  ctx.fillRect(sx - seamW * 0.3, ay, Math.max(0.5, seamW * 0.6), ah);

  // 6. Four silver knuckle hinges at exact 3D-projected rects
  const drawRectPart = (r: { left: number; right: number; top: number; bottom: number }, fill: string) => {
    const px = mapX(r.left);
    const py = mapY(r.top);
    const pw = Math.max(0.6, (r.right - r.left) * vw);
    const ph = Math.max(1.0, (r.bottom - r.top) * vh);
    ctx.fillStyle = fill;
    ctx.fillRect(px, py, pw, ph);
  };
  drawRectPart(doorRect.hinges.topLeft, '#747478');
  drawRectPart(doorRect.hinges.botLeft, '#747478');
  drawRectPart(doorRect.hinges.topRight, '#747478');
  drawRectPart(doorRect.hinges.botRight, '#747478');

  // 7. Exact 3D-projected white lever handle + backplate + keyhole on right leaf
  const hpX = mapX(doorRect.handlePlate.left);
  const hpY = mapY(doorRect.handlePlate.top);
  const hpW = Math.max(1.0, (doorRect.handlePlate.right - doorRect.handlePlate.left) * vw);
  const hpH = Math.max(2.0, (doorRect.handlePlate.bottom - doorRect.handlePlate.top) * vh);

  const plateGrad = ctx.createLinearGradient(hpX, hpY, hpX + hpW, hpY + hpH);
  plateGrad.addColorStop(0, '#ababaf');
  plateGrad.addColorStop(1, '#848488');
  ctx.fillStyle = plateGrad;
  ctx.beginPath();
  ctx.roundRect(hpX, hpY, hpW, hpH, hpW * 0.2);
  ctx.fill();

  const hlX = mapX(doorRect.handleLever.left);
  const hlY = mapY(doorRect.handleLever.top);
  const hlW = Math.max(2.0, (doorRect.handleLever.right - doorRect.handleLever.left) * vw);
  const hlH = Math.max(0.8, (doorRect.handleLever.bottom - doorRect.handleLever.top) * vh);

  const leverGrad = ctx.createLinearGradient(hlX, hlY, hlX, hlY + hlH);
  leverGrad.addColorStop(0, '#c6c6ca');
  leverGrad.addColorStop(0.55, '#a4a4a8');
  leverGrad.addColorStop(1, '#76767a');
  ctx.fillStyle = leverGrad;
  ctx.beginPath();
  ctx.roundRect(hlX, hlY, hlW, hlH, hlH * 0.28);
  ctx.fill();

  // Euro-cylinder keyhole dot below lever
  const khX = mapX(doorRect.keyhole.x);
  const khY = mapY(doorRect.keyhole.y);
  const khR = Math.max(0.35, doorRect.keyhole.r * vw);
  ctx.fillStyle = '#141416';
  ctx.beginPath();
  ctx.arc(khX, khY, khR, 0, Math.PI * 2);
  ctx.fill();

  // 8. Thin dark-grey threshold strip along the floor line
  ctx.fillStyle = '#1d1d1f';
  ctx.fillRect(dx, Math.max(floorY - dh * 0.002, ay + ah), dw, Math.max(0.5, dh * 0.004));

  // 9. Amber film tint overlay on tape frames (fades cleanly to 0 during pushIn)
  if (tintAlpha > 0.002) {
    ctx.fillStyle = `rgba(120, 80, 30, ${tintAlpha.toFixed(4)})`;
    ctx.fillRect(picX, picY, picW, picH);
  }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, rad);
}

/**
 * Pure deterministic Canvas 2D frame renderer for the vintage film reel transition.
 */
export function drawTransition(
  ctx: CanvasRenderingContext2D,
  state: ReelTimelineState,
  assets: ReelAssets,
  viewport: { width: number; height: number; dpr?: number },
  doorRect: DoorScreenRect,
  quality: QualityTier,
  config: ReelConfig = INTRO.reel,
): void {
  if (assets.disposed) return;

  const W = Math.max(1, viewport.width);
  const H = Math.max(1, viewport.height);
  const dpr = viewport.dpr ?? 1;
  const aspect = W / H;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 1. Opaque painterly background (always drawn full-screen so nothing beneath can leak)
  ctx.drawImage(assets.bgCanvas, 0, 0, W, H);

  // 2. Apply world-space camera zoom & pan
  ctx.save();
  ctx.translate(W * 0.5, H * 0.5);
  ctx.scale(state.zoom, state.zoom);
  ctx.translate(-state.pan.x, -state.pan.y);

  // Visible world-space bounds for culling off-screen tape frames and reel
  const halfVisW = (W * 0.5) / state.zoom;
  const halfVisH = (H * 0.5) / state.zoom;
  const visMinX = state.pan.x - halfVisW;
  const visMaxX = state.pan.x + halfVisW;
  const visMinY = state.pan.y - halfVisH;
  const visMaxY = state.pan.y + halfVisH;

  const reelCx = state.reelCenter.x;
  const reelCy = state.reelCenter.y;
  const reelR = config.reelRadiusH * H * state.reelScale;

  const reelVisible =
    reelCx + reelR * 1.1 >= visMinX &&
    reelCx - reelR * 1.1 <= visMaxX &&
    reelCy + reelR * 1.15 >= visMinY &&
    reelCy - reelR * 1.1 <= visMaxY;

  // 3. Brass film reel + shrinking tape pack + fixed directional light
  if (reelVisible && state.reelOpacity > 0.01) {
    ctx.save();
    ctx.globalAlpha = state.reelOpacity;

    // Soft static ground ellipse shadow beneath the reel
    ctx.save();
    ctx.translate(reelCx + reelR * 0.04, reelCy + reelR * 0.98);
    ctx.scale(1.08, 0.24);
    const shadowGrad = ctx.createRadialGradient(
      0,
      0,
      reelR * 0.08,
      0,
      0,
      reelR,
    );
    shadowGrad.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
    shadowGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
    shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shadowGrad;
    ctx.beginPath();
    ctx.arc(0, 0, reelR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Inner coiled dark brown tape pack visible behind cutouts (r = 0.30..rPack)
    const packOuter = state.rPack * reelR;
    const packInner = 0.3 * reelR;
    const packGrad = ctx.createRadialGradient(
      reelCx,
      reelCy,
      packInner,
      reelCx,
      reelCy,
      packOuter,
    );
    packGrad.addColorStop(0, '#1e120a');
    packGrad.addColorStop(0.7, '#2a1b10');
    packGrad.addColorStop(1, '#3b2616');
    ctx.beginPath();
    ctx.arc(reelCx, reelCy, packOuter, 0, Math.PI * 2);
    ctx.fillStyle = packGrad;
    ctx.fill();

    // Fine concentric coil lines inside tape pack (alpha 0.12)
    ctx.strokeStyle = 'rgba(180, 134, 78, 0.12)';
    ctx.lineWidth = Math.max(0.7, 1 / state.zoom);
    const ringStep = Math.max(4, (packOuter - packInner) / 9);
    for (let rr = packInner + ringStep; rr < packOuter - 2; rr += ringStep) {
      ctx.beginPath();
      ctx.arc(reelCx, reelCy, rr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rotate albedo sprite counter-clockwise into scratch canvas, then apply FIXED lighting
    const sc = assets.reelScratchCanvas;
    const sCtx = sc.getContext('2d');
    if (sCtx) {
      const scSize = sc.width;
      sCtx.clearRect(0, 0, scSize, scSize);
      sCtx.save();
      sCtx.translate(scSize * 0.5, scSize * 0.5);
      // Negative angle -> counter-clockwise visual spin (bottom moves rightward)
      sCtx.rotate(-state.reelAngle);
      const drawDim = scSize * (1 / 0.96);
      sCtx.drawImage(
        assets.reelAlbedoCanvas,
        -drawDim * 0.5,
        -drawDim * 0.5,
        drawDim,
        drawDim,
      );
      sCtx.restore();

      // Fixed top-left light / bottom-right shadow mask (does NOT spin with reel)
      sCtx.save();
      sCtx.globalCompositeOperation = 'source-atop';
      const lightGrad = sCtx.createLinearGradient(0, 0, scSize, scSize);
      lightGrad.addColorStop(0, 'rgba(255, 240, 204, 0.34)');
      lightGrad.addColorStop(0.38, 'rgba(255, 240, 204, 0.06)');
      lightGrad.addColorStop(0.65, 'rgba(12, 8, 4, 0.14)');
      lightGrad.addColorStop(1, 'rgba(6, 4, 2, 0.56)');
      sCtx.fillStyle = lightGrad;
      sCtx.fillRect(0, 0, scSize, scSize);
      sCtx.restore();

      ctx.drawImage(sc, reelCx - reelR, reelCy - reelR, reelR * 2, reelR * 2);
    }

    ctx.restore();
  }

  // 4. Unspooling 35 mm amber film tape & frames (clipped at live reel bottom tangent x >= reelCx)
  if (state.tapeDistance > 1) {
    const stripH = config.stripHeightH * H;
    const picH = config.picHeightH * H;
    const picW = config.picWidthH * H;
    const pitchPx = config.framePitchH * H;
    const path = buildTapePath(state.rPack, W, H, config, {
      x: reelCx,
      y: reelCy,
    });

    ctx.save();
    if (state.zoom < 4.5 && visMaxX > reelCx) {
      ctx.beginPath();
      ctx.rect(
        reelCx,
        visMinY - stripH,
        visMaxX - reelCx + pitchPx * 2,
        visMaxY - visMinY + stripH * 2,
      );
      ctx.clip();
    }

    // Smooth curved continuous 35 mm celluloid ribbon (shadow + dark edge + amber body)
    if (state.zoom < 4.5) {
      const drawEndS = Math.min(state.tapeDistance, path.totalLen + pitchPx);
      const steps = Math.max(16, Math.min(84, Math.ceil(drawEndS / (H * 0.028))));
      const pts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= steps; i++) {
        const s = (drawEndS * i) / steps;
        const pt = samplePathAtArcLength(path, s);
        pts.push({ x: pt.x, y: pt.y });
      }

      ctx.save();
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';

      const tracePts = (offsetY: number) => {
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          if (i === 0) ctx.moveTo(pts[i].x, pts[i].y + offsetY);
          else ctx.lineTo(pts[i].x, pts[i].y + offsetY);
        }
      };

      // Paper-thin drop shadow under tape (offset 0.004 H)
      tracePts(0.004 * H);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.lineWidth = stripH * 1.07;
      ctx.stroke();

      // Thin outer edge hairline
      tracePts(0);
      ctx.strokeStyle = '#2d1b0c';
      ctx.lineWidth = stripH;
      ctx.stroke();

      // Darker sprocket rail border band
      tracePts(0);
      ctx.strokeStyle = '#5e3a1a';
      ctx.lineWidth = stripH * 0.96;
      ctx.stroke();

      // Inner amber celluloid film core
      tracePts(0);
      ctx.strokeStyle = '#7a4e24';
      ctx.lineWidth = stripH * 0.84;
      ctx.stroke();

      ctx.restore();
    }

    // Individual 35mm film frames oriented along path tangent (strictly culled to viewport)
    const maxFrameIdx = Math.ceil(state.tapeDistance / pitchPx) + 1;
    const sprW = 0.012 * H;
    const sprH = 0.016 * H;
    const sprY = stripH * 0.5 - 0.0115 * H;
    const frameCullRadius = Math.max(pitchPx, stripH) * 0.72;

    for (let idx = 0; idx <= maxFrameIdx; idx++) {
      const sCenter = state.tapeDistance - (idx + 0.5) * pitchPx;
      if (sCenter < -pitchPx * 0.5 || sCenter > path.totalLen + pitchPx) continue;

      const sample =
        sCenter >= 0
          ? samplePathAtArcLength(path, sCenter)
          : {
              x: path.sampleX[0] + sCenter,
              y: path.sampleY[0],
              tx: 1,
              ty: 0,
              angle: 0,
            };
      // Frustum cull off-screen frames so high zoom stays <= 4 ms/frame
      if (
        sample.x + frameCullRadius < visMinX ||
        sample.x - frameCullRadius > visMaxX ||
        sample.y + frameCullRadius < visMinY ||
        sample.y - frameCullRadius > visMaxY
      ) {
        continue;
      }

      ctx.save();
      ctx.translate(sample.x, sample.y);
      ctx.rotate(sample.angle);

      // When zoomed deep into frame k, draw its local amber sleeve too
      if (state.zoom >= 4.5) {
        const sleeveW = pitchPx;
        ctx.fillStyle = '#7a4e24';
        ctx.fillRect(-sleeveW * 0.5, -stripH * 0.5, sleeveW, stripH);
        const trackH = (stripH - picH) * 0.5;
        ctx.fillStyle = '#5e3a1a';
        ctx.fillRect(-sleeveW * 0.5, -stripH * 0.5, sleeveW, trackH * 0.85);
        ctx.fillRect(
          -sleeveW * 0.5,
          stripH * 0.5 - trackH * 0.85,
          sleeveW,
          trackH * 0.85,
        );
      }

      // Near-black inter-frame borders (#0b0907)
      const borderW = (pitchPx - picW) * 0.52;
      ctx.fillStyle = '#0b0907';
      ctx.fillRect(-picW * 0.5 - borderW * 0.5, -picH * 0.5, borderW, picH);
      ctx.fillRect(picW * 0.5 - borderW * 0.5, -picH * 0.5, borderW, picH);

      // 4 sprocket holes per frame on top & bottom edges (#d9b878 @ 70%)
      ctx.fillStyle = 'rgba(217, 184, 120, 0.7)';
      const holeStep = pitchPx * 0.24;
      for (let hIdx = 0; hIdx < 4; hIdx++) {
        const hx = -holeStep * 1.5 + hIdx * holeStep - sprW * 0.5;
        drawRoundedRectPath(ctx, hx, -sprY - sprH * 0.5, sprW, sprH, sprW * 0.25);
        ctx.fill();
        drawRoundedRectPath(ctx, hx, sprY - sprH * 0.5, sprW, sprH, sprW * 0.25);
        ctx.fill();
      }

      // 16:9 miniature door scene inside frame (vector, resolution-independent)
      ctx.save();
      ctx.beginPath();
      ctx.rect(-picW * 0.5, -picH * 0.5, picW, picH);
      ctx.clip();

      drawDoorPicture(
        ctx,
        -picW * 0.5,
        -picH * 0.5,
        picW,
        picH,
        doorRect,
        aspect,
        idx === state.targetFrameIndex ? state.tintAlpha : config.baseTintAlpha,
      );

      // Subtle dark frame edge border around picture area
      ctx.strokeStyle = 'rgba(11, 9, 7, 0.85)';
      ctx.lineWidth = Math.max(0.4, 0.0022 * H);
      ctx.strokeRect(-picW * 0.5, -picH * 0.5, picW, picH);
      ctx.restore();

      ctx.restore();
    }

    ctx.restore(); // exit tape exit-tangent clip
  }

  ctx.restore(); // exit world camera transform

  // 5. Slow deterministic warm dust specks in the right-side haze (skipped on low tier)
  if (quality !== 'low' && state.dustAlpha > 0.01) {
    ctx.save();
    for (let i = 0; i < assets.dustParticles.length; i++) {
      const p = assets.dustParticles[i];
      const px = ((p.xFrac + state.t * p.vxFrac) % 1) * W;
      const py = (((p.yFrac + state.t * p.vyFrac) % 1 + 1) % 1) * H;
      const a = p.alpha * state.dustAlpha;
      ctx.fillStyle = `rgba(225, 185, 132, ${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, p.radiusPx, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 6. Mean-zero 12 fps seeded film grain overlay (skipped on low tier & fades out on pushIn)
  if (quality !== 'low' && state.grainAlpha > 0.002) {
    if (!assets.grainPattern) {
      assets.grainPattern = ctx.createPattern(assets.grainCanvas, 'repeat');
    }
    if (assets.grainPattern) {
      const grainStep = Math.floor(state.t * 12);
      const gRand = mulberry32(grainStep * 7919 + 13);
      const ox = Math.floor(gRand() * 256);
      const oy = Math.floor(gRand() * 256);

      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = state.grainAlpha;
      ctx.translate(-ox, -oy);
      ctx.fillStyle = assets.grainPattern;
      ctx.fillRect(ox, oy, W, H);
      ctx.restore();
    }
  }

  ctx.restore();
}

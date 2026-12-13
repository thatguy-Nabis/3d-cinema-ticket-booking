import { jobScheduler } from './jobScheduler';
import {
  buildDustParticles,
  buildGrainTile,
  buildReelAlbedoSprite,
  buildStaticBackground,
  disposeReelAssets,
  type ReelAssets,
} from './reelRenderer';

let cachedAssets: ReelAssets | null = null;
let prebuildPromise: Promise<ReelAssets> | null = null;

function createScratchCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 640;
  return c;
}

/**
 * Pre-renders the procedural Canvas 2D film-reel sprites inside small <= 4 ms
 * jobScheduler slices during Stage S4 (after WebGL warmup, before Enter enables).
 */
export function prebuildReelAssetsSliced(
  onStep?: (fraction: number) => void,
): Promise<ReelAssets> {
  if (cachedAssets && !cachedAssets.disposed) {
    onStep?.(1);
    return Promise.resolve(cachedAssets);
  }
  if (prebuildPromise) return prebuildPromise;

  prebuildPromise = (async () => {
    const W =
      typeof window !== 'undefined' ? Math.max(1, window.innerWidth || 1280) : 1280;
    const H =
      typeof window !== 'undefined' ? Math.max(1, window.innerHeight || 720) : 720;

    let grainCanvas!: HTMLCanvasElement;
    let bgCanvas!: HTMLCanvasElement;
    let reelAlbedoCanvas!: HTMLCanvasElement;

    await jobScheduler.schedule(() => {
      grainCanvas = buildGrainTile();
      onStep?.(0.3);
    });
    await jobScheduler.schedule(() => {
      bgCanvas = buildStaticBackground(W, H);
      onStep?.(0.6);
    });
    await jobScheduler.schedule(() => {
      reelAlbedoCanvas = buildReelAlbedoSprite();
      onStep?.(0.9);
    });
    await jobScheduler.schedule(() => {
      const assets: ReelAssets = {
        grainCanvas,
        grainPattern: null,
        bgCanvas,
        bgAspectKey: `${Math.round(W)}x${Math.round(H)}`,
        reelAlbedoCanvas,
        reelScratchCanvas: createScratchCanvas(),
        dustParticles: buildDustParticles(),
        disposed: false,
      };
      cachedAssets = assets;
      onStep?.(1);
    });

    return cachedAssets!;
  })();

  return prebuildPromise;
}

export function getOrBuildReelAssetsSync(): ReelAssets {
  if (cachedAssets && !cachedAssets.disposed) {
    return cachedAssets;
  }
  const W =
    typeof window !== 'undefined' ? Math.max(1, window.innerWidth || 1280) : 1280;
  const H =
    typeof window !== 'undefined' ? Math.max(1, window.innerHeight || 720) : 720;
  cachedAssets = {
    grainCanvas: buildGrainTile(),
    grainPattern: null,
    bgCanvas: buildStaticBackground(W, H),
    bgAspectKey: `${Math.round(W)}x${Math.round(H)}`,
    reelAlbedoCanvas: buildReelAlbedoSprite(),
    reelScratchCanvas: createScratchCanvas(),
    dustParticles: buildDustParticles(),
    disposed: false,
  };
  return cachedAssets;
}

export function disposeCachedReelAssets(): void {
  if (cachedAssets) {
    disposeReelAssets(cachedAssets);
    cachedAssets = null;
  }
  prebuildPromise = null;
}

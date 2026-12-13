'use client';

import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { HalfFloatType } from 'three';

type ScenePostprocessingProps = {
  intensity: number;
  radius: number;
};

export function ScenePostprocessing({
  intensity,
  radius,
}: ScenePostprocessingProps) {
  return (
    <EffectComposer multisampling={0} frameBufferType={HalfFloatType}>
      <Bloom
        mipmapBlur
        resolutionScale={0.5}
        luminanceThreshold={0.95}
        luminanceSmoothing={0.18}
        intensity={intensity}
        radius={Math.max(0.01, radius)}
      />
    </EffectComposer>
  );
}

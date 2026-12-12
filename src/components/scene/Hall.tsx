'use client';

import { useRef } from 'react';
import type * as THREE from 'three';
import { useAmbientAudio } from '@/hooks/useAmbientAudio';
import { useVideoTexture } from '@/hooks/useVideoTexture';
import { useDebugFlags } from '@/lib/debugFlags';
import { useBookingStore } from '@/store/useBookingStore';
import { Enclosure } from './Enclosure';
import { HallSideDoors } from './IntroDoors';
import { Lighting } from './Lighting';
import { Screen } from './Screen';
import { Seats } from './Seats';

type HallProps = {
  hasVideoFile: boolean;
};

export function Hall({ hasVideoFile }: HallProps) {
  const quality = useBookingStore((s) => s.quality);
  const viewMode = useBookingStore((s) => s.viewMode);
  const appState = useBookingStore((s) => s.appState);
  const trailerSoundOn = useBookingStore((s) => s.trailerSoundOn);

  const { videoDisabled } = useDebugFlags();
  const screenMaterialRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const is3dActive =
    viewMode === '3d' &&
    appState !== 'PASS' &&
    appState !== 'LEADER' &&
    appState !== 'DOORS';
  const soundActive =
    trailerSoundOn && viewMode === '3d' && appState === 'SEAT_POV';

  useVideoTexture({
    materialRef: screenMaterialRef,
    hasVideoFile,
    quality,
    active: is3dActive,
    muted: !soundActive,
    videoDisabled,
  });

  useAmbientAudio(soundActive && !hasVideoFile);

  return (
    <group name="cinema-hall-root">
      <Enclosure quality={quality} />
      <Screen materialRef={screenMaterialRef} quality={quality} />
      <HallSideDoors quality={quality} />
      <Lighting />
      <Seats />
    </group>
  );
}

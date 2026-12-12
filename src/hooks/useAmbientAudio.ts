'use client';

import { useEffect, useRef } from 'react';

type AmbientAudioNodes = {
  ctx: AudioContext;
  masterGain: GainNode;
  oscA: OscillatorNode;
  oscB: OscillatorNode;
};

/**
 * Opt-in Web Audio cinematic ambience pad used when trailerSoundOn is active
 * on the procedural canvas projection (no external audio assets needed).
 */
export function useAmbientAudio(enabled: boolean): void {
  const nodesRef = useRef<AmbientAudioNodes | null>(null);

  useEffect(() => {
    if (!enabled) {
      if (nodesRef.current) {
        const { ctx, masterGain, oscA, oscB } = nodesRef.current;
        nodesRef.current = null;
        try {
          masterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
          window.setTimeout(() => {
            try {
              oscA.stop();
              oscB.stop();
              void ctx.close();
            } catch {
              // Ignore already-closed context
            }
          }, 260);
        } catch {
          // Ignore teardown errors
        }
      }
      return;
    }

    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;

    const oscA = ctx.createOscillator();
    oscA.type = 'sine';
    oscA.frequency.value = 110; // warm A2 drone

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.value = 164.81; // gentle fifth E3

    const oscBGain = ctx.createGain();
    oscBGain.gain.value = 0.35;

    oscA.connect(filter);
    oscB.connect(oscBGain);
    oscBGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    oscA.start();
    oscB.start();
    masterGain.gain.setTargetAtTime(0.045, ctx.currentTime, 0.35);

    nodesRef.current = { ctx, masterGain, oscA, oscB };

    const onVisibility = () => {
      if (!nodesRef.current) return;
      if (document.hidden) {
        void nodesRef.current.ctx.suspend();
      } else {
        void nodesRef.current.ctx.resume();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      const current = nodesRef.current;
      nodesRef.current = null;
      if (!current) return;
      try {
        current.masterGain.gain.setTargetAtTime(0, current.ctx.currentTime, 0.06);
        window.setTimeout(() => {
          try {
            current.oscA.stop();
            current.oscB.stop();
            void current.ctx.close();
          } catch {
            // Ignore cleanup errors
          }
        }, 200);
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [enabled]);
}

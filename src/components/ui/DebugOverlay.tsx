'use client';

import { useEffect, useState } from 'react';
import {
  getIntroProgress,
  jumpIntroProgress,
  subscribeIntroProgress,
} from '@/lib/introProgress';
import { useBookingStore, type QualityTier } from '@/store/useBookingStore';

const TIERS: readonly QualityTier[] = ['high', 'medium', 'low'];
const TEST_POV_SEATS = ['A1', 'A8', 'A15', 'E8', 'J1', 'J8', 'J15'] as const;

export function DebugOverlay() {
  const perfStats = useBookingStore((s) => s.perfStats);
  const quality = useBookingStore((s) => s.quality);
  const appState = useBookingStore((s) => s.appState);
  const viewMode = useBookingStore((s) => s.viewMode);
  const povSeatId = useBookingStore((s) => s.povSeatId);
  const houseLightsMode = useBookingStore((s) => s.houseLightsMode);
  const setQuality = useBookingStore((s) => s.setQuality);
  const setHouseLightsMode = useBookingStore((s) => s.setHouseLightsMode);
  const setWebglOk = useBookingStore((s) => s.setWebglOk);
  const setQualityFallbackNotice = useBookingStore(
    (s) => s.setQualityFallbackNotice,
  );
  const completeIntro = useBookingStore((s) => s.completeIntro);
  const goToLobby = useBookingStore((s) => s.goToLobby);
  const goToMap = useBookingStore((s) => s.goToMap);
  const enterSeatPov = useBookingStore((s) => s.enterSeatPov);

  const [doorsProgress, setDoorsProgress] = useState<number>(() =>
    getIntroProgress(),
  );

  useEffect(() => {
    return subscribeIntroProgress((p) => {
      setDoorsProgress(p);
    });
  }, []);

  return (
    <div className="pointer-events-none fixed top-16 right-4 z-[52]">
      <aside
        aria-label="Performance debug overlay"
        className="glass glass-strong pointer-events-auto w-60 p-3 font-mono text-[11px] text-[var(--text)] [--r:14px]"
      >
      <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
        <span className="font-semibold text-[var(--accent)]">DEBUG (?debug=1)</span>
        <span className="text-[var(--text-dim)]">
          {appState} · {viewMode.toUpperCase()}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-y-1 text-[11px]">
        <dt className="text-[var(--text-dim)]">FPS</dt>
        <dd className="text-right tabular-nums">{perfStats.fps}</dd>
        <dt className="text-[var(--text-dim)]">Draw calls</dt>
        <dd className="text-right tabular-nums">{perfStats.drawCalls}</dd>
        <dt className="text-[var(--text-dim)]">Triangles</dt>
        <dd className="text-right tabular-nums">
          {perfStats.triangles.toLocaleString()}
        </dd>
        <dt className="text-[var(--text-dim)]">Textures / Geo</dt>
        <dd className="text-right tabular-nums">
          {perfStats.textures} / {perfStats.geometries}
        </dd>
      </dl>

      {appState === 'DOORS' && (
        <div className="mt-2.5 border-t border-white/10 pt-2">
          <div className="mb-1 flex items-center justify-between text-[10px] text-[var(--text-dim)] uppercase">
            <span>DOORS Scrubber</span>
            <span className="tabular-nums text-[var(--accent)]">
              {doorsProgress.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.005}
            value={doorsProgress}
            aria-label="DOORS timeline scrubber"
            onChange={(e) => {
              const v = Number(e.target.value);
              jumpIntroProgress(v);
              if (v >= 0.999) {
                completeIntro();
              }
            }}
            className="w-full accent-[var(--accent)]"
          />
        </div>
      )}

      <div className="mt-2.5 border-t border-white/10 pt-2">
        <div className="mb-1 text-[10px] text-[var(--text-dim)] uppercase">
          Quality Tier
        </div>
        <div className="grid grid-cols-3 gap-1">
          {TIERS.map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setQuality(tier)}
              className={`cursor-pointer rounded px-1.5 py-1 text-[10px] font-semibold uppercase ${
                quality === tier
                  ? 'bg-[var(--accent)] text-[var(--bg-deep)]'
                  : 'bg-white/10 text-[var(--text-dim)] hover:text-white'
              }`}
            >
              {tier}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-2 border-t border-white/10 pt-2">
        <div className="mb-1 text-[10px] text-[var(--text-dim)] uppercase">
          Camera States
        </div>
        <div className="mb-1 grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={goToLobby}
            className="cursor-pointer rounded bg-white/10 px-1.5 py-1 text-[10px] hover:bg-white/15"
          >
            LOBBY
          </button>
          <button
            type="button"
            onClick={goToMap}
            className="cursor-pointer rounded bg-white/10 px-1.5 py-1 text-[10px] hover:bg-white/15"
          >
            MAP
          </button>
        </div>
        <div className="flex flex-wrap gap-1">
          {TEST_POV_SEATS.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => enterSeatPov(id)}
              className={`cursor-pointer rounded px-1.5 py-0.5 text-[10px] ${
                povSeatId === id
                  ? 'bg-[var(--accent)] text-[var(--bg-deep)] font-semibold'
                  : 'bg-white/10 text-[var(--text-dim)] hover:text-white'
              }`}
            >
              {id}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-2 flex flex-col gap-1">
        <button
          type="button"
          onClick={() =>
            setHouseLightsMode(houseLightsMode === 'map' ? 'pov' : 'map')
          }
          className="cursor-pointer rounded bg-white/10 px-2 py-1 text-left text-[10px] hover:bg-white/15"
        >
          Lights (L): {houseLightsMode.toUpperCase()}
        </button>
        <button
          type="button"
          onClick={() => {
            setWebglOk(false);
            setQualityFallbackNotice('Simulated WebGL failure — 2D fallback');
          }}
          className="cursor-pointer rounded bg-red-500/20 px-2 py-1 text-left text-[10px] text-red-300 hover:bg-red-500/30"
        >
          Simulate WebGL Fallback
        </button>
      </div>
      </aside>
    </div>
  );
}

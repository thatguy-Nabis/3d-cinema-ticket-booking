'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { SceneErrorBoundary } from '@/components/scene/SceneErrorBoundary';
import { IntroLeader } from '@/components/ui/IntroLeader';
import { ScreenCurtain } from '@/components/ui/ScreenCurtain';
import { useLenis } from '@/hooks/useLenis';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useDebugFlags } from '@/lib/debugFlags';
import { ensureDebugInstrumentation } from '@/lib/debugInstrumentation';
import { detectInitialQuality } from '@/lib/initialQuality';
import {
  attachLoadManagerDebugApi,
  isSceneMountAllowed,
  onSceneMountAllowed,
  startImmediateLoadPipeline,
} from '@/lib/loadManager';
import { useBookingStore } from '@/store/useBookingStore';

const DynamicScene = dynamic(
  () => import('@/components/scene/Scene').then((mod) => mod.Scene),
  { ssr: false, loading: () => null },
);
const DynamicTopBar = dynamic(
  () => import('@/components/ui/TopBar').then((mod) => mod.TopBar),
  { ssr: false, loading: () => null },
);
const DynamicLobbyHero = dynamic(
  () => import('@/components/ui/LobbyHero').then((mod) => mod.LobbyHero),
  { ssr: false, loading: () => null },
);
const DynamicCartBar = dynamic(
  () => import('@/components/ui/CartBar').then((mod) => mod.CartBar),
  { ssr: false, loading: () => null },
);
const DynamicPovHud = dynamic(
  () => import('@/components/ui/PovHud').then((mod) => mod.PovHud),
  { ssr: false, loading: () => null },
);
const DynamicSeatChart2D = dynamic(
  () => import('@/components/ui/SeatChart2D').then((mod) => mod.SeatChart2D),
  { ssr: false, loading: () => null },
);
const DynamicCheckoutPanel = dynamic(
  () => import('@/components/ui/CheckoutPanel').then((mod) => mod.CheckoutPanel),
  { ssr: false, loading: () => null },
);
const DynamicTicketPass = dynamic(
  () => import('@/components/ui/TicketPass').then((mod) => mod.TicketPass),
  { ssr: false, loading: () => null },
);
const DynamicToast = dynamic(
  () => import('@/components/ui/Toast').then((mod) => mod.Toast),
  { ssr: false, loading: () => null },
);
const DynamicSceneLoader = dynamic(
  () => import('@/components/ui/SceneLoader').then((mod) => mod.SceneLoader),
  { ssr: false, loading: () => null },
);
const DynamicIntroDoorsOverlay = dynamic(
  () =>
    import('@/components/ui/IntroDoorsOverlay').then(
      (mod) => mod.IntroDoorsOverlay,
    ),
  { ssr: false, loading: () => null },
);
const DynamicReelTransition = dynamic(
  () =>
    import('@/components/ui/ReelTransition').then((mod) => mod.ReelTransition),
  { ssr: false, loading: () => null },
);
const DynamicDebugOverlay = dynamic(
  () => import('@/components/ui/DebugOverlay').then((mod) => mod.DebugOverlay),
  { ssr: false, loading: () => null },
);

function detectWebGLSupport(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      canvas.getContext('webgl2') || canvas.getContext('webgl'),
    );
  } catch {
    return false;
  }
}

const emptySubscribe = () => () => {};

function useIntroSkipQueryFlag(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('intro') === '0',
    () => false,
  );
}

type CinemaAppProps = {
  hasVideoFile: boolean;
};

export function CinemaApp({ hasVideoFile }: CinemaAppProps) {
  useReducedMotion();

  const appState = useBookingStore((s) => s.appState);
  const viewMode = useBookingStore((s) => s.viewMode);
  const quality = useBookingStore((s) => s.quality);
  const webglOk = useBookingStore((s) => s.webglOk);
  const reelMounted = useBookingStore((s) => s.reelMounted);
  const checkoutOpen = useBookingStore((s) => s.checkoutOpen);
  const booking = useBookingStore((s) => s.booking);
  const toast = useBookingStore((s) => s.toast);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const qualityFallbackNotice = useBookingStore(
    (s) => s.qualityFallbackNotice,
  );
  const setQuality = useBookingStore((s) => s.setQuality);
  const setWebglOk = useBookingStore((s) => s.setWebglOk);
  const setQualityFallbackNotice = useBookingStore(
    (s) => s.setQualityFallbackNotice,
  );
  const skipIntro = useBookingStore((s) => s.skipIntro);

  const debugFlags = useDebugFlags();
  const debugMode = debugFlags.debug;
  const skipIntroQuery = useIntroSkipQueryFlag();
  const [sceneMountReady, setSceneMountReady] = useState(() =>
    isSceneMountAllowed(),
  );

  // Set initial quality tier from hardware/viewport/network signals (A5)
  useEffect(() => {
    if (debugFlags.pinnedQuality) {
      setQuality(debugFlags.pinnedQuality);
    } else {
      setQuality(detectInitialQuality());
    }
  }, [debugFlags.pinnedQuality, setQuality]);

  useEffect(() => {
    document.documentElement.dataset.quality = quality;
  }, [quality]);

  useEffect(() => {
    document.documentElement.dataset.glass = debugFlags.glassDisabled
      ? 'off'
      : 'on';
  }, [debugFlags.glassDisabled]);

  useEffect(() => {
    if (!debugMode) return;
    const unregInstr = ensureDebugInstrumentation();
    const unregLm = attachLoadManagerDebugApi();
    return () => {
      unregInstr();
      unregLm();
    };
  }, [debugMode]);

  useEffect(() => {
    return onSceneMountAllowed(() => {
      setSceneMountReady(true);
    });
  }, []);

  useEffect(() => {
    if (skipIntroQuery) {
      skipIntro(true);
      startImmediateLoadPipeline();
    }
  }, [skipIntro, skipIntroQuery]);

  useEffect(() => {
    if (!detectWebGLSupport()) {
      setWebglOk(false);
      setQualityFallbackNotice(
        'WebGL is unavailable in this browser — using 2D seat chart',
      );
    }
  }, [setQualityFallbackNotice, setWebglOk]);

  const show2DChart =
    (viewMode === '2d' || !webglOk) &&
    appState !== 'LOBBY' &&
    appState !== 'LEADER' &&
    appState !== 'DOORS';
  useLenis(
    show2DChart && !reducedMotion && !checkoutOpen && appState !== 'PASS',
  );

  const shouldMountScene =
    webglOk && (sceneMountReady || skipIntroQuery || appState !== 'LEADER');
  const postLeader = appState !== 'LEADER';

  return (
    <div className="relative min-h-dvh text-[var(--text)]">
      {/* Persistent 3D Canvas mounted only once S3 starts (or immediately on ?intro=0) */}
      {shouldMountScene && (
        <SceneErrorBoundary>
          <DynamicScene hasVideoFile={hasVideoFile} debugMode={debugMode} />
        </SceneErrorBoundary>
      )}

      {/* Leader countdown, scroll DOORS overlay, reel transition, and persistent black curtain */}
      <IntroLeader />
      {postLeader && <DynamicSceneLoader />}
      {appState === 'DOORS' && <DynamicIntroDoorsOverlay />}
      {webglOk && reelMounted && !reducedMotion && !skipIntroQuery && (sceneMountReady || appState === 'DOORS') && (
        <DynamicReelTransition />
      )}
      <ScreenCurtain />

      {/* Non-leader overlays (lazy hydrated only after leader finishes) */}
      {postLeader && (
        <div
          className={`pointer-events-none relative z-10 flex min-h-dvh flex-col ${
            show2DChart ? 'bg-[var(--bg-ui)]' : ''
          }`}
        >
          <DynamicTopBar />

          {appState !== 'DOORS' && toast && <DynamicToast />}

          {qualityFallbackNotice && appState !== 'DOORS' && (
            <div className="pointer-events-none fixed inset-x-0 top-16 z-30 flex justify-center px-4">
              <div className="glass glass-compact glass-pill pointer-events-auto flex items-center gap-2.5 px-3.5 py-1.5 text-xs text-[var(--text)]">
                <span>{qualityFallbackNotice}</span>
                <button
                  type="button"
                  onClick={() => setQualityFallbackNotice(null)}
                  aria-label="Dismiss notice"
                  className="cursor-pointer text-[var(--text)] hover:text-[var(--accent)]"
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {(appState === 'DOORS' || appState === 'LOBBY') && <DynamicLobbyHero />}
          {appState === 'SEAT_POV' && <DynamicPovHud />}

          {!show2DChart && appState === 'MAP' && !debugMode && (
            <div className="pointer-events-none fixed bottom-5 left-5 z-20 hidden items-center gap-3 rounded-full border border-white/[0.08] bg-[rgba(12,13,16,0.85)] px-3.5 py-2 text-[11px] text-[var(--text)] shadow-lg sm:flex">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--seat-available)]" />
                Available
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--seat-selected)]" />
                Selected
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--seat-taken)]" />
                Taken
              </span>
            </div>
          )}

          {show2DChart && (
            <main className="pointer-events-auto min-h-[calc(100dvh-57px)] flex-1 bg-[var(--bg-ui)]">
              <DynamicSeatChart2D />
            </main>
          )}

          {(appState === 'MAP' || appState === 'SEAT_POV') && <DynamicCartBar />}
          {checkoutOpen && <DynamicCheckoutPanel />}
          {(appState === 'PASS' || booking) && <DynamicTicketPass />}
        </div>
      )}

      {debugMode && postLeader && <DynamicDebugOverlay />}
    </div>
  );
}

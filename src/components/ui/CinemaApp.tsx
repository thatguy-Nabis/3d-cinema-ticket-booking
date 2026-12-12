'use client';

import dynamic from 'next/dynamic';
import { useEffect, useSyncExternalStore } from 'react';
import { SceneErrorBoundary } from '@/components/scene/SceneErrorBoundary';
import { CartBar } from '@/components/ui/CartBar';
import { CheckoutPanel } from '@/components/ui/CheckoutPanel';
import { DebugOverlay } from '@/components/ui/DebugOverlay';
import { IntroDoorsOverlay } from '@/components/ui/IntroDoorsOverlay';
import { IntroLeader } from '@/components/ui/IntroLeader';
import { LobbyHero } from '@/components/ui/LobbyHero';
import { PovHud } from '@/components/ui/PovHud';
import { ReelTransition } from '@/components/ui/ReelTransition';
import { SceneLoader } from '@/components/ui/SceneLoader';
import { ScreenCurtain } from '@/components/ui/ScreenCurtain';
import { SeatChart2D } from '@/components/ui/SeatChart2D';
import { TicketPass } from '@/components/ui/TicketPass';
import { Toast } from '@/components/ui/Toast';
import { TopBar } from '@/components/ui/TopBar';
import { useLenis } from '@/hooks/useLenis';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useDebugFlags } from '@/lib/debugFlags';
import { ensureDebugInstrumentation } from '@/lib/debugInstrumentation';
import { useBookingStore } from '@/store/useBookingStore';

const DynamicScene = dynamic(
  () => import('@/components/scene/Scene').then((mod) => mod.Scene),
  { ssr: false },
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
  const checkoutOpen = useBookingStore((s) => s.checkoutOpen);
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

  useEffect(() => {
    document.documentElement.dataset.quality = quality;
  }, [quality]);

  useEffect(() => {
    document.documentElement.dataset.glass = debugFlags.glassDisabled
      ? 'off'
      : 'on';
  }, [debugFlags.glassDisabled]);

  useEffect(() => {
    if (debugFlags.pinnedQuality) {
      setQuality(debugFlags.pinnedQuality);
    }
  }, [debugFlags.pinnedQuality, setQuality]);

  useEffect(() => {
    if (!debugMode) return;
    return ensureDebugInstrumentation();
  }, [debugMode]);

  useEffect(() => {
    if (skipIntroQuery) {
      skipIntro(true);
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

  return (
    <div className="relative min-h-dvh text-[var(--text)]">
      {/* Persistent 3D Canvas mounted once behind UI overlays */}
      {webglOk && (
        <SceneErrorBoundary>
          <DynamicScene hasVideoFile={hasVideoFile} debugMode={debugMode} />
        </SceneErrorBoundary>
      )}

      {/* Branded loader, film countdown leader, reel transition overlay, virtual-scroll DOORS UI & persistent black curtain */}
      <SceneLoader />
      <IntroLeader />
      <IntroDoorsOverlay />
      <ReelTransition />
      <ScreenCurtain />

      {/* UI overlays: pointer-events pass through empty regions to 3D Canvas */}
      <div
        className={`pointer-events-none relative z-10 flex min-h-dvh flex-col ${
          show2DChart ? 'bg-[var(--bg-ui)]' : ''
        }`}
      >
        <TopBar />

        {appState !== 'LEADER' && appState !== 'DOORS' && <Toast />}

        {qualityFallbackNotice && appState !== 'LEADER' && appState !== 'DOORS' && (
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

        <LobbyHero />
        <PovHud />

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
            <SeatChart2D />
          </main>
        )}

        <CartBar />
        <CheckoutPanel />
        <TicketPass />
      </div>

      {debugMode && appState !== 'LEADER' && <DebugOverlay />}
    </div>
  );
}

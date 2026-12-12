'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MAX_SEATS_PER_BOOKING, tierForRow } from '@/config/pricing.config';
import { SEAT_BY_ID } from '@/lib/seatLayout';
import { useBookingStore } from '@/store/useBookingStore';
import { MiniMap } from './MiniMap';

const IDLE_FADE_MS = 2500;

export function PovHud() {
  const appState = useBookingStore((s) => s.appState);
  const povSeatId = useBookingStore((s) => s.povSeatId);
  const selectedSeatIds = useBookingStore((s) => s.selectedSeatIds);
  const checkoutOpen = useBookingStore((s) => s.checkoutOpen);
  const isTransitioning = useBookingStore((s) => s.isTransitioning);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const trailerSoundOn = useBookingStore((s) => s.trailerSoundOn);
  const stepPovSeat = useBookingStore((s) => s.stepPovSeat);
  const toggleSeat = useBookingStore((s) => s.toggleSeat);
  const setTrailerSoundOn = useBookingStore((s) => s.setTrailerSoundOn);
  const setCheckoutOpen = useBookingStore((s) => s.setCheckoutOpen);
  const goToMap = useBookingStore((s) => s.goToMap);
  const showToast = useBookingStore((s) => s.showToast);

  const [isDimmed, setIsDimmed] = useState(false);
  const idleTimerRef = useRef<number | null>(null);

  const visible = appState === 'SEAT_POV' && povSeatId !== null;
  const seat = povSeatId ? SEAT_BY_ID.get(povSeatId) : undefined;
  const tier = seat ? tierForRow(seat.row) : undefined;
  const isSelected = povSeatId ? selectedSeatIds.includes(povSeatId) : false;
  const fadeDuration = reducedMotion ? 0.01 : 0.45;

  const pokeActivity = useCallback(() => {
    setIsDimmed(false);
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      setIsDimmed(true);
    }, IDLE_FADE_MS);
  }, []);

  // Auto-fade HUD to ~35% after 2.5s of no pointer/keyboard activity
  useEffect(() => {
    if (!visible) {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      return;
    }

    idleTimerRef.current = window.setTimeout(() => {
      setIsDimmed(true);
    }, IDLE_FADE_MS);

    const onActivity = () => pokeActivity();
    window.addEventListener('pointermove', onActivity, { passive: true });
    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity);

    return () => {
      window.removeEventListener('pointermove', onActivity);
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, [pokeActivity, visible]);

  // Keyboard shortcuts: Esc back, plain Left/Right arrows glide seats
  useEffect(() => {
    if (!visible || checkoutOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();
        goToMap();
        return;
      }

      if (!event.shiftKey && !event.altKey) {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          stepPovSeat('prev');
        } else if (event.key === 'ArrowRight') {
          event.preventDefault();
          stepPovSeat('next');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [checkoutOpen, goToMap, stepPovSeat, visible]);

  const handleToggleCurrent = () => {
    if (!povSeatId) return;
    pokeActivity();
    const res = toggleSeat(povSeatId);
    if (res === 'limit') {
      showToast(`You can select up to ${MAX_SEATS_PER_BOOKING} seats`);
    }
  };

  return (
    <AnimatePresence>
      {visible && seat && tier && (
        <motion.div
          key="pov-hud"
          initial={reducedMotion ? { y: 0 } : { y: 10 }}
          animate={{ y: 0 }}
          exit={reducedMotion ? { y: 0 } : { y: 10 }}
          transition={{ duration: fadeDuration }}
          className="pointer-events-none fixed inset-0 z-20"
        >
          {/* Top-left: seat badge + Prev/Next steppers (flat non-glass card matching navbar) */}
          <div
            onPointerEnter={pokeActivity}
            style={{ opacity: isDimmed ? 0.35 : 1, transition: `opacity ${fadeDuration}s ease` }}
            className="pointer-events-auto fixed left-4 top-20 flex items-center gap-1.5 rounded-[14px] border border-white/[0.08] bg-[rgba(12,13,16,0.88)] p-1.5 shadow-xl"
          >
            <button
              type="button"
              disabled={isTransitioning}
              aria-label="Previous seat"
              onClick={() => {
                pokeActivity();
                stepPovSeat('prev');
              }}
              className="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text)] transition-colors duration-150 hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              ← Prev
            </button>
            <div className="border-x border-white/12 px-3 py-1 text-xs font-semibold tracking-wide text-[var(--accent)]">
              {seat.id} · {tier.label}
            </div>
            <button
              type="button"
              disabled={isTransitioning}
              aria-label="Next seat"
              onClick={() => {
                pokeActivity();
                stepPovSeat('next');
              }}
              className="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text)] transition-colors duration-150 hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next →
            </button>
          </div>

          {/* Bottom-center: toggle selection for current seat */}
          <div
            onPointerEnter={pokeActivity}
            className="pointer-events-auto fixed bottom-6 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5"
          >
            <button
              type="button"
              onClick={handleToggleCurrent}
              className={`glass-interactive cursor-pointer px-5 py-2.5 text-xs font-semibold ${
                isSelected
                  ? 'rounded-full border border-[var(--seat-selected)] bg-[var(--seat-selected)] text-[var(--bg-deep)] shadow-xl'
                  : 'glass glass-compact glass-pill text-[var(--text)] hover:text-[var(--accent)]'
              }`}
            >
              {isSelected ? 'Selected ✓' : 'Select this seat'}
            </button>
            <span className="rounded-full border border-white/10 bg-black/55 px-2.5 py-0.5 text-[10px] text-[var(--text-dim)]">
              Drag or Shift+Arrows to look · ← → glide · Esc back
            </span>
          </div>

          {/* Bottom-right: Mini-map, opt-in trailer audio toggle, Back to Map */}
          <div
            onPointerEnter={pokeActivity}
            className="pointer-events-auto fixed bottom-5 right-5 flex flex-col items-end gap-2.5"
          >
            <MiniMap />

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={trailerSoundOn}
                aria-label={
                  trailerSoundOn ? 'Mute trailer audio' : 'Unmute trailer audio'
                }
                title={trailerSoundOn ? 'Sound ON' : 'Sound OFF (opt-in)'}
                onClick={() => {
                  pokeActivity();
                  setTrailerSoundOn(!trailerSoundOn);
                }}
                className={`glass glass-compact glass-interactive flex h-9 w-9 cursor-pointer items-center justify-center [--r:12px] ${
                  trailerSoundOn
                    ? 'text-[var(--accent)]'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                {trailerSoundOn ? (
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                  </svg>
                ) : (
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                    <line x1="23" y1="9" x2="17" y2="15" />
                    <line x1="17" y1="9" x2="23" y2="15" />
                  </svg>
                )}
              </button>

              {selectedSeatIds.length > 0 && (
                <button
                  type="button"
                  disabled={isTransitioning}
                  onClick={() => setCheckoutOpen(true)}
                  className="cursor-pointer rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--bg-deep)] shadow-xl transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Checkout ({selectedSeatIds.length})
                </button>
              )}

              <button
                type="button"
                disabled={isTransitioning}
                onClick={goToMap}
                className="glass glass-compact glass-interactive cursor-pointer px-4 py-2 text-xs font-semibold text-[var(--text)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40 [--r:12px]"
              >
                Back to Map
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

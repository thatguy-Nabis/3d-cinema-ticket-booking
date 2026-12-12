'use client';

import { AnimatePresence, motion } from 'motion/react';
import { formatPrice } from '@/config/pricing.config';
import {
  getTotalForSeats,
  sortSeatIds,
  useBookingStore,
} from '@/store/useBookingStore';

export function CartBar() {
  const appState = useBookingStore((s) => s.appState);
  const viewMode = useBookingStore((s) => s.viewMode);
  const webglOk = useBookingStore((s) => s.webglOk);
  const isTransitioning = useBookingStore((s) => s.isTransitioning);
  const selectedSeatIds = useBookingStore((s) => s.selectedSeatIds);
  const lastSelectedSeatId = useBookingStore((s) => s.lastSelectedSeatId);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const toggleSeat = useBookingStore((s) => s.toggleSeat);
  const enterSeatPov = useBookingStore((s) => s.enterSeatPov);
  const setCheckoutOpen = useBookingStore((s) => s.setCheckoutOpen);

  const sortedSeats = sortSeatIds(selectedSeatIds);
  const total = getTotalForSeats(sortedSeats);
  const previewSeatId =
    lastSelectedSeatId && selectedSeatIds.includes(lastSelectedSeatId)
      ? lastSelectedSeatId
      : sortedSeats[sortedSeats.length - 1];
  const duration = reducedMotion ? 0.01 : 0.35;

  return (
    <AnimatePresence>
      {appState === 'MAP' && sortedSeats.length > 0 && (
        <motion.div
          key="cart-bar"
          initial={
            reducedMotion
              ? { clipPath: 'inset(0 0 0% 0 round 20px)' }
              : { clipPath: 'inset(100% 0 0 0 round 20px)', y: 18 }
          }
          animate={{ clipPath: 'inset(0% 0 0 0 round 20px)', y: 0 }}
          exit={
            reducedMotion
              ? { clipPath: 'inset(0 0 0% 0 round 20px)' }
              : { clipPath: 'inset(100% 0 0 0 round 20px)', y: 18 }
          }
          transition={{ duration, ease: [0.16, 1, 0.3, 1] }}
          className="pointer-events-none fixed inset-x-0 bottom-5 z-30 flex justify-center px-4"
        >
          <div className="glass glass-noise pointer-events-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 px-4 py-3 [--r:20px]">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {sortedSeats.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => toggleSeat(id)}
                  aria-label={`Remove seat ${id}`}
                  className="glass-interactive inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--seat-selected)]/45 bg-[var(--seat-selected)]/15 px-2.5 py-1 text-xs font-semibold text-[var(--seat-selected)] hover:bg-[var(--seat-selected)]/25"
                >
                  <span>{id}</span>
                  <span aria-hidden="true" className="text-[10px] opacity-80">
                    ✕
                  </span>
                </button>
              ))}
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <div className="text-right">
                <div className="text-[11px] text-[var(--text-dim)]">
                  {sortedSeats.length}{' '}
                  {sortedSeats.length === 1 ? 'seat' : 'seats'}
                </div>
                <div className="text-sm font-semibold tabular-nums text-[var(--text)]">
                  {formatPrice(total)}
                </div>
              </div>

              {webglOk && viewMode === '2d' && previewSeatId && (
                <button
                  type="button"
                  disabled={isTransitioning}
                  onClick={() => enterSeatPov(previewSeatId)}
                  className="glass-inset glass-interactive cursor-pointer rounded-xl px-3 py-2 text-xs font-medium text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Preview Seat in 3D
                </button>
              )}

              <button
                type="button"
                disabled={isTransitioning}
                onClick={() => setCheckoutOpen(true)}
                className="cursor-pointer rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg-deep)] shadow-md transition-all duration-150 hover:opacity-92 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Continue
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

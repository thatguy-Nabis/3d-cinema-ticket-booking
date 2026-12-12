'use client';

import { useEffect, useRef } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
  useTransform,
} from 'motion/react';
import QRCode from 'qrcode';
import { TIERS, formatPrice } from '@/config/pricing.config';
import { MOVIE, SHOWTIMES } from '@/config/showtimes.config';
import {
  useBookingStore,
  type Booking,
  type PaymentMethod,
} from '@/store/useBookingStore';

const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  card: 'Credit / Debit Card',
  esewa: 'eSewa Wallet',
  khalti: 'Khalti Wallet',
  fonepay: 'Fonepay QR',
};

export function buildTicketQrPayload(
  booking: Booking,
  showtimeLabel: string,
): string {
  return JSON.stringify({
    id: booking.id,
    showtime: showtimeLabel,
    showtimeId: booking.showtimeId,
    seats: booking.seatIds,
    total: booking.total,
  });
}

export function TicketPass() {
  const appState = useBookingStore((s) => s.appState);
  const booking = useBookingStore((s) => s.booking);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const bookAnother = useBookingStore((s) => s.bookAnother);
  const closePass = useBookingStore((s) => s.closePass);

  const visible = appState === 'PASS' && booking !== null;
  const activeShowtime =
    SHOWTIMES.find((st) => st.id === booking?.showtimeId) ?? SHOWTIMES[0];

  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Tilt-reactive motion values (±10 deg via spring, zero React re-renders)
  const normX = useMotionValue(0);
  const normY = useMotionValue(0);
  const glowX = useMotionValue(50);
  const glowY = useMotionValue(50);

  const rotateX = useSpring(useTransform(normY, [-0.5, 0.5], [10, -10]), {
    stiffness: 220,
    damping: 22,
  });
  const rotateY = useSpring(useTransform(normX, [-0.5, 0.5], [-10, 10]), {
    stiffness: 220,
    damping: 22,
  });
  const sheenBackground = useMotionTemplate`radial-gradient(circle at ${glowX}% ${glowY}%, rgba(255, 255, 255, 0.16), rgba(56, 189, 248, 0.06) 38%, transparent 72%)`;

  useEffect(() => {
    if (!visible || !booking || !qrCanvasRef.current) return;
    const payload = buildTicketQrPayload(booking, activeShowtime.label);
    void QRCode.toCanvas(qrCanvasRef.current, payload, {
      width: 108,
      margin: 1,
      color: {
        dark: '#050507',
        light: '#ffffff',
      },
    });
  }, [activeShowtime.label, booking, visible]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closePass();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closePass, visible]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    normX.set(px - 0.5);
    normY.set(py - 0.5);
    glowX.set(px * 100);
    glowY.set(py * 100);
  };

  const handlePointerLeave = () => {
    normX.set(0);
    normY.set(0);
    glowX.set(50);
    glowY.set(50);
  };

  const duration = reducedMotion ? 0.01 : 0.42;

  return (
    <AnimatePresence>
      {visible && booking && (
        <motion.div
          key="ticket-pass-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration }}
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="pointer-events-auto fixed inset-0 z-40 flex flex-col items-center justify-center bg-black/70 p-4"
        >
          <div style={{ perspective: 1000 }} className="w-full max-w-sm">
            <motion.article
              role="dialog"
              aria-modal="true"
              aria-labelledby="ticket-pass-title"
              initial={
                reducedMotion
                  ? { opacity: 1 }
                  : { opacity: 0, y: 24, scale: 0.96 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={
                reducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: 16, scale: 0.96 }
              }
              transition={{ duration, ease: [0.16, 1, 0.3, 1] }}
              style={
                reducedMotion
                  ? undefined
                  : {
                      rotateX,
                      rotateY,
                      transformStyle: 'preserve-3d',
                    }
              }
              onPointerMove={handlePointerMove}
              onPointerLeave={handlePointerLeave}
              className="glass glass-strong glass-noise relative overflow-hidden [--r:20px]"
            >
              {/* Subtle holographic foil accent strip */}
              <div
                aria-hidden="true"
                className="relative z-20 h-1.5 w-full bg-gradient-to-r from-[#38bdf8]/75 via-[#a78bfa]/70 via-[#f5e642]/65 to-[#1abc9c]/75"
              />

              {/* Moving specular highlight */}
              {!reducedMotion && (
                <motion.div
                  aria-hidden="true"
                  style={{ background: sheenBackground }}
                  className="pointer-events-none absolute inset-0 z-10"
                />
              )}

              {/* Header */}
              <div className="relative z-20 p-6 pb-5">
                <div className="mb-3 flex items-center justify-between">
                  <span className="rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/12 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-[var(--accent)]">
                    {MOVIE.format}
                  </span>
                  <span className="font-mono text-xs font-semibold tracking-wider text-[var(--text-dim)]">
                    {booking.id}
                  </span>
                </div>

                <h2
                  id="ticket-pass-title"
                  className="text-xl font-semibold tracking-tight text-[var(--text)]"
                >
                  {MOVIE.title}
                </h2>
                <p className="mt-1 text-xs text-[var(--text-dim)]">
                  {activeShowtime.label} · {MOVIE.duration} · {TIERS.platinum.label}
                </p>

                <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="text-[10px] tracking-wider text-[var(--text-dim)] uppercase">
                      Paid via
                    </div>
                    <div className="mt-0.5 truncate font-medium text-[var(--text)]">
                      {PAYMENT_LABEL[booking.paymentMethod]}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] tracking-wider text-[var(--text-dim)] uppercase">
                      Total Paid
                    </div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[var(--seat-selected)]">
                      {formatPrice(booking.total)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Perforated ticket divider */}
              <div className="relative z-20 flex items-center">
                <span className="-ml-3 h-6 w-6 rounded-full border border-white/10 bg-black/80" />
                <div className="mx-2 flex-1 border-t border-dashed border-white/15" />
                <span className="-mr-3 h-6 w-6 rounded-full border border-white/10 bg-black/80" />
              </div>

              {/* Stub with seats & scannable QR */}
              <div className="relative z-20 flex items-center justify-between gap-4 p-6 pt-5">
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] tracking-wider text-[var(--text-dim)] uppercase">
                    Admit {booking.seatIds.length} · Seats
                  </div>
                  <div className="mt-1 break-words text-sm font-semibold text-[var(--text)]">
                    {booking.seatIds.join(', ')}
                  </div>
                  <div className="mt-2 text-[11px] text-[var(--seat-available)]">
                    Confirmed · Present QR at entry
                  </div>
                </div>

                <div className="shrink-0 rounded-xl bg-white p-1.5 shadow-md">
                  <canvas
                    ref={qrCanvasRef}
                    aria-label={`QR code for booking ${booking.id}`}
                    className="block h-[108px] w-[108px]"
                  />
                </div>
              </div>
            </motion.article>
          </div>

          {/* Actions below card */}
          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              onClick={bookAnother}
              className="cursor-pointer rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[var(--bg-deep)] shadow-lg transition-all duration-150 hover:opacity-92 active:scale-[0.98]"
            >
              Book another
            </button>
            <button
              type="button"
              onClick={closePass}
              className="glass glass-compact glass-interactive cursor-pointer px-5 py-2.5 text-xs font-medium text-[var(--text)] [--r:12px]"
            >
              Close
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

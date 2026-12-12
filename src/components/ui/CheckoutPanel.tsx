'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { TIERS, formatPrice } from '@/config/pricing.config';
import { MOVIE, SHOWTIMES } from '@/config/showtimes.config';
import {
  getTotalForSeats,
  sortSeatIds,
  useBookingStore,
  type PaymentMethod,
} from '@/store/useBookingStore';

const PAYMENT_METHODS: readonly {
  id: PaymentMethod;
  label: string;
  subtitle: string;
  tag: string;
}[] = [
  {
    id: 'card',
    label: 'Credit / Debit Card',
    subtitle: 'Visa · Mastercard · UnionPay (•••• 4242)',
    tag: 'Instant',
  },
  {
    id: 'esewa',
    label: 'eSewa Wallet',
    subtitle: 'Digital Wallet · Quick Pay',
    tag: 'NPR',
  },
  {
    id: 'khalti',
    label: 'Khalti',
    subtitle: 'Mobile Wallet · Instant Verification',
    tag: 'NPR',
  },
  {
    id: 'fonepay',
    label: 'Fonepay QR',
    subtitle: 'Scan with any Nepali banking app',
    tag: 'QR',
  },
];

function CheckoutModalBody() {
  const selectedSeatIds = useBookingStore((s) => s.selectedSeatIds);
  const showtimeId = useBookingStore((s) => s.showtimeId);
  const paymentMethod = useBookingStore((s) => s.paymentMethod);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const setCheckoutOpen = useBookingStore((s) => s.setCheckoutOpen);
  const setPaymentMethod = useBookingStore((s) => s.setPaymentMethod);
  const confirmBooking = useBookingStore((s) => s.confirmBooking);
  const enterPass = useBookingStore((s) => s.enterPass);

  const [step, setStep] = useState<'terms' | 'payment'>('terms');
  const [agreed, setAgreed] = useState(false);
  const passTimerRef = useRef<number | null>(null);

  const activeShowtime =
    SHOWTIMES.find((st) => st.id === showtimeId) ?? SHOWTIMES[0];
  const sortedSeats = sortSeatIds(selectedSeatIds);
  const total = getTotalForSeats(sortedSeats);
  const duration = reducedMotion ? 0.01 : 0.32;

  useEffect(() => {
    return () => {
      if (passTimerRef.current !== null) {
        window.clearTimeout(passTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCheckoutOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCheckoutOpen]);

  const handlePayNow = () => {
    const confirmed = confirmBooking();
    if (!confirmed) return;

    if (passTimerRef.current !== null) {
      window.clearTimeout(passTimerRef.current);
    }

    const delayMs = reducedMotion ? 0 : 950;
    passTimerRef.current = window.setTimeout(() => {
      passTimerRef.current = null;
      enterPass();
    }, delayMs);
  };

  return (
    <motion.div
      key="checkout-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-heading"
      initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.96, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 10 }}
      transition={{ duration, ease: [0.16, 1, 0.3, 1] }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="glass glass-strong glass-noise w-full max-w-md overflow-hidden p-6 [--r:20px]"
    >
      {/* Header + step indicator */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="text-[10px] font-semibold tracking-[0.18em] text-[var(--accent)] uppercase">
            {step === 'terms' ? 'Step 1 of 2 · Review & Terms' : 'Step 2 of 2 · Payment'}
          </span>
          <h2
            id="checkout-heading"
            className="mt-1 text-lg font-semibold tracking-tight text-[var(--text)]"
          >
            {step === 'terms' ? 'Terms & Conditions' : 'Proceed to Payment'}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-dim)]">
            {MOVIE.title} · {MOVIE.format} · {activeShowtime.label}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCheckoutOpen(false)}
          aria-label="Close checkout"
          className="glass-inset glass-interactive cursor-pointer rounded-lg px-2 py-1 text-xs text-[var(--text-dim)] hover:text-[var(--text)]"
        >
          ✕
        </button>
      </div>

      {/* Order Summary */}
      <div className="glass-inset my-4 space-y-2 rounded-xl p-3.5 text-sm">
        <div className="flex items-start justify-between gap-3">
          <span className="text-xs text-[var(--text-dim)]">
            Seats ({sortedSeats.length})
          </span>
          <span className="text-right text-xs font-semibold text-[var(--seat-selected)]">
            {sortedSeats.join(', ')}
          </span>
        </div>
        <div className="flex justify-between gap-3 text-xs text-[var(--text-dim)]">
          <span>
            {TIERS.platinum.label} ({sortedSeats.length} ×{' '}
            {formatPrice(TIERS.platinum.price)})
          </span>
          <span className="tabular-nums">{formatPrice(total)}</span>
        </div>
        <div className="flex justify-between border-t border-white/[0.08] pt-2 text-sm font-semibold text-[var(--text)]">
          <span>Total Payable</span>
          <span className="tabular-nums text-[var(--accent)]">
            {formatPrice(total)}
          </span>
        </div>
      </div>

      {step === 'terms' ? (
        <div>
          <div className="max-h-36 overflow-y-auto rounded-xl border border-white/[0.08] bg-black/45 p-3.5 text-xs leading-relaxed text-[var(--text-dim)]">
            <p className="font-medium text-[var(--text)]">
              Auditorium Entry & Booking Policy
            </p>
            <ul className="mt-2 list-disc space-y-1.5 pl-4">
              <li>
                Tickets are valid strictly for the selected showtime (
                {activeShowtime.label}) and auditorium seats.
              </li>
              <li>
                Bookings cannot be cancelled or refunded within 30 minutes prior
                to screening start.
              </li>
              <li>
                Present your digital QR Ticket Pass at the auditorium entrance
                15 minutes before showtime.
              </li>
              <li>
                Demo checkout: no real financial transaction is processed in
                this frontend preview.
              </li>
            </ul>
          </div>

          <label className="glass-inset glass-interactive mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl p-3 text-xs text-[var(--text)]">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[#38bdf8]"
            />
            <span>
              I have read and agree to the{' '}
              <strong className="font-semibold text-[var(--accent)]">
                Terms &amp; Conditions
              </strong>{' '}
              for this cinema booking.
            </span>
          </label>

          <div className="mt-5 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setCheckoutOpen(false)}
              className="glass-inset glass-interactive cursor-pointer rounded-xl px-4 py-2 text-xs font-medium text-[var(--text)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!agreed || sortedSeats.length === 0}
              onClick={() => setStep('payment')}
              className="cursor-pointer rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--bg-deep)] shadow-lg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Proceed to Payment
            </button>
          </div>
        </div>
      ) : (
        <div>
          <div className="mb-2 text-[11px] font-medium tracking-wider text-[var(--text-dim)] uppercase">
            Select Payment Method
          </div>

          <div className="space-y-2" role="radiogroup" aria-label="Payment method">
            {PAYMENT_METHODS.map((method) => {
              const active = paymentMethod === method.id;
              return (
                <button
                  key={method.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setPaymentMethod(method.id)}
                  className={`glass-interactive flex w-full cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-left ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent)]/14 shadow-[0_0_0_1px_rgba(56,189,248,0.28)]'
                      : 'glass-inset'
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold text-[var(--text)]">
                      {method.label}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-dim)]">
                      {method.subtitle}
                    </div>
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--bg-deep)]'
                        : 'bg-white/10 text-[var(--text-dim)]'
                    }`}
                  >
                    {method.tag}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-5 flex items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setStep('terms')}
              className="glass-inset glass-interactive cursor-pointer rounded-xl px-4 py-2 text-xs font-medium text-[var(--text)]"
            >
              ← Back
            </button>
            <button
              type="button"
              disabled={sortedSeats.length === 0}
              onClick={handlePayNow}
              className="cursor-pointer rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--bg-deep)] shadow-lg transition-all duration-150 hover:opacity-92 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Pay {formatPrice(total)}
            </button>
          </div>
        </div>
      )}
    </motion.div>
  );
}

export function CheckoutPanel() {
  const checkoutOpen = useBookingStore((s) => s.checkoutOpen);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const setCheckoutOpen = useBookingStore((s) => s.setCheckoutOpen);

  const duration = reducedMotion ? 0.01 : 0.32;

  return (
    <AnimatePresence>
      {checkoutOpen && (
        <motion.div
          key="checkout-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration }}
          onClick={() => setCheckoutOpen(false)}
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <CheckoutModalBody key="checkout-modal-body" />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

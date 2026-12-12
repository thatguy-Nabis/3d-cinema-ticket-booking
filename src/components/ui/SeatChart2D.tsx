'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HALL } from '@/config/hall.config';
import {
  CURRENCY,
  MAX_SEATS_PER_BOOKING,
  TIERS,
  formatPrice,
  tierForRow,
} from '@/config/pricing.config';
import { ALL_SEATS, type Seat } from '@/lib/seatLayout';
import { useBookingStore } from '@/store/useBookingStore';

const EMPTY_TAKEN: readonly string[] = [];

const SEATS_BY_ROW: Map<string, Seat[]> = (() => {
  const map = new Map<string, Seat[]>();
  for (const row of HALL.rows) {
    map.set(row, []);
  }
  for (const seat of ALL_SEATS) {
    map.get(seat.row)?.push(seat);
  }
  return map;
})();

export function SeatChart2D() {
  const showtimeId = useBookingStore((s) => s.showtimeId);
  const takenIds = useBookingStore(
    (s) => s.takenByShowtime[s.showtimeId] ?? EMPTY_TAKEN,
  );
  const selectedSeatIds = useBookingStore((s) => s.selectedSeatIds);
  const confirmRippleEvent = useBookingStore((s) => s.confirmRippleEvent);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const toggleSeat = useBookingStore((s) => s.toggleSeat);
  const setHoveredSeat = useBookingStore((s) => s.setHoveredSeat);
  const showToast = useBookingStore((s) => s.showToast);

  const takenSet = useMemo(() => new Set(takenIds), [takenIds]);
  const selectedSet = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);

  const [focusedSeatId, setFocusedSeatId] = useState<string>('A15');
  const [rippleSeats, setRippleSeats] = useState<{
    ids: Set<string>;
    seq: number;
  } | null>(null);
  const [shakingSeat, setShakingSeat] = useState<{
    id: string;
    showtimeId: string;
  } | null>(null);
  const [poppingSeat, setPoppingSeat] = useState<{
    id: string;
    showtimeId: string;
  } | null>(null);
  const [deselectingSeat, setDeselectingSeat] = useState<{
    id: string;
    showtimeId: string;
  } | null>(null);
  const [announcement, setAnnouncement] = useState<string>('');

  const buttonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  // Trigger 2D expanding ring on booking confirmation
  useEffect(() => {
    if (!confirmRippleEvent || reducedMotion) return;
    const seq = confirmRippleEvent.seq;
    const ids = new Set(confirmRippleEvent.seatIds);
    const startTimer = window.setTimeout(() => {
      setRippleSeats({ ids, seq });
    }, 0);
    const clearTimer = window.setTimeout(() => {
      setRippleSeats((curr) => (curr?.seq === seq ? null : curr));
    }, 820);
    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(clearTimer);
    };
  }, [confirmRippleEvent, reducedMotion]);

  const scheduleClear = useCallback((fn: () => void, delayMs: number) => {
    const id = window.setTimeout(fn, delayMs);
    timersRef.current.push(id);
  }, []);

  const handleSeatClick = useCallback(
    (seat: Seat) => {
      setFocusedSeatId(seat.id);
      const result = toggleSeat(seat.id);

      if (result === 'taken') {
        setShakingSeat({ id: seat.id, showtimeId });
        scheduleClear(() => {
          setShakingSeat((curr) =>
            curr?.id === seat.id && curr.showtimeId === showtimeId ? null : curr,
          );
        }, 260);
        const msg = 'That seat is already taken';
        showToast(msg);
        setAnnouncement(`Seat ${seat.id} is already taken.`);
        return;
      }

      if (result === 'limit') {
        const msg = `You can select up to ${MAX_SEATS_PER_BOOKING} seats`;
        showToast(msg);
        setAnnouncement(msg);
        return;
      }

      if (result === 'selected') {
        setDeselectingSeat((curr) => (curr?.id === seat.id ? null : curr));
        setPoppingSeat({ id: seat.id, showtimeId });
        scheduleClear(() => {
          setPoppingSeat((curr) =>
            curr?.id === seat.id && curr.showtimeId === showtimeId ? null : curr,
          );
        }, 260);
        setAnnouncement(
          `Seat ${seat.id} selected. ${selectedSeatIds.length + 1} of ${MAX_SEATS_PER_BOOKING} selected.`,
        );
        return;
      }

      if (result === 'deselected') {
        setPoppingSeat((curr) => (curr?.id === seat.id ? null : curr));
        setDeselectingSeat({ id: seat.id, showtimeId });
        scheduleClear(() => {
          setDeselectingSeat((curr) =>
            curr?.id === seat.id && curr.showtimeId === showtimeId ? null : curr,
          );
        }, 220);
        setAnnouncement(
          `Seat ${seat.id} deselected. ${Math.max(0, selectedSeatIds.length - 1)} selected.`,
        );
      }
    },
    [scheduleClear, selectedSeatIds.length, showToast, showtimeId, toggleSeat],
  );

  const focusSeat = useCallback((seatId: string) => {
    setFocusedSeatId(seatId);
    buttonRefs.current.get(seatId)?.focus();
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, seat: Seat) => {
      const rowSeats = SEATS_BY_ROW.get(seat.row);
      if (!rowSeats || rowSeats.length === 0) return;

      let targetSeat: Seat | undefined;

      if (e.key === 'ArrowRight') {
        const idx = rowSeats.findIndex((s) => s.id === seat.id);
        if (idx >= 0 && idx < rowSeats.length - 1) {
          targetSeat = rowSeats[idx + 1];
        }
      } else if (e.key === 'ArrowLeft') {
        const idx = rowSeats.findIndex((s) => s.id === seat.id);
        if (idx > 0) {
          targetSeat = rowSeats[idx - 1];
        }
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const nextRowIndex =
          e.key === 'ArrowDown' ? seat.rowIndex + 1 : seat.rowIndex - 1;
        if (nextRowIndex >= 0 && nextRowIndex < HALL.rows.length) {
          const targetRowSeats = SEATS_BY_ROW.get(HALL.rows[nextRowIndex]);
          if (targetRowSeats && targetRowSeats.length > 0) {
            targetSeat = targetRowSeats.reduce((best, candidate) =>
              Math.abs(candidate.layoutCol - seat.layoutCol) <
              Math.abs(best.layoutCol - seat.layoutCol)
                ? candidate
                : best,
            );
          }
        }
      } else if (e.key === 'Home') {
        targetSeat = rowSeats[0];
      } else if (e.key === 'End') {
        targetSeat = rowSeats[rowSeats.length - 1];
      }

      if (targetSeat) {
        e.preventDefault();
        focusSeat(targetSeat.id);
      }
    },
    [focusSeat],
  );

  return (
    <section
      aria-label="2D auditorium seat chart"
      className="mx-auto flex w-full max-w-[920px] flex-col items-center px-4 pb-32 pt-6 select-none"
    >
      {/* Shared seat SVG symbol (single definition reused across all 150 seats) */}
      <svg
        aria-hidden="true"
        width="0"
        height="0"
        className="pointer-events-none absolute overflow-hidden"
      >
        <defs>
          <symbol id="cinema-seat-icon" viewBox="0 0 24 22">
            {/* Backrest */}
            <rect
              x="5.75"
              y="2.25"
              width="12.5"
              height="11"
              rx="2.2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            />
            {/* Left armrest */}
            <rect
              x="2.25"
              y="8.5"
              width="3.5"
              height="10.25"
              rx="1.4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            />
            {/* Right armrest */}
            <rect
              x="18.25"
              y="8.5"
              width="3.5"
              height="10.25"
              rx="1.4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            />
            {/* Seat cushion base */}
            <path
              d="M5.75 15.25 H18.25 M5.75 18.75 H18.25"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </symbol>
        </defs>
      </svg>

      {/* Screen indicator matching reference screenshot */}
      <div className="mb-7 flex flex-col items-center">
        <span className="mb-2 text-sm font-medium tracking-wide text-[var(--text)]">
          Screen
        </span>
        <svg
          width="360"
          height="26"
          viewBox="0 0 360 26"
          aria-hidden="true"
          className="w-[280px] sm:w-[360px]"
        >
          <defs>
            <linearGradient id="screen-arc-cyan" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#1b4353" stopOpacity="0.85" />
              <stop offset="28%" stopColor="#189ec7" />
              <stop offset="50%" stopColor="#38bdf8" />
              <stop offset="72%" stopColor="#189ec7" />
              <stop offset="100%" stopColor="#1b4353" stopOpacity="0.85" />
            </linearGradient>
            <linearGradient id="screen-arc-shade" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#17191c" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#2c2d30" stopOpacity="0.1" />
            </linearGradient>
          </defs>
          {/* Subtle underside depth shadow */}
          <path
            d="M 10 19 Q 180 5 350 19 L 356 23 Q 180 11 4 23 Z"
            fill="url(#screen-arc-shade)"
          />
          {/* Curved glowing cyan screen */}
          <path
            d="M 12 16 Q 180 2 348 16 L 343 19 Q 180 6 17 19 Z"
            fill="url(#screen-arc-cyan)"
          />
        </svg>
      </div>

      {/* Tier banner + horizontal divider */}
      <div className="mb-6 w-full">
        <div className="mb-2.5 text-center text-xs font-medium tracking-[0.08em] text-[var(--text)]/90 uppercase">
          {TIERS.platinum.label} {formatPrice(TIERS.platinum.price)}
        </div>
        <div className="h-px w-full bg-white/[0.14]" />
      </div>

      {/* 18-column grid: 1 row-letter gutter + 17 seat layout columns */}
      <div
        role="grid"
        aria-label="Cinema seats"
        className="grid w-full items-start gap-x-1.5 gap-y-1 sm:gap-x-2"
        style={{
          gridTemplateColumns: `28px repeat(${HALL.layoutColumns}, minmax(0, 1fr))`,
        }}
      >
        {HALL.rows.map((row, rowIndex) => (
          <div
            key={`row-label-${row}`}
            aria-hidden="true"
            className="flex h-7 items-center justify-center text-xs font-medium text-[var(--text-dim)]"
            style={{ gridRow: rowIndex + 1, gridColumn: 1 }}
          >
            {row}
          </div>
        ))}

        {ALL_SEATS.map((seat) => {
          const isTaken = takenSet.has(seat.id);
          const isSelected = selectedSet.has(seat.id);
          const isShaking =
            shakingSeat?.id === seat.id && shakingSeat.showtimeId === showtimeId;
          const isPopping =
            poppingSeat?.id === seat.id && poppingSeat.showtimeId === showtimeId;
          const isDeselecting =
            deselectingSeat?.id === seat.id &&
            deselectingSeat.showtimeId === showtimeId;
          const isRippling = rippleSeats?.ids.has(seat.id) ?? false;
          const tier = tierForRow(seat.row);

          const statusText = isTaken
            ? 'taken'
            : isSelected
              ? 'selected'
              : 'available';

          const colorClass = isTaken
            ? 'text-[var(--seat-taken)] cursor-not-allowed'
            : isSelected
              ? 'text-[var(--seat-selected)] cursor-pointer'
              : 'text-[var(--seat-available)] hover:text-[var(--seat-hover)] hover:-translate-y-0.5 cursor-pointer';

          const animClass = isShaking
            ? 'animate-seat-shake'
            : isPopping
              ? 'animate-seat-pop'
              : isDeselecting
                ? 'animate-seat-deselect'
                : '';

          return (
            <div
              key={seat.id}
              role="gridcell"
              className="flex h-11 flex-col items-center justify-start"
              style={{
                gridRow: seat.rowIndex + 1,
                gridColumn: seat.layoutCol + 1,
              }}
            >
              <button
                ref={(el) => {
                  if (el) {
                    buttonRefs.current.set(seat.id, el);
                  } else {
                    buttonRefs.current.delete(seat.id);
                  }
                }}
                type="button"
                tabIndex={focusedSeatId === seat.id ? 0 : -1}
                aria-label={`Seat ${seat.id}, ${tier.label}, ${CURRENCY} ${tier.price}, ${statusText}`}
                aria-pressed={isSelected}
                aria-disabled={isTaken ? true : undefined}
                onClick={() => handleSeatClick(seat)}
                onKeyDown={(e) => handleKeyDown(e, seat)}
                onMouseEnter={() => {
                  if (!isTaken) setHoveredSeat(seat.id);
                }}
                onMouseLeave={() => setHoveredSeat(null)}
                onFocus={() => setFocusedSeatId(seat.id)}
                className={`relative flex h-7 w-7 items-center justify-center rounded-md transition-[color,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${colorClass} ${animClass}`}
              >
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="animate-seat-ring pointer-events-none absolute -inset-0.5 rounded-md ring-1 ring-[var(--seat-selected)]/45"
                  />
                )}
                {isRippling && (
                  <span
                    aria-hidden="true"
                    className="animate-confirm-ripple pointer-events-none absolute inset-0 rounded-full border-2 border-[var(--seat-selected)]"
                  />
                )}
                <svg
                  className="h-[21px] w-[23px]"
                  viewBox="0 0 24 22"
                  aria-hidden="true"
                >
                  <use href="#cinema-seat-icon" />
                </svg>
              </button>

              {isSelected && (
                <span
                  aria-hidden="true"
                  className="mt-0.5 text-[11px] leading-none font-semibold tracking-tight text-[var(--text)]"
                >
                  {seat.id}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Screen-reader live region for selection & error announcements */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
    </section>
  );
}

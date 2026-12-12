'use client';

import { useMemo } from 'react';
import { HALL } from '@/config/hall.config';
import { ALL_SEATS } from '@/lib/seatLayout';
import { useBookingStore } from '@/store/useBookingStore';

const EMPTY_TAKEN: readonly string[] = [];

export function MiniMap() {
  const takenIds = useBookingStore(
    (s) => s.takenByShowtime[s.showtimeId] ?? EMPTY_TAKEN,
  );
  const selectedSeatIds = useBookingStore((s) => s.selectedSeatIds);
  const povSeatId = useBookingStore((s) => s.povSeatId);
  const isTransitioning = useBookingStore((s) => s.isTransitioning);
  const enterSeatPov = useBookingStore((s) => s.enterSeatPov);

  const takenSet = useMemo(() => new Set(takenIds), [takenIds]);
  const selectedSet = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);

  return (
    <div
      aria-label="Auditorium mini-map"
      className="glass p-2.5 [--r:16px]"
    >
      {/* Curved screen indicator */}
      <div className="mb-2 flex justify-center">
        <svg
          width="116"
          height="8"
          viewBox="0 0 116 8"
          aria-hidden="true"
          className="opacity-90"
        >
          <path
            d="M 4 6 Q 58 1 112 6"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>

      {/* 17-column grid matching ALL_SEATS (including Row J gap & overhang) */}
      <div
        className="grid gap-[3px]"
        style={{
          gridTemplateColumns: `repeat(${HALL.layoutColumns}, 7px)`,
        }}
      >
        {ALL_SEATS.map((seat) => {
          const isTaken = takenSet.has(seat.id);
          const isPov = seat.id === povSeatId;
          const isSelected = selectedSet.has(seat.id);

          return (
            <button
              key={seat.id}
              type="button"
              disabled={isTaken || isTransitioning}
              aria-disabled={isTaken ? true : undefined}
              aria-label={`Jump to seat ${seat.id}${isTaken ? ' (taken)' : ''}`}
              title={isTaken ? `${seat.id} · Taken` : seat.id}
              onClick={() => {
                if (!isTaken) enterSeatPov(seat.id);
              }}
              style={{
                gridRow: seat.rowIndex + 1,
                gridColumn: seat.layoutCol,
              }}
              className={`relative h-[7px] w-[7px] rounded-full transition-transform duration-150 ${
                isPov
                  ? 'scale-125 bg-[var(--seat-pov)] ring-2 ring-[var(--seat-pov)]/55 animate-pulse'
                  : isTaken
                    ? 'cursor-not-allowed bg-[var(--seat-taken)]/60'
                    : isSelected
                      ? 'cursor-pointer bg-[var(--seat-selected)] hover:scale-125'
                      : 'cursor-pointer bg-[var(--seat-available)]/85 hover:scale-125 hover:bg-[var(--seat-hover)]'
              }`}
            />
          );
        })}
      </div>
    </div>
  );
}

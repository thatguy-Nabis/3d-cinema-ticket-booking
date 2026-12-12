'use client';

import { MOVIE, SHOWTIMES } from '@/config/showtimes.config';
import { useBookingStore } from '@/store/useBookingStore';

export function TopBar() {
  const appState = useBookingStore((s) => s.appState);
  const showtimeId = useBookingStore((s) => s.showtimeId);
  const viewMode = useBookingStore((s) => s.viewMode);
  const webglOk = useBookingStore((s) => s.webglOk);
  const isTransitioning = useBookingStore((s) => s.isTransitioning);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const selectedCount = useBookingStore((s) => s.selectedSeatIds.length);
  const setShowtime = useBookingStore((s) => s.setShowtime);
  const setViewMode = useBookingStore((s) => s.setViewMode);
  const showToast = useBookingStore((s) => s.showToast);

  if (
    appState === 'LEADER' ||
    appState === 'DOORS' ||
    appState === 'LOBBY' ||
    appState === 'PASS'
  ) {
    return null;
  }

  const handleSelectShowtime = (id: string, label: string) => {
    if (isTransitioning || id === showtimeId) return;
    const hadSelection = selectedCount > 0;
    setShowtime(id);
    if (hadSelection) {
      showToast(`Switched to ${label} — selection cleared`);
    }
  };

  const is2DActive = viewMode === '2d' || !webglOk;

  return (
    <header
      className="pointer-events-auto sticky top-0 z-30 w-full"
      style={{
        background:
          'linear-gradient(180deg, rgba(0, 0, 0, 0.65) 0%, rgba(0, 0, 0, 0) 100%)',
      }}
    >
      <div className="mx-auto flex w-full max-w-6xl min-w-0 items-center justify-between gap-2 px-4 py-3 sm:gap-3 sm:px-6 lg:gap-4">
        {/* Left: movie title + format badge + duration (>=1100px) */}
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
          <h1 className="max-w-[140px] truncate text-sm font-semibold tracking-tight text-[var(--text)] sm:max-w-[200px] sm:text-base lg:max-w-[260px] xl:max-w-xs">
            {MOVIE.title}
          </h1>
          <span className="shrink-0 rounded-md border border-[var(--accent)]/40 bg-[rgba(12,13,16,0.85)] px-2 py-0.5 text-[11px] font-semibold tracking-wider text-[var(--accent)]">
            {MOVIE.format}
          </span>
          <span className="hidden shrink-0 text-xs text-[var(--text-dim)] min-[1100px]:inline">
            {MOVIE.duration}
          </span>
        </div>

        {/* Center: flat segmented view toggle with transform-only sliding thumb */}
        <div
          role="group"
          aria-label="View mode"
          className="relative grid shrink-0 grid-cols-2 rounded-xl border border-white/[0.08] bg-[rgba(12,13,16,0.85)] p-1"
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-lg bg-[var(--accent)] ${
              reducedMotion ? '' : 'transition-transform duration-200 ease-out'
            } ${is2DActive ? 'translate-x-full' : 'translate-x-0'}`}
          />

          <div className="group relative z-10">
            <button
              type="button"
              disabled={!webglOk || isTransitioning}
              aria-disabled={!webglOk || isTransitioning}
              aria-pressed={!is2DActive}
              onClick={() => setViewMode('3d')}
              title={!webglOk ? 'WebGL unavailable' : undefined}
              className={`w-[72px] rounded-lg py-1.5 text-center text-xs whitespace-nowrap transition-colors duration-150 sm:w-[82px] ${
                !webglOk
                  ? 'cursor-not-allowed font-medium text-[var(--text-dim)]/50'
                  : !is2DActive
                    ? 'cursor-pointer font-semibold text-[var(--bg-deep)]'
                    : 'cursor-pointer font-medium text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              3D Hall
            </button>
            {!webglOk && (
              <span
                role="tooltip"
                className="pointer-events-none absolute left-1/2 top-full z-40 mt-2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/10 bg-[#0c0d10]/95 px-2.5 py-1 text-[11px] text-[var(--text)] opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100"
              >
                WebGL unavailable
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={isTransitioning}
            aria-pressed={is2DActive}
            onClick={() => setViewMode('2d')}
            className={`relative z-10 w-[72px] cursor-pointer rounded-lg py-1.5 text-center text-xs whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60 sm:w-[82px] ${
              is2DActive
                ? 'font-semibold text-[var(--bg-deep)]'
                : 'font-medium text-[var(--text-dim)] hover:text-[var(--text)]'
            }`}
          >
            2D Chart
          </button>
        </div>

        {/* Right: compact showtime select (<900px) & pill buttons (>=900px) */}
        <div className="relative flex shrink-0 items-center min-[900px]:hidden">
          <select
            aria-label="Select showtime"
            disabled={isTransitioning}
            value={showtimeId}
            onChange={(e) => {
              const chosen = SHOWTIMES.find((st) => st.id === e.target.value);
              if (chosen) handleSelectShowtime(chosen.id, chosen.label);
            }}
            className="cursor-pointer appearance-none rounded-full border border-[var(--accent)] bg-[rgba(12,13,16,0.85)] py-1.5 pl-3 pr-7 text-xs font-medium text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {SHOWTIMES.map((st) => (
              <option
                key={st.id}
                value={st.id}
                className="bg-[#0c0d10] text-[var(--text)]"
              >
                {st.label}
              </option>
            ))}
          </select>
          <svg
            aria-hidden="true"
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            className="pointer-events-none absolute right-2.5 text-[var(--accent)]"
          >
            <path
              d="M4 6l4 4 4-4"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <div
          role="group"
          aria-label="Showtimes"
          className="hidden shrink-0 items-center gap-1 min-[900px]:flex lg:gap-1.5"
        >
          {SHOWTIMES.map((st) => {
            const active = st.id === showtimeId;
            return (
              <button
                key={st.id}
                type="button"
                disabled={isTransitioning}
                aria-pressed={active}
                onClick={() => handleSelectShowtime(st.id, st.label)}
                className={`cursor-pointer rounded-full border bg-[rgba(12,13,16,0.85)] px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60 lg:px-3 ${
                  active
                    ? 'border-[var(--accent)] text-[var(--accent)]'
                    : 'border-white/[0.08] text-[var(--text-dim)] hover:border-white/25 hover:text-[var(--text)]'
                }`}
              >
                {st.label}
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}

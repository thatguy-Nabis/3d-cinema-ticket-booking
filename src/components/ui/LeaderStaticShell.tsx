import { INTRO } from '@/config/intro.config';

const SPROCKET_HOLE_COUNT = 6;

/**
 * Server-rendered initial film-countdown leader shell (A1).
 * Paints black background, 16:9 film frame, sprockets, crosshair, and rings
 * at FCP before any client JS downloads or hydrates.
 */
export function LeaderStaticShell() {
  return (
    <div
      id="leader-static-shell"
      aria-hidden="true"
      className="fixed inset-0 z-[54] flex select-none items-center justify-center overflow-hidden bg-black"
    >
      <div className="relative z-10 flex aspect-video w-[min(94vw,calc(94dvh*16/9))] items-stretch justify-between overflow-hidden">
        {/* Left sprocket column */}
        <div className="relative w-[10.8%] shrink-0 overflow-hidden bg-black px-[1.3%] py-[2%]">
          <div className="flex h-[150%] flex-col justify-between">
            {Array.from({ length: SPROCKET_HOLE_COUNT }, (_, idx) => (
              <div
                key={`ssr-sp-l-${idx}`}
                className="h-[11.2%] w-full rounded-[14%] bg-[#e9e9e9] shadow-[inset_0_2px_4px_rgba(0,0,0,0.45)]"
              />
            ))}
          </div>
        </div>

        {/* Central mid-grey film frame */}
        <div
          className="relative my-[1.8%] flex-1 overflow-hidden rounded-[3.4%] shadow-[inset_0_0_28px_rgba(0,0,0,0.55)]"
          style={{
            background:
              'radial-gradient(ellipse at center, #747474 0%, #636363 58%, #4d4d4d 100%)',
          }}
        >
          <div className="pointer-events-none absolute inset-y-0 left-[calc(50%-1px)] w-[1.5px] bg-[#222]/70" />
          <div className="pointer-events-none absolute inset-x-0 top-[calc(50%+1px)] h-[1.5px] bg-[#222]/70" />

          <svg
            viewBox="0 0 1200 900"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <g style={{ filter: 'blur(0.3px)' }}>
              <circle
                cx="600"
                cy="450"
                r="369"
                fill="none"
                stroke="#f4f4f4"
                strokeWidth="6.5"
              />
              <circle
                cx="600"
                cy="450"
                r="297"
                fill="none"
                stroke="#f4f4f4"
                strokeWidth="6.5"
              />
              <text
                x="600"
                y="458"
                textAnchor="middle"
                dominantBaseline="central"
                fill="#161616"
                fillOpacity="0.92"
                fontSize="370"
                fontWeight="800"
                style={{ fontFamily: 'var(--font-sans), Inter, sans-serif' }}
              >
                {INTRO.countdownFrom}
              </text>
            </g>
          </svg>
        </div>

        {/* Right sprocket column */}
        <div className="relative w-[10.8%] shrink-0 overflow-hidden bg-black px-[1.3%] py-[2%]">
          <div className="flex h-[150%] flex-col justify-between">
            {Array.from({ length: SPROCKET_HOLE_COUNT }, (_, idx) => (
              <div
                key={`ssr-sp-r-${idx}`}
                className="h-[11.2%] w-full rounded-[14%] bg-[#e9e9e9] shadow-[inset_0_2px_4px_rgba(0,0,0,0.45)]"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

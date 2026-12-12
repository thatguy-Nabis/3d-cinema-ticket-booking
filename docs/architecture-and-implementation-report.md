# 3D Cinema Seat Booking Website — Architecture & Implementation Report

> Comprehensive technical and visual design reference for the current implementation in `d:\Projects\3d-cinema-ticket-booking`.

---

## 1. Product Overview & End-to-End Flow

This project is a **frontend-only, single-auditorium 3D cinema ticket booking experience** with a fully functional **2D seat-chart fallback path**. All state lives strictly in memory for the active page load (no backend, no `localStorage`, no `sessionStorage`, no cookies, no IndexedDB, and no runtime API calls).

### Primary User Journey
1. **LOBBY (`appState = 'LOBBY'`)**:
   - The camera opens at the front-left of the dark 3D auditorium facing `+z` across all 10 rising rows of seats, with slow ambient drift (`56 s` cycle) while the curved cinema screen plays a trailer projection.
   - `LobbyHero` presents the movie title, `IMAX LASER` format badge, duration, showtime pills, and **`Choose Seats`** (`LOBBY → MAP`) plus **`2D Chart`**.
2. **MAP (`appState = 'MAP'`)**:
   - **3D Hall (`viewMode = '3d'`)**: Elevated front-center stadium view facing all 150 seats (`A15–A1` in front to `J15–J1` in back). Users can drag-orbit slowly with weighted inertia, smoothly zoom in/out with momentum wheel damping, hover seats for live price/status tooltips, or click an available seat.
   - **2D Chart (`viewMode = '2d'`)**: Charcoal `#3b3b3d` chart matching [screenshot.png](file:///d:/Projects/3d-cinema-ticket-booking/docs/screenshot.png), synchronized 1:1 with the same Zustand store and smoothed with Lenis wheel scrolling.
3. **SEAT_POV (`appState = 'SEAT_POV'`)**:
   - Clicking an available seat in 3D `MAP` (or clicking **`Preview Seat in 3D`** from the 2D `CartBar`) triggers a smooth `2.7 s` Steadicam crane arc into that seat's exact `eye` position facing `-z` toward the curved screen (`60°` FOV).
   - House and key lights dim smoothly over `2.2 s` while the 4 Hz dynamic screen-bounce light illuminates the seats ahead.
   - Inside POV, users can pan their head (`±55°` horizontal, `±25°` vertical via slow pointer drag or `Shift`/`Alt` + Arrow keys), glide laterally along the row (`← Prev` / `Next →` or plain `ArrowLeft` / `ArrowRight`, skipping taken seats and Row J's gap), jump to any available seat via the 17-column corner `MiniMap`, toggle opt-in audio, toggle seat selection, or click **`Checkout (N)`**.
4. **Terms & Conditions → Payment (`CheckoutPanel`)**:
   - Clicking `Continue` in `CartBar` or `Checkout (N)` in `PovHud` opens the two-step obsidian modal while completely locking background 3D orbit, zoom, head-look, and seat picking:
     - **Step 1 (Terms & Conditions)**: Order summary, auditorium entry policy, required agreement checkbox, and **`Proceed to Payment`**.
     - **Step 2 (Payment Page)**: Payment method selector (`Credit / Debit Card`, `eSewa Wallet`, `Khalti`, `Fonepay QR`) and **`Pay NPR …`**.
5. **Confirm Ripple → Ticket Pass (`PASS`)**:
   - Confirming payment calls `confirmBooking()`, moving selected seats into `takenByShowtime`, clearing the cart, and firing a **`1.15 s` 3D ripple wave** (or `780 ms` 2D expanding ring) across the auditorium before transitioning to `PASS` (`1.4 s` dimmed lights + `1.8 s` camera pull-back).
   - `TicketPass` displays a tilt-reactive (`±10°` spring + moving specular highlight) digital ticket stub with a scannable QR code (`qrcode`) encoding the booking JSON, plus **`Book another`** and **`Close`**.

### Key Design Evolutions from the Initial Draft Spec
- **Removed 3D reception & manual form-filling**: Replaced the Phase 5 reception room/hand-delivered paper form with a streamlined **Terms & Conditions → Payment method** modal (`CheckoutPanel.tsx`).
- **Front-facing initial auditorium view**: Updated `LOBBY` and `MAP` poses so the user looks from the front of the hall toward all 10 rising rows (`+z`), and row-letter markers on riser fronts face `-z` to match.
- **Direct select-to-POV**: Selecting an available seat in 3D `MAP` immediately transitions into that seat's `SEAT_POV` facing the screen.
- **Flipped projector cone**: Corrected the projector light cone so its narrow `0.12 m` apex sits at the projection booth window and widens to `2.75 m` toward the screen with a directional gradient texture.
- **3-light semi-realistic rig & material polish**: Added procedural upholstery bump mapping, woven carpet texture, warm wall sconces, screen ambient halo, and a front-angled sculpting `DirectionalLight` (within the 3-light ceiling).
- **Modal background locks & smooth controls**: Blocked background pointer/wheel bleed-through behind modals, added Lenis smooth scroll in 2D view, slowed 3D mouse drag, added custom momentum wheel zoom, and implemented level-horizon spherical `(yaw, pitch)` Steadicam crane arcs.

---

## 2. Tech Stack & Directory Structure

### Dependencies (`package.json`)
| Layer | Package | Version |
|---|---|---|
| Framework | `next` (App Router + Turbopack), `react`, `react-dom` | `^16.5.1`, `^19.3.1` |
| Language & Styling | `typescript` (`strict: true`), `tailwindcss`, `@tailwindcss/postcss` | `^6.0.3`, `^4.3.5` |
| 3D Engine | `three`, `@react-three/fiber`, `@react-three/drei` | `^0.187.0`, `^9.8.2`, `^10.7.9` |
| 3D Choreography | `gsap`, `@gsap/react` | `^3.15.1`, `^2.1.2` |
| 2D UI Motion | `motion` (`motion/react`) | `^15.0.2` |
| Smooth Scroll (2D) | `lenis` | installed runtime dep |
| State Management | `zustand` | `^5.1.0` |
| QR Generation | `qrcode`, `@types/qrcode` | installed runtime + types |
| Lint & Tests | `eslint`, `eslint-config-next`, `vitest` | `^9.39.5`, `^16.5.1`, `^5.1.2` |

### File Inventory
```text
docs/
  architecture-and-implementation-report.md
  cinema-booking-spec.md
  screenshot.png
public/media/
  CREDITS.md
src/
  app/
    globals.css
    layout.tsx
    page.tsx
  config/
    hall.config.ts
    media.config.ts
    palette.config.ts
    pricing.config.ts
    showtimes.config.ts
  lib/
    easing.ts
    quality.ts
    rng.ts
    seatLayout.ts
    seatNavigation.ts
  store/
    useBookingStore.ts
  hooks/
    useAmbientAudio.ts
    useLenis.ts
    useReducedMotion.ts
    useVideoTexture.ts
  components/
    scene/
      builders/
        createChairGeometry.ts
        createScreenGeometry.ts
        createTextures.ts
      CameraRig.tsx
      Enclosure.tsx
      Hall.tsx
      Lighting.tsx
      Scene.tsx
      SceneErrorBoundary.tsx
      Screen.tsx
      Seats.tsx
    ui/
      CartBar.tsx
      CheckoutPanel.tsx
      CinemaApp.tsx
      DebugOverlay.tsx
      LobbyHero.tsx
      MiniMap.tsx
      PovHud.tsx
      SceneLoader.tsx
      SeatChart2D.tsx
      TicketPass.tsx
      Toast.tsx
      TopBar.tsx
tests/
  bookingFlow.test.ts
  chairGeometry.test.ts
  quality.test.ts
  rng.test.ts
  seatLayout.test.ts
  seatNavigation.test.ts
```

---

## 3. Visual Design System & Styling

### Color Palette (`src/config/palette.config.ts` & `src/app/globals.css`)
All tokens are defined both as TypeScript constants (`PALETTE`) for 3D materials/canvas drawing and as CSS custom properties (`:root`) for 2D/UI styling:

| Token | Hex | Purpose |
|---|---|---|
| `--bg-ui` (`bgUi`) | `#3b3b3d` | 2D seat chart background (matches `docs/screenshot.png`) |
| `--bg-deep` (`bgDeep`) | `#050507` | Velvet screen masking, canvas clear background, deep shadows |
| `--bg-hall` (`bgHall`) | `#0c0d10` | Auditorium walls and ceiling base |
| `--seat-available` (`seatAvailable`) | `#1abc9c` | Available seat (teal) |
| `--seat-hover` (`seatHover`) | `#5ff2d3` | Hovered seat highlight |
| `--seat-selected` (`seatSelected`) | `#f5e642` | Selected / in-cart seat (yellow) |
| `--seat-pov` (`seatPov`) | `#38bdf8` | Active POV seat (pulsing cyan) |
| `--seat-taken` (`seatTaken`) | `#4a4d52` | Taken seat (muted desaturated grey) |
| `--accent` (`accent`) | `#38bdf8` | IMAX cyan: LEDs, primary buttons, screen arc |
| `--accent-warm` (`accentWarm`) | `#f59e0b` | Warm amber architectural wall sconces & optional LED variant |
| `--text` (`text`) | `#e8eaed` | Primary UI text |
| `--text-dim` (`textDim`) | `#8b8f96` | Secondary labels and 2D row letters |

### Typography & Motion Styling (`src/app/layout.tsx`, `src/app/globals.css`)
- **Self-hosted Google Fonts** via `next/font/google`: `Inter` (`--font-sans`) and `Caveat` (`--font-handwriting`). Zero runtime `<link>` font requests.
- **Obsidian Glass Surfaces**: Cards and HUD bars use translucent dark obsidian backgrounds (`bg-[#0b0d12]/80` to `bg-[#151821]/95`), `backdrop-blur-md`/`xl`, thin `1px` `border-white/10`–`border-white/15` borders, and subtle specular inner top edges (`inset_0_1px_0_rgba(255,255,255,0.08)`).
- **2D Keyframe Animations**:
  - `.animate-seat-pop`: `250 ms` (`1 → 1.08 → 1`) on selection.
  - `.animate-seat-deselect`: `200 ms` (`1.04 → 0.94 → 1`) on deselection.
  - `.animate-seat-shake`: `250 ms` (`±3 px` horizontal shake) on taken seat click.
  - `.animate-seat-ring`: `2.2 s` infinite glow ring around selected seats.
  - `.animate-confirm-ripple`: `780 ms` expanding ring on booking confirmation.
  - All keyframe animations are disabled under `@media (prefers-reduced-motion: reduce)`.

---

## 4. Configuration Architecture (`src/config/`)

### Auditorium Geometry (`hall.config.ts`)
- **Base Constants (`HALL`, 1 unit = 1 meter)**:
  - `rows`: `['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']` (`A` front, `J` back)
  - `layoutColumns`: `17`, `centerColumn`: `8` (`x = 0` centerline)
  - `seatPitchX`: `0.68`, `rowPitchZ`: `1.35`, `riserRise`: `0.38`, `frontRowZ`: `5.5`
  - `cushionHeight`: `0.45` (top of cushion above riser)
  - `eyeHeightAboveRiser`: `1.18`, `headrestTopAboveRiser`: `1.14` (tuned for §8.6)
  - `sideMargin`: `1.4`, `backMargin`: `2.2`, `ceilingHeight`: `8.5`
  - `seatBlockWidth`: `10.2` (`15 * 0.68`)
  - `screenWidthRatio`: `0.70`, `screenAspect`: `2.39`, `screenBottomAboveRowA`: `1.4`, `screenCurveDepth`: `0.6`
- **Derived Constants (`HALL_DERIVED`)**:
  - `screenWidth`: `7.14 m`, `screenHeight`: `~2.9874 m`, `screenCenterY`: `~2.8937 m`
  - `rowJOverhangRight`: `1.36 m` (`2 * 0.68`)
  - `roomWidth`: `14.36 m` (`10.2 + 2.8 + 1.36`), `roomDepth`: `19.85 m` (`5.5 + 9*1.35 + 2.2`)
- **Camera Containment (`HALL_INTERIOR_BOUNDS`)**:
  - `minX: -5.95`, `maxX: +7.31`, `minY: 1.15`, `maxY: 7.55`, `minZ: 1.20`, `maxZ: 19.20`
- **Camera Poses (`CAMERA_POSES`)**:
  - `lobby`: `position: [-3.8, 4.2, 1.85]`, `target: [0.6, 2.0, 10.6]`, `fov: 50`
  - `map`: `position: [0.6, 5.3, 1.35]`, `target: [0.6, 1.9, 9.2]`, `fov: 58`
  - `povFov`: `60`

### Pricing, Showtimes & Media
- `pricing.config.ts`: `CURRENCY = 'NPR'`, `TIERS.platinum = { id: 'platinum', label: 'PLATINUM', price: 560 }`, `tierForRow(_row)` function, `MAX_SEATS_PER_BOOKING = 8`, `formatPrice(amount)` (`NPR 1,120.00`).
- `media.config.ts`: `VIDEO_SRC = '/media/placeholder.mp4'`.
- `showtimes.config.ts`: `MOVIE = { title: 'Placeholder Feature', format: 'IMAX LASER', duration: '2h 28m', videoSrc: VIDEO_SRC }`, and 3 seeded `SHOWTIMES`: `st-1630` (`4:30 PM`, seed `104729`), `st-1915` (`7:15 PM`, seed `224737`), `st-2200` (`10:00 PM`, seed `350377`).

---

## 5. Seat Engine, Seeded RNG & Spatial Math (`src/lib/`)

### Coordinate System & Single Seat Generator (`seatLayout.ts`)
- **Axes**: Screen center at `(0, screenCenterY, 0)` facing `+z` toward the audience; `+x` = viewer's right when facing the screen (`-z`); `+y` = up; `+z` = toward the back wall.
- **`generateSeats()`** is the sole source of truth for all 150 seats (`ALL_SEATS`, `SEAT_BY_ID`):
  - **Rows A–I**: `layoutCol` `1..15`, `number = 16 - layoutCol` (seat `15` leftmost at col `1`, seat `1` rightmost at col `15`).
  - **Row J**: `layoutCol ∈ {1..4, 7..17}` (`15` seats; 2-slot walkway gap at cols `5–6`; 2-seat right overhang at cols `16–17`). `number = 16 - layoutCol` for cols `1–4`, `18 - layoutCol` for cols `7–17`.
  - **Coordinates**:
    - `x = (layoutCol - 8) * 0.68`
    - `y = rowIndex * 0.38`
    - `z = 5.5 + rowIndex * 1.35`
    - `eye = { x, y: y + 1.18, z }`
    - `povTarget = { x: 0, y: screenCenterY, z: 0 }`

| Seat | x (m) | y (m) | z (m) |
|---|---|---|---|
| `A8` | `0.00` | `0.00` | `5.50` |
| `A1` | `+4.76` | `0.00` | `5.50` |
| `A15` | `-4.76` | `0.00` | `5.50` |
| `J15` | `-4.76` | `3.42` | `17.65` |
| `J1` | `+6.12` | `3.42` | `17.65` |

### Seeded Pre-Taken Seats (`rng.ts`, `seatLayout.ts`)
- `mulberry32(seed)` produces deterministic 32-bit floats in `[0, 1)`.
- `generateTakenSeats(seats, seed, 45)` performs weighted sampling without replacement for **45 seats (30%)** using center-weighted Gaussian probability:
  `w = exp(-(dx² / (2 * 3.5²))) * exp(-(dr² / (2 * 3²))) + 0.35`, where `dx = layoutCol - 8` and `dr = rowIndex - 4.5`.

### Spatial Navigation & Spherical Interpolation (`seatNavigation.ts`, `easing.ts`)
- `findAdjacentAvailableSeat(currentSeatId, direction, takenIds)`: scans along the same row sorted by `layoutCol`, skipping taken seats and Row J's gap (`J12 ↔ J11`), returning `null` at row edges.
- `clampPositionToHall(pos)`: clamps coordinates in-place to `HALL_INTERIOR_BOUNDS`.
- `directionToYawPitch`, `shortestAngleDelta(fromRad, toRad, tieBreakSign)`, `yawPitchToDirection`: level-horizon spherical look helpers used so 180° crane turns rotate smoothly without roll or midpoint inversion.
- `CAMERA_TIMINGS` (`easing.ts`): `LOBBY_TO_MAP: 2.1 s`, `TO_POV: 2.7 s`, `POV_TO_MAP: 2.2 s`, `LATERAL_GLIDE: 0.85 s`, `CROSS_ROW_ARC: 1.75 s`, `TO_PASS: 1.8 s`, `REDUCED_DURATION: 0.08 s`, `EASE_FLIGHT: 'power2.inOut'`, `EASE_GLIDE: 'sine.inOut'`.

### Adaptive Quality Evaluator (`quality.ts`)
- `QUALITY_CONFIG` tiers:
  - `high`: `dpr: [1, 1.5]`, `bounceHz: 4`, `ledGlowMode: 'full'`, `videoAnimated: true`
  - `medium`: `dpr: 1`, `bounceHz: 2`, `ledGlowMode: 'simple'`, `videoAnimated: true`
  - `low`: `dpr: 0.75`, `bounceHz: 0`, `ledGlowMode: 'off'`, `videoAnimated: false`
- `QualityEvaluator` ignores `frameloop="demand"` idle gaps `> 0.25 s`, steps down `high → medium` (`< 45 FPS` for `2 s`), `medium → low` (`< 30 FPS` for `2 s`), triggers 2D fallback (`< 24 FPS` in `low` for `5 s`), and upgrades only after `5 s` of `>= 52 FPS` with a `20 s` cooldown.

---

## 6. Global State Machine (`src/store/useBookingStore.ts`)

Single in-memory Zustand store shared by 2D, 3D, MiniMap, CartBar, CheckoutPanel, and TicketPass:
- **Session**: `appState` (`'LOBBY' | 'MAP' | 'SEAT_POV' | 'PASS'`, defaults to `'LOBBY'` in WebGL and `'MAP'` in 2D fallback), `isTransitioning`, `viewMode` (`'3d' | '2d'`), `quality`, `reducedMotion`, `webglOk`, `sceneReady`, `qualityFallbackNotice`, `houseLightsMode` (`'map' | 'pov' | 'pass'`), `perfStats`.
- **Showtime**: `showtimeId`, deterministic initial `takenByShowtime`, `setShowtime(id)` (clears selection & exits `SEAT_POV` to `MAP` if active POV seat becomes taken).
- **Selection & Events**: `selectedSeatIds` (max `8`), `hoveredSeatId`, `povSeatId`, `lastSelectedSeatId`, `seatAnimEvent`, `confirmRippleEvent`, `povBumpEvent`.
- **Navigation Actions**: `goToLobby()`, `goToMap()`, `enterSeatPov(seatId)`, `stepPovSeat(direction)` — all guarded by `isTransitioning` so overlapping flights cannot happen.
- **Checkout & Pass**: `checkoutOpen` (clears `hoveredSeatId` on open), `paymentMethod` (`'card' | 'esewa' | 'khalti' | 'fonepay'`), `booking` (`CIN-XXXXXX`), `confirmBooking()`, `enterPass()`, `bookAnother()` (keeps `takenByShowtime` intact in memory), `closePass()`.

---

## 7. 3D Scene Architecture & Procedural Builders (`src/components/scene/`)

### Persistent `<Canvas>` (`Scene.tsx`, `SceneErrorBoundary.tsx`)
- Loaded via `next/dynamic(..., { ssr: false })` inside `CinemaApp.tsx` and mounted **once** (`position: fixed; inset: 0`), toggled visually with `visibility` + `pointerEvents` when switching `3D Hall | 2D Chart` so WebGL context is never destroyed.
- Configured with `frameloop="demand"`, `shadows={false}`, `dpr={QUALITY_CONFIG[quality].dpr}`, `gl={{ antialias: true, powerPreference: 'high-performance', stencil: false }}`.
- `SceneWarmup` executes `gl.compile(scene, camera)` and `gl.render(scene, camera)` on mount behind `SceneLoader`, eliminating first-flight shader hitches.
- Handles `webglcontextlost` (1.2 s restore grace window before graceful 2D fallback) and wraps the canvas in `SceneErrorBoundary`.

### Procedural Chair Geometry (`createChairGeometry.ts`)
- Exports `createChairGeometry(variant: 'standard' | 'wide')` and `CHAIR_CUSHION_BOTTOM_Y = 0.33`.
- Built from `RoundedBoxGeometry` (`segments = 1`) and `BoxGeometry` merged via `mergeGeometries` (parts: floor plate, pedestal, seat cushion, under-pan, `12°`/`18°` tilted backrest + rigid rear shell, sculpted headrest aligned exactly to `HALL.headrestTopAboveRiser`, and two armrests + supports).
- Origin sits at cushion bottom-center, facing `-z`.
- Vertex colors paint frame parts linear `#1a1b1f` and cushions/headrest `#ffffff` so a single `InstancedMesh` material multiplies `vertexColors * instanceColor` cleanly in one draw call.

### Curved Screen & Video / Canvas Projection (`Screen.tsx`, `createScreenGeometry.ts`, `useVideoTexture.ts`)
- `createCurvedScreenGeometry`: `32×8` plane bent parabolically (`z += 0.6 * (x / halfWidth)²`) with a `0.42 m` matte velvet masking surround (`#050507`), low stage apron, and soft additive ambient screen spill halo (`createScreenHaloTexture()`).
- `HomePage` (`src/app/page.tsx`) checks `fs.existsSync` at render time for `public/media/placeholder.mp4`.
- `useVideoTexture` plays the MP4 (`requestVideoFrameCallback` invalidation) if present, or falls back seamlessly to a `512×214` (`2.39:1`) 24 fps animated HTML5 Canvas trailer projection (`quality === 'low'` renders a still frame). Automatically pauses when `document.hidden` or `appState === 'PASS'`.

### Auditorium Enclosure & Textures (`Enclosure.tsx`, `createTextures.ts`)
- Carpeted floor & 9 instanced stepped risers (`createCarpetTexture()`), instanced riser LED strips, 20 walkway step lights, 16 angled side acoustic panels, 14 vertical wall LED strips + additive glow halos (tier-scaled), 14 warm amber architectural sconces, 14 ceiling acoustic baffles, back-wall closed doorway + `EXIT` sign (`createExitSignTexture()`), projection booth window, and merged row-letter mesh (`A`–`J` on both ends, facing `-z` toward the front camera, 1 draw call).
- **Projector Beam Cone**: Open-ended `CylinderGeometry(2.75, 0.12, length, 28, 1, true)` oriented from the booth window (`-Y`, `0.12 m` apex) widening toward the screen (`+Y`, `2.75 m` radius), textured with `createProjectorBeamTexture()` (`AdditiveBlending`, `depthWrite: false`).

### 3-Light Rig (`Lighting.tsx`)
Strictly **3 real-time lights** and **0 shadow maps**:
1. **House `HemisphereLight`**: `#a6c0e0` sky / `#18120e` ground (`MAP: 0.68`, `PASS: 0.16`, `POV: 0.08`).
2. **Screen-bounce `PointLight`**: `(0, screenCenterY + 0.25, 2.3)`, sampling the active screen source onto a `16×9` offscreen canvas at `4 Hz` (`high`), `2 Hz` (`medium`), or fixed `#38bdf8` (`low`) and lerping color/intensity smoothly.
3. **Sculpting Cinema Key `DirectionalLight`**: `[3.4, 7.6, 3.0]`, warm-neutral `#f6ebdc` (`MAP: 0.92`, `PASS: 0.18`, `POV: 0.06`), GSAP-faded alongside the hemisphere light (`2.2 s` to POV, `1.5 s` to MAP, `1.4 s` to PASS).

### Instanced Seats, Picking & Confirm Ripple (`Seats.tsx`)
- **3 InstancedMeshes**: 150 chairs (`createChairGeometry('standard')` + `createFabricBumpTexture()`), 150 baked radial contact shadows (`createContactShadowTexture()`), and 8 yellow selection glow rings (`createSelectionRingTexture()`).
- **Picking**: Active only when `viewMode === '3d' && appState === 'MAP' && !isTransitioning && !checkoutOpen`. Enforces a **`5 px` click-vs-drag threshold** so orbiting never triggers accidental clicks. Clicking an available seat selects it and calls `enterSeatPov(seat.id)`.
- **Animations**: GSAP per-instance select pop (`+8%`), deselect dip (`-6%`), taken-seat shake (`±0.02 m`, `250 ms` + toast), `1.5 s` cyan pulse on active POV seat, and the **`1.15 s` single-tween confirm-booking ripple wave** sweeping outward across all 150 seats (`Float32Array` pre-computed distances, zero per-frame allocations).

---

## 8. Camera Choreography & Smooth Scroll (`CameraRig.tsx`, `useLenis.ts`)

- **`MAP` Orbit & Damped Scroll Zoom**:
  - `OrbitControls` constrained to front-facing azimuth (`π ± π/3.2`), polar (`0.55..1.38`), `enablePan={false}`, `rotateSpeed={0.38}`, `dampingFactor={0.045}`, and clamped inside `HALL_INTERIOR_BOUNDS`.
  - `enableZoom={false}` replaced by a custom non-passive `wheel` zoom exponentially damped in `useFrame` (`1 - Math.exp(-6.0 * dt)`) over `4.8 m..10.2 m`, stopping `invalidate()` once settled.
- **Steadicam View Flights**:
  - `MAP ↔ SEAT_POV` (`2.7 s` in, `2.2 s` out) combines an inward-sweeping 3-point `CatmullRomCurve3` crane arc (`±1.15 m` X, `+1.15 m` Y) with level-horizon spherical `(yaw, pitch)` interpolation so turning 180° from the front seats toward the screen never dips or flips.
  - `SEAT_POV` lateral glide (`0.85 s`), cross-row arc (`1.75 s`), row-end bump (`±0.03 m`), and `PASS` pull-back (`1.8 s`, `+1.4 m` back, `+0.45 m` rise).
- **`SEAT_POV` Look Controls & §8.6 Headrest Framing**:
  - Pointer drag (`0.0014` H / `0.0012` V) and `Shift`/`Alt` + Arrow keys (`4.5°` steps) clamped to `±55°` yaw and `±25°` pitch with `6.5` exponential damping. Paused whenever `checkoutOpen === true`.
  - `eyeHeightAboveRiser = 1.18 m` and `headrestTopAboveRiser = 1.14 m` frame row-ahead headrests in the bottom `12–15%` band across rows D–G without occluding the screen bottom edge for any row B–J.
- **2D Smooth Scroll (`useLenis.ts`)**:
  - Active strictly when `show2DChart && !reducedMotion && !checkoutOpen && appState !== 'PASS'` (`lerp: 0.065`, `wheelMultiplier: 0.85`), leaving 3D wheel zoom and locked modals undisturbed.

---

## 9. 2D Chart, UI Overlays & Opt-In Audio (`src/components/ui/`, `src/hooks/`)

- **`SeatChart2D.tsx`**: Charcoal `#3b3b3d` grid matching [screenshot.png](file:///d:/Projects/3d-cinema-ticket-booking/docs/screenshot.png) — curved cyan `Screen` arc, `PLATINUM NPR 560.00` + divider, single `<svg><symbol>` armchair outline reused 150 times via `<use>`, 18-column CSS grid (row-letter gutter + `17` `layoutCol`s), zero-layout-shift selected IDs underneath icons, roving-tabindex arrow-key navigation (jumping Row J's gap), `aria-label` / `aria-pressed` / `aria-disabled="true"` (preserving shake + toast on taken clicks), and `aria-live="polite"` announcements.
- **`LobbyHero.tsx`**, **`TopBar.tsx`**, **`CartBar.tsx`**, **`Toast.tsx`**, **`SceneLoader.tsx`**: Obsidian glass overlays (`AnimatePresence`) with `pointer-events-none` passthrough wrappers and transition locking.
- **`MiniMap.tsx` & `PovHud.tsx`**: 17-column interactive mini-map mirroring Row J's gap & overhang, `← Prev` / `Next →` steppers, `Select this seat`, opt-in speaker toggle (`useAmbientAudio.ts` Web Audio drone or `<video>` unmute), `Checkout (N)`, `Back to Map`, `Esc` exit, and `2.5 s` idle auto-fade to `35%` opacity.
- **`CheckoutPanel.tsx`**: Full-screen `pointer-events-auto` backdrop stopping pointer/wheel events from reaching the 3D scene; Step 1 Terms & Conditions (`agree` checkbox required) → Step 2 Payment Method (`card`, `esewa`, `khalti`, `fonepay`) → `Pay NPR …` → ripple → `TicketPass`.
- **`TicketPass.tsx`**: `pointer-events-auto` backdrop locking background 3D; `useSpring` 3D card tilt (`±10°`) with moving radial specular sheen, payment method & booking ID display, and `<canvas>` QR code rendered via `QRCode.toCanvas`.
- **`DebugOverlay.tsx` (`?debug=1`)**: Dev telemetry (FPS, draw calls, triangles, textures, geometries), quality tier override (`high | medium | low`), camera state jump buttons (`LOBBY`, `MAP`, `A1/A8/A15/E8/J1/J8/J15`), house-light toggle (`L`), and WebGL fallback simulation.

---

## 10. Performance, Privacy & Verification Summary

- **Architecture Guardrails**:
  - 150 seats in 1 `InstancedMesh` (`createChairGeometry` stays `< 150k` triangles across all 150 instances).
  - Max 3 lights, 0 shadow maps, 0 postprocessing passes, all procedural textures `≤ 512 px`, `dpr` capped at `1.5`, `frameloop="demand"`, GPU resources disposed on unmount.
  - Zero `localStorage`, `sessionStorage`, cookies, IndexedDB, external 3D models, or runtime network fetches (`Select-String` verified 0 occurrences in `src/`).
- **Automated Test Suite (`npm test`, 6 files / 24 tests passing)**:
  - `tests/seatLayout.test.ts` (5 tests): 150 unique IDs, rows A–I & Row J gap/overhang, §5.3 verification coordinates, `eye` & `povTarget`.
  - `tests/rng.test.ts` (5 tests): `mulberry32` determinism, 45 taken seats, per-showtime distinctness, center clustering.
  - `tests/chairGeometry.test.ts` (1 test): merged `position`/`normal`/`color` attributes, `< 150k` instance triangles, exact headrest height alignment.
  - `tests/quality.test.ts` (3 tests): idle gap ignoring, `high → medium → low → 2D` downgrade chain, `20 s` upgrade cooldown.
  - `tests/seatNavigation.test.ts` (8 tests): lateral skip & Row J gap, `HALL_INTERIOR_BOUNDS` & front-facing poses, §8.6 headrest framing band (`12–15%`), spherical `(yaw, pitch)` round-trip & `180°` shortest-angle delta.
  - `tests/bookingFlow.test.ts` (2 tests): booking confirmation, ripple event, `paymentMethod` persistence on pass, QR payload & PNG generation, `bookAnother()` memory retention, 2D-only fallback flow.
- **Build & Lint Status**: `npm run lint` (0 errors, 0 warnings) and `npm run build` (`next build` + strict TypeScript check, 0 errors) both pass cleanly.

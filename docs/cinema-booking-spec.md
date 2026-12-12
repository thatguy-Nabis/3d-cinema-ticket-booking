# 3D Cinema Seat Booking Website: Implementation Specification

> **Audience:** an AI coding agent (Antigravity) that will build this project from scratch.
> **Read this entire document before writing any code.** Every section is a requirement unless it is explicitly marked *optional* or *stretch*.
> A reference screenshot of the 2D seat chart (`reference-seat-chart.png`) accompanies this document. When this document and the screenshot disagree on 2D visuals, **the screenshot wins**.

---

## 0. How you must work (read first)

1. **Work strictly phase by phase** (Phase 1 → Phase 5). At the end of each phase, stop, summarize what you built, run the phase checklist, and **wait for approval** before starting the next phase.
2. **Do not invent features.** If something is not in this document, do not add it. If something is ambiguous, pick the simplest interpretation, note the assumption in your phase summary, and continue. Do not stall on small ambiguities.
3. **Do not skip the "Do NOT" lists.** They exist because past builds went wrong in exactly those ways.
4. **Never download or import 3D model files** (`.glb`, `.gltf`, `.obj`, `.fbx`). All geometry is generated in code. The only external media asset is one placeholder video file.
5. **Every phase must leave the app in a runnable, bug-free state.** No half-wired features, no console errors, no TODO-stubs that crash.
6. **Performance is a feature.** The experience must never stutter or hitch (see §6). If a feature threatens that, simplify the feature and tell me.
7. **TypeScript strict mode.** No `any`. No unused code. Small, named, commented modules.

---

## 1. Product vision

A frontend-only, single-auditorium **3D cinema ticket booking experience**. The user:

1. Lands in a dark 3D cinema hall with a trailer playing on the screen (**LOBBY**).
2. Browses all 150 seats in 3D or in a flat 2D chart (**MAP**).
3. Selects seats, and can preview the exact first-person view from any seat with realistic house-light dimming and screen glow (**SEAT_POV**).
4. Books at a **3D reception desk**: a hand slides a paper form across the desk, and the user types into the form itself (**RECEPTION**).
5. Receives an interactive, tilt-reactive digital ticket pass (**PASS**).

**Scope guardrails (v1):**
- **No backend.** All state lives **in memory for a single page load**. No `localStorage`, no cookies, no API calls. A page reload resets everything (taken seats are regenerated from a fixed seed, so the hall looks identical each reload).
- **No mobile optimization** in v1. Desktop browsers only. (It must not crash on mobile, but do not design for it.)
- **No admin panel, no payments, no real data model.** Prices and showtimes come from static config objects (§4).
- **Booking rules are minimal:** selection limit and "taken seats cannot be selected". Nothing else.

---

## 2. Tech stack (fixed)

| Layer | Technology |
|---|---|
| Framework | Next.js (App Router), TypeScript (strict), Tailwind CSS |
| 3D | `three`, `@react-three/fiber`, `@react-three/drei` |
| 3D choreography | `gsap`, `@gsap/react` (`useGSAP` hook) |
| 2D UI motion | `motion` (import from `motion/react`, Framer Motion) |
| State | `zustand` |
| QR code | `qrcode` (small library; the only permitted extra runtime dependency, used in Phase 4) |
| Tests | `vitest` (only for pure logic: seat generator, seeded RNG; see Phase 1) |

Use the latest mutually compatible versions (React 19 pairs with R3F v9). Use `npm`. Mark all 3D components `"use client"` and load the `<Canvas>` wrapper with `next/dynamic` and `ssr: false`.

**Do not add other runtime dependencies** without asking. In particular: no physics engines, no postprocessing libraries, no UI component kits.

---

## 3. Visual identity

### 3.1 Palette (define as CSS variables **and** a TS constants file; keep them in sync)

| Token | Hex | Use |
|---|---|---|
| `--bg-ui` | `#3b3b3d` | 2D chart background (matches screenshot charcoal) |
| `--bg-deep` | `#050507` | Velvet masking, deepest blacks |
| `--bg-hall` | `#0c0d10` | Walls / ceiling base |
| `--seat-available` | `#1abc9c` | Available seat (teal, as in screenshot) |
| `--seat-hover` | `#5ff2d3` | Hover brighten |
| `--seat-selected` | `#f5e642` | Selected / in cart (yellow, as in screenshot) |
| `--seat-pov` | `#38bdf8` | Active POV seat (pulsing cyan) |
| `--seat-taken` | `#4a4d52` | Taken (dim, desaturated) |
| `--accent` | `#38bdf8` | IMAX cyan: LEDs, buttons, screen glow in 2D |
| `--accent-warm` | `#f59e0b` | Optional warm gold LED variant, reception lamp |
| `--text` | `#e8eaed` | Primary text |
| `--text-dim` | `#8b8f96` | Secondary text, row letters |

### 3.2 Typography
- UI font: a clean geometric sans via `next/font/google` (e.g. Inter or Manrope). `next/font` self-hosts at build time.
- Handwriting font (for typed text on the paper form): one free handwriting font (e.g. Caveat) via `next/font/google`.
- No fonts loaded from a runtime CDN link tag.

### 3.3 Mood
Dark, cinematic, calm. UI overlays are translucent dark glass (`backdrop-blur`, 60–70% black) with thin 1px borders in `rgba(255,255,255,0.08)`. Motion is smooth and eased (no bouncy cartoon physics except the tiny seat "pop").

---

## 4. Configuration objects (single source of truth; no magic numbers elsewhere)

Create `src/config/` with typed, exported constants. Everything below must be referenced from config, never duplicated.

### 4.1 `hall.config.ts`: geometry constants (1 unit = 1 meter)

```ts
export const HALL = {
  rows: ['A','B','C','D','E','F','G','H','I','J'],   // A = front, J = back
  layoutColumns: 17,          // layout slots used by the grid (see §5.3)
  centerColumn: 8,            // layout column that sits at x = 0 (screen centerline)
  seatPitchX: 0.68,           // center-to-center spacing between seats
  rowPitchZ: 1.35,            // depth between rows
  riserRise: 0.38,            // each row steps up by this
  frontRowZ: 5.5,             // distance from screen plane (z=0) to row A
  cushionHeight: 0.45,        // top of cushion above its riser surface
  eyeHeightAboveRiser: 1.20,  // POV camera height above riser surface (tunable, see §8.6)
  headrestTopAboveRiser: 1.10,// tunable, see §8.6
  sideMargin: 1.4,            // walkway + panels between seat block and side wall
  backMargin: 2.2,            // distance from last row to back wall
  ceilingHeight: 8.5,         // above row A floor level
  seatBlockWidth: 15 * 0.68,  // = 10.2 (derived; do not hardcode elsewhere)
  screenWidthRatio: 0.70,     // screen width = 70% of seatBlockWidth ≈ 7.14
  screenAspect: 2.39,         // 2.39:1 widescreen
  screenBottomAboveRowA: 1.4, // bottom edge of screen above row A floor level
  screenCurveDepth: 0.6,      // parabolic wrap depth at the screen edges
} as const;
```
Derived values (compute in code, do not hand-type): screen width ≈ 7.14 m, screen height ≈ 2.99 m, screen center Y ≈ `screenBottomAboveRowA + height/2`, room width = `seatBlockWidth + 2*sideMargin + (J-row overhang, see §5.3)`, room depth = `frontRowZ + 9*rowPitchZ + backMargin`.

### 4.2 `pricing.config.ts`
```ts
export const CURRENCY = 'NPR';
export const TIERS = {
  platinum: { id: 'platinum', label: 'PLATINUM', price: 560 },
} as const;
export const tierForRow = (_row: string) => TIERS.platinum;   // v1: every seat is Platinum
export const MAX_SEATS_PER_BOOKING = 8;
```
The 2D chart shows the tier banner exactly like the screenshot: `PLATINUM NPR 560.00` (price with 2 decimals) above the seat block with a thin divider line. Keep `tierForRow` as a function so tiers can later vary by row without refactoring. The chair builder (§8.2) must support a `variant: 'standard' | 'wide'` parameter even though v1 only uses `'standard'`.

### 4.3 `showtimes.config.ts`
A static list of 3 showtimes (e.g. 4:30 PM, 7:15 PM, 10:00 PM) for a single placeholder movie. Each has an `id`, `label`, and a numeric `seed` (used for the pre-taken seat pattern). Movie config: placeholder title (e.g. "Placeholder Feature"), format badge (e.g. "IMAX LASER"), duration text, and `videoSrc`.

### 4.4 `media.config.ts`
```ts
export const VIDEO_SRC = '/media/placeholder.mp4';   // swap this one line to change the trailer
```
Place a royalty-free / Creative-Commons placeholder clip at `public/media/placeholder.mp4` (**720p, 24–30 fps, H.264, ≤ 15 MB, muted by default, looping**). If the file is missing or fails to load, fall back automatically to an **animated HTML5 Canvas projection** (soft moving gradient/particle field in cinematic colors) so the screen is never blank and nothing throws. Document which clip you used and its license in `public/media/CREDITS.md`.

---

## 5. Seat layout and coordinate system

### 5.1 Axes
- Screen center sits at **x = 0, z = 0**. The screen plane is `z = 0`, facing **+z** (toward the audience).
- **+x = the viewer's right** when seated and facing the screen (camera looking toward −z). **+y = up.** **+z = toward the back of the hall.**

### 5.2 The 2D reference layout (matches the screenshot exactly)
- 10 rows, **A (front, top of chart) → J (back, bottom of chart)**. Row letters are shown on the **left** of the chart in dim text.
- Rows **A–I: 15 continuous seats, no aisles.**
- **Seat numbering runs right-to-left**: **seat 1 is the rightmost**, seat 15 the leftmost (as in the screenshot: `A15` far left, `A1` far right).
- **Row J is special** (copy the screenshot): it occupies layout columns 1–4, then a **two-slot gap** (columns 5–6, a back-row walkway), then columns 7–17. Columns 16–17 are two extra end seats that **overhang to the right** of the A–I block. J still has exactly **15 seats**. **Total seats = 150.**
- Selected seats show their label (e.g. `A12`) under the icon, as in the screenshot.

### 5.3 Single seat-generator function (critical)
Create **one pure function** `generateSeats(): Seat[]` in `src/lib/seatLayout.ts`. **Every consumer (2D chart, 3D hall, mini-map, selection logic, tests) reads from its output.** No other code may compute seat positions.

```ts
type Seat = {
  id: string;            // "A12"
  row: string;           // "A"
  rowIndex: number;      // 0..9
  number: number;        // 1..15 (right-to-left)
  layoutCol: number;     // 1..17 (left-to-right slot in the 2D grid)
  position: { x: number; y: number; z: number };   // seat cushion center in 3D (y = riser surface height)
  eye: { x: number; y: number; z: number };        // POV camera position
  povTarget: { x: number; y: number; z: number };  // default look-at point = screen center (0, screenCenterY, 0)
  tierId: string;
};
```

**Rules:**
- Rows A–I: `layoutCol` 1..15, `number = 16 − layoutCol`.
- Row J: `layoutCol ∈ {1,2,3,4, 7,8,…,17}`. `number = 16 − layoutCol` for cols 1–4; `number = 18 − layoutCol` for cols 7–17. (J1 is at col 17, J11 at col 7, J12 at col 4, J15 at col 1.)
- `x = (layoutCol − centerColumn) * seatPitchX` (so seat 8 in rows A–I, layout col 8, is exactly `x = 0`).
- `z = frontRowZ + rowIndex * rowPitchZ`.
- `y = rowIndex * riserRise` (riser surface height; row A = 0).
- `eye = { x, y: y + eyeHeightAboveRiser, z }`.

**Verification values (must hold; assert in unit tests):**
| Seat | x | y | z |
|---|---|---|---|
| A8 | 0.00 | 0.00 | 5.50 |
| A1 | +4.76 | 0.00 | 5.50 |
| A15 | −4.76 | 0.00 | 5.50 |
| J15 | −4.76 | 3.42 | 17.65 |
| J1 | +6.12 | 3.42 | 17.65 |

Also assert: 150 unique ids, rows A–I have 15 seats, J has 15 seats with no seat in layout cols 5–6.

### 5.4 Pre-taken seats (seeded, deterministic)
- Implement a small seeded PRNG (`mulberry32`) in `src/lib/rng.ts`.
- For each showtime, pick **exactly 45 seats (30%)** as taken using weighted sampling without replacement, seeded by the showtime's `seed`.
- Weight each seat by closeness to the hall's center: `w = exp(−(dx²/(2·3.5²))) · exp(−(dr²/(2·3²)))` plus a base weight of 0.35 so edges are not empty, where `dx` is the layout-column distance from col 8 and `dr` is the row-index distance from 4.5.
- Same showtime → identical pattern on every reload. Different showtimes → different patterns.
- Taken seats at load **do not animate**; they simply appear taken.

---

## 6. Performance budget (hard requirements)

The experience must feel smooth on integrated GPUs, Apple Silicon, and mid-range laptops.

| Area | Budget |
|---|---|
| Frame rate | 60 FPS target on mid-range integrated GPU / Apple Silicon; **30 FPS hard floor** on older hardware |
| Camera flights | **Zero hitches.** Pre-warm shaders and textures before the first flight (use `renderer.compile` / render one frame offscreen at load behind a branded loader) |
| Draw calls | < 100 total |
| Triangles | < 300k total |
| Textures | All ≤ 1024 px. Procedural canvas textures ≤ 512 px unless required |
| Real-time lights | **Maximum 3** (see §8.5). **No real-time shadows.** Use emissive materials, baked-looking gradient "contact shadow" decals under seats, and light-cone meshes instead |
| Pixel ratio | `dpr` capped at 1.5 (default range `[1, 1.5]`) |
| Antialiasing | `antialias: true` on the renderer is fine; **no postprocessing passes** (no bloom, SSAO, DOF). Fake glow with additive emissive planes/sprites |
| Video | 720p, ≤ 30 fps. Pause when tab hidden (`visibilitychange`) and when the PASS modal fully covers the scene |
| Memory | Dispose geometries/materials/textures on unmount. No per-frame allocations (no `new Vector3()` inside `useFrame`; reuse temp objects) |
| Seats | **All 150 seats in a single `InstancedMesh`** (1–2 draw calls). Per-seat color and scale via `instanceColor` and instance matrices only |

**Render-on-demand:** use `<Canvas frameloop="demand">` and call `invalidate()` only when something changes: an active GSAP tween, pointer interaction, or a new video frame (use `video.requestVideoFrameCallback` to invalidate at the video's own ~24 fps, not 60). When nothing moves, the GPU idles.

**Adaptive quality (automatic, never user-facing):** use drei `<PerformanceMonitor>` (or equivalent) with three tiers stored in the Zustand store (`quality: 'high' | 'medium' | 'low'`):
- `high`: dpr up to 1.5, live screen-bounce sampling at 4 Hz, all LED glow planes.
- `medium`: dpr 1.0, bounce sampling 2 Hz, LED glow planes simplified.
- `low`: dpr 0.75, bounce light fixed color, video replaced by a still poster frame.
Step **down** after ~2 s of sustained FPS below 45 (high→medium) or below 30 (medium→low). Step up only after 5+ s of sustained good FPS, at most once per 20 s (avoid oscillation). If `low` still averages < 24 FPS for 5 s, **fall back to the 2D chart** with a small, polite notice ("3D view paused to keep things smooth").

**WebGL failure fallback:** if WebGL context creation fails, `webglcontextlost` fires and doesn't restore, or an unrecoverable 3D error is caught by an error boundary, show the **2D seat chart** as a fully functional booking path (2D → checkout panel → pass). The app must never show a blank screen.

**Reduced motion:** honor `prefers-reduced-motion: reduce`: camera moves become instant cuts (or ≤150 ms fades), no ripples, no shakes, no stamp thump, the reception form appears immediately.

---

## 7. State machine and global state

### 7.1 App states
`LOBBY → MAP → SEAT_POV → RECEPTION → PASS` (plus allowed back-transitions: `SEAT_POV → MAP`, `RECEPTION → MAP`, `PASS → LOBBY` via "Book another").
Transitions are **locked while a camera animation is running** (store flag `isTransitioning`); ignore or queue conflicting inputs so users can never trigger overlapping flights.

### 7.2 Zustand store (`src/store/useBookingStore.ts`), single source of truth
Split into slices for clarity, but one store:
- **session:** `appState`, `isTransitioning`, `viewMode: '3d' | '2d'`, `quality`, `reducedMotion`, `webglOk`
- **showtime:** `showtimeId`, `takenByShowtime: Record<showtimeId, string[]>`
- **selection:** `selectedSeatIds: string[]`, `hoveredSeatId | null`, `povSeatId | null`, actions `toggleSeat(id)` (enforces `MAX_SEATS_PER_BOOKING` and rejects taken seats; returns a result so the UI can show a toast / shake), `clearSelection()`
- **checkout:** `formData { name, phone, email, signature }`, `booking: Booking | null` (`{ id, seatIds, showtimeId, total, customer, createdAt }`), action `confirmBooking()` (moves selected seats into `takenByShowtime`, clears selection, generates a booking id like `CIN-7K3Q9X`)
- **audio:** `trailerSoundOn: boolean` (default `false`)
Both the 2D chart, 3D hall, mini-map, and cart read and write **only** this store. Derive totals with selectors (no duplicated state).

### 7.3 Suggested folder structure
```
src/
  app/                    layout.tsx, page.tsx, globals.css
  config/                 hall, pricing, showtimes, media, palette
  lib/                    seatLayout.ts, rng.ts, easing.ts, quality.ts
  store/                  useBookingStore.ts
  components/
    scene/                Scene.tsx (persistent Canvas), Hall.tsx, Screen.tsx, Seats.tsx,
                          Enclosure.tsx, Lighting.tsx, CameraRig.tsx, Reception/*
    scene/builders/       createChairGeometry.ts, createScreenGeometry.ts, ... (pure geometry factories)
    ui/                   LobbyHero.tsx, TopBar.tsx, SeatChart2D.tsx, CartBar.tsx, PovHud.tsx,
                          MiniMap.tsx, CheckoutPanel.tsx (Phase 4 stand-in), TicketPass.tsx, Toast.tsx
  hooks/                  useReducedMotion.ts, useVideoTexture.ts, useQualityMonitor.ts
tests/                    seatLayout.test.ts, rng.test.ts
public/media/             placeholder.mp4, CREDITS.md
```

---

## 8. 3D scene specification

### 8.1 Persistent canvas
One `<Canvas>` mounted **once**, full viewport (`100dvh`), `position: fixed; inset: 0`, behind all UI. It is **never unmounted or re-created** between states (this prevents WebGL re-init flashes). React UI overlays sit above it (`z-index`), and pointer events pass through empty overlay regions (`pointer-events: none` on containers, `auto` only on interactive children).

Show a branded loader (dark screen, small cyan progress bar) until geometry is built, the first frame has rendered, and shaders are pre-compiled.

### 8.2 Procedural cinema chair: `createChairGeometry(variant)`
- Lives in `src/components/scene/builders/createChairGeometry.ts`, **a single exported function returning one merged `BufferGeometry`** (use `BufferGeometryUtils.mergeGeometries`). This is the **swap point**: if a model file is ever wanted later, only this function changes.
- Parts (standard variant, meters): seat cushion (~0.58 w × 0.12 h × 0.55 d, rounded edges), tilted backrest (~0.58 w × 0.70 h × 0.10 d, **tilt ≈ 12°**), sculpted headrest (~0.34 w × 0.20 h, slightly curved/rounded, top of headrest at `headrestTopAboveRiser`), two slim armrests (~0.05 w × 0.05 h × 0.50 d), a dark base/pedestal. Use rounded boxes (e.g. `RoundedBoxGeometry` from three examples/drei) with low segment counts (≤ 3) to protect the triangle budget.
- `'wide'` variant (not used in v1, but must exist): width 0.70, backrest tilt 18°, subtle accent trim.
- Color model: the **frame is dark** (`#1a1b1f`); the **cushion/backrest face is tinted via `instanceColor`** to show seat status. To make only the cushion take the status color, bake a per-vertex color attribute (cushion+backrest face vertices = white, frame vertices = dark) and multiply with `instanceColor`, so a single draw call still shows a dark frame with a colored seat.
- Orientation: the chair faces **−z** (toward the screen). Origin at the cushion's bottom-center.
- Add a thin, cheap "contact shadow": one instanced dark radial-gradient quad (`transparent`, `depthWrite: false`) under each chair.

### 8.3 Seats: `InstancedMesh` behavior
- One `InstancedMesh` with `count = 150`, instance matrices set once from `generateSeats()`; update `instanceColor` and per-instance scale only when status changes (`instanceMatrix.needsUpdate` / `instanceColor.needsUpdate`, then `invalidate()`).
- Status → color: available `--seat-available`; hover `--seat-hover`; selected `--seat-selected`; active POV `--seat-pov` (pulsing); taken `--seat-taken`.
- **Picking:** use R3F pointer events on the instanced mesh (`event.instanceId` → seat). **Click vs. drag threshold: ignore a click if the pointer moved more than 5 px between `pointerdown` and `pointerup`** (so orbiting never selects a seat accidentally). Pointer cursor on available seats; `not-allowed` on taken seats.
- **Hover label:** drei `<Html>` (distance-culled, one instance only, repositioned to the hovered seat) showing `A12 · PLATINUM · NPR 560` (or `A12 · Taken`). Do not render 150 labels.
- Taken seat click → a tiny horizontal shake (±0.02 m, ~250 ms) on that instance plus a toast ("That seat is already taken"). Selection over the limit → toast ("You can select up to 8 seats").

### 8.4 Auditorium enclosure
All procedural boxes/planes (instance repeated parts):
- **Room:** width/depth/height derived from config (§4.1); dark charcoal walls (`--bg-hall`), matte materials (`roughness ≥ 0.9`).
- **Curved screen:** width = 70% of seat block width, aspect 2.39:1, a plane whose vertices are bent into a gentle parabola (`z += curveDepth * (x/halfWidth)²` toward the audience... the screen wraps *toward* the viewers at its edges). Surrounded by a **matte velvet masking border** (`#050507`, ~0.4 m thick, non-reflective) and a low dark stage apron at the base.
- **Screen content:** video texture (§4.4) with `toneMapped: false` so it glows. Muted by default; audio toggle is a Phase 4 feature.
- **Side walls:** angled matte acoustic panels separated by thin vertical LED strips (emissive `--accent` cyan; make a subtle warm gold variant available via a constant). LED strips are emissive meshes, not lights.
- **Ceiling:** parallel dark acoustic baffles/ribs running across the room (instanced boxes).
- **Risers:** each row sits on a stepped concrete riser (dark boxes), with a **thin emissive LED strip along each riser's front edge**, and **row letters (A–J) as emissive text planes** (canvas-drawn texture) on the riser fronts at both ends of each row, so dark rows stay legible.
- **Side walkways:** 1.4 m margin along both walls with matching step lights.
- **Back wall:** a **doorway** (≈ 1.2 m wide × 2.4 m high) centered behind row J's two-slot gap (layout cols 5–6, x ≈ −1.7), with a small glowing `EXIT` sign. This is the camera's route to the reception in Phase 5. In Phases 1–4 it is just a dark doorway with a closed dark door plane.
- **Projection booth:** small dark box high on the back wall above row J with a lit window, plus a **faint translucent light cone** (additive material, very low opacity, `depthWrite: false`) from the window toward the top of the screen.

### 8.5 Lighting (max 3 real-time lights; no shadows)
1. **House lights:** one `HemisphereLight` (sky cool-white, ground dark). **MAP mode ≈ 40% of "full"** (choose absolute intensities so the hall looks crisp but moody: every seat, riser and row letter clearly visible). **SEAT_POV mode ≈ 5%**: GSAP dims it over **1.2 s** (`power2.inOut`); leaving POV brings it back over **0.8 s**. PASS/RECEPTION values are set in their phases.
2. **Screen-bounce light:** one `PointLight` (or `SpotLight`) in front of the screen aimed at the audience, color sampled from the video. Every 250 ms (4 Hz; 2 Hz at medium quality) draw the video to a tiny offscreen canvas (16×9), average the pixels, and **lerp** the light color/intensity toward the result (smooth, never flickering). Intensity scales with house-light dimming so the screen "bounce" feels stronger in darkness. In `low` quality: fixed color.
3. **Spare light (Phase 5 only):** a warm `PointLight` over the reception desk. It is off (intensity 0) in the hall.
Everything else (LED strips, row letters, exit sign, booth window, screen glow) is **emissive material**. Fake the soft glow of emissive strips with a thin additive plane/gradient sprite, not extra lights.

### 8.6 POV framing tuning knobs
`eyeHeightAboveRiser` and `headrestTopAboveRiser` (in `hall.config.ts`) are **tunable** so that, in `SEAT_POV` at the default look direction for the middle rows (D–G), the tops of the headrests of the row directly ahead appear along the **bottom ~12–15% of the viewport** (a foreground "depth frame" that gives natural parallax when the user pans). Row A has no row ahead, so no headrests. Tune the two values by screenshot until this holds, **but never let a headrest hide the screen's bottom edge**. Report final values.

---

## 9. Camera choreography (GSAP)

All camera motion is driven by GSAP timelines (`useGSAP`), writing to the R3F camera, and calling `invalidate()` on update. Maintain **one `CameraRig` component** that owns the camera and exposes `goTo(state)`. Kill/overwrite active tweens on new transitions. Respect `isTransitioning` and reduced-motion.

| State | Position / behavior | FOV |
|---|---|---|
| **LOBBY** | Near the back corner, high. **Slow ambient drift** (gentle ±0.4 m sine-wave position + tiny look-at sway, ~40 s loop). Screen plays muted trailer loop | 48° |
| **MAP** | **Elevated 3/4 wide view** over the whole 10×15 hall. Constrained orbit/zoom via drei `OrbitControls` (clamped polar angle, clamped azimuth ±60°, min/max distance, pan disabled, damping on). Disable OrbitControls during transitions | 45° |
| **SEAT_POV** | Camera at `seat.eye`, looking at `seat.povTarget` by default. Custom look controls: dragging (pointer) or arrow-keys-with-modifier pans the head, **clamped to ±55° horizontal and ±25° vertical relative to the default look direction**, with damping and auto-ease back to default after ~3 s idle is **not** required (do not add it). Transition in: 1.6 s `power3.inOut` flight; house lights dim concurrently over 1.2 s | 60° |
| **RECEPTION** | See Phase 5 | 50° |
| **PASS** | Camera gently pulls back (e.g. 1.5 m away + slight rise over 1.4 s) and the room dims behind the ticket modal | 50° |

**FOV changes** are tweened with the position (update projection matrix per frame during the tween).

**Lateral seat-to-seat gliding:** inside SEAT_POV, `← Prev Seat` / `Next Seat →` buttons and the **←/→ arrow keys** glide the camera **sideways along the current row at eye height** (0.5 s `power2.inOut`, tweening `x` only, plus `lookAt` re-aim), instead of flying up and back down. "←" moves toward the viewer's left (decreasing x). **Skip taken seats and the row-J walkway gap**; if there is no seat in that direction, do a tiny "bump" nudge (±0.03 m) and do nothing else. Jumping to a *different row* (via the mini-map or the 2D chart) uses a short arc flight (up, over, down) of ~1.2 s.

---

## 10. UI specification

### 10.1 Global layout
- **Top bar (MAP and beyond):** left: movie title + format badge; center: segmented toggle **`3D Hall | 2D Chart`** (both views read/write the same store); right: showtime pills (3 showtimes; switching showtime swaps the taken-seat set and clears the current selection).
- **Cart bar (bottom center, appears when ≥ 1 seat is selected):** selected seat chips (`A12 ✕`), count, **total** (`NPR 1,120.00`), and a primary **`Book` / `Continue`** button. Selected seats also show an optional **`Preview Seat in 3D`** action (opens SEAT_POV for that seat).
- All overlays: translucent dark glass, rounded-xl, subtle borders. Use Framer Motion (`motion/react`) for enter/exit (`AnimatePresence`), ≤ 300 ms.

### 10.2 LOBBY hero overlay
Translucent hero card (left side, vertically centered): movie title, format badge (`IMAX LASER`), duration, showtime pills, and a primary **`Choose Seats`** button that triggers LOBBY → MAP. Fades out on transition.

### 10.3 2D seat chart (`SeatChart2D`), **match the screenshot**
- Background `--bg-ui`. At the top, a small **curved cyan screen symbol** (gradient arc, `#38bdf8` → darker) with the text `Screen` above it.
- Below, a centered tier banner `PLATINUM NPR 560.00` (small caps, letter-spaced) with a thin horizontal divider line spanning the chart width.
- Rows A–J top to bottom; row letters in the left gutter (`--text-dim`); seat icons are **the cinema-chair glyph in the screenshot** (an outlined armchair icon: backrest on top, two armrests, cushion), drawn as an inline SVG component (one `<symbol>` reused with `<use>`). States: available (teal outline), selected (yellow, label under it), taken (grey, no hover, `aria-disabled`), hover (lighter teal + slight lift).
- Row J renders with the two-slot gap and the two right-hand overhang seats, exactly as in the screenshot. Grid positions come from `layoutCol` of `generateSeats()`.
- Seat icons have a selection animation (§11). Clicking a seat toggles it. A selected seat shows its id label (e.g. `A12`) under it.
- **Accessibility:** each seat is a `<button>` with `aria-label="Seat A12, Platinum, NPR 560, available"` (or `taken` / `selected`), `aria-pressed` for selection, `disabled`/`aria-disabled` for taken. Roving-tabindex **arrow-key navigation** across the grid. An `aria-live="polite"` region announces selection changes and limit errors.

### 10.4 SEAT_POV HUD (auto-minimized corner layout, so the view stays immersive)
- **Top-left:** seat badge (`A12 · PLATINUM`), with `← Prev` and `Next →` steppers.
- **Bottom-right:** the **10×15 corner mini-map** (small, translucent, drawn from `generateSeats()`; the active seat is a **pulsing dot**; clicking any available seat in the mini-map jumps there per §9; taken seats dim), a **trailer-audio toggle** (speaker icon; **opt-in**, default OFF), and a **`Back to Map`** button.
- **Bottom-center:** a small `Select this seat` / `Selected ✓` button to toggle the current seat's cart status without leaving POV.
- HUD fades to ~35% opacity after 2.5 s of no pointer movement and returns to 100% on movement.
- `Esc` = Back to Map.

---

## 11. Animations catalog (all must be performant, per-instance color/scale only)

1. **Select (3D + 2D):** teal → yellow over ~200 ms; quick scale "pop" (+8%, settles in ~250 ms); while in the cart, a soft, slow glow ring pulses under the seat (3D: a single shared instanced additive ring quad per selected seat, max 8 at once; 2D: CSS ring). Deselect plays in reverse.
2. **Taken seat click:** tiny horizontal shake (±0.02 m in 3D; ±3 px in 2D, ~250 ms) + toast. No selection.
3. **Confirm-booking ripple (the main moment, Phase 4):** on booking confirmation, each booked seat flashes bright; a **ripple of light travels outward** from each booked seat across neighboring seats (a color/scale wave on the instanced seats, driven by one GSAP tween over a single progress value and a distance-from-origin falloff), then the seats settle into the **taken** look over ~1 s. In 2D: an expanding ring from each seat, then the icon dims. Reduced motion: instant color change.
4. **Taken seats at load:** no animation.
5. **Active POV seat:** gentle cyan pulse (opacity/emissive sine, ~1.5 s period).
6. **House-light dimming:** §8.5.

---

## 12. Phased build plan

> Complete and verify each phase against its checklist **before** moving on. At the end of each phase, give a short summary: what was built, assumptions made, how to run it, and any known limitations.

### Phase 1: Foundation, seat engine, 2D chart

**Build:**
1. Scaffold Next.js (App Router) + TS strict + Tailwind; install the stack from §2 (Phase 1 only needs `zustand`, `motion`, `vitest`; install the 3D/GSAP packages as well so the project is ready). Set up palette tokens (CSS vars + TS constants), fonts, and the config files in §4.
2. Implement `generateSeats()`, the seeded RNG, and the pre-taken seat generator (§5).
3. Implement the Zustand store (§7.2) with seats selection, showtime switching, and per-showtime taken sets.
4. Build the **2D seat chart exactly like the screenshot**, the top bar (showtime pills, `3D Hall | 2D Chart` toggle visible but the 3D option disabled with a tooltip "Coming in Phase 2"), the cart bar, toasts, and a **stand-in checkout panel** (a simple modal listing seats + total with a `Confirm` button that calls `confirmBooking()` and shows a plain confirmation).
5. 2D animations from §11 (select, deselect, taken-click shake).
6. Unit tests for `generateSeats()` (the verification table in §5.3, counts, J-gap, numbering), the RNG (determinism), and the taken-seat generator (exactly 45 seats, deterministic, different per showtime).

**Do NOT:** build any 3D, add `localStorage`, add backend calls, or hardcode seat positions anywhere except `generateSeats()`.

**Definition of done:**
- [ ] `npm run dev`, `npm run build`, `npm run lint` and `npm test` all pass with no warnings.
- [ ] 2D chart visually matches the screenshot (layout, colors, icons, row J shape, labels under selected seats, tier banner).
- [ ] Seat 1 is rightmost, seat 15 leftmost; ids and numbering match §5.3.
- [ ] ~30% of seats are taken, clustered toward the center, identical on reload; switching showtime changes the pattern.
- [ ] Selecting up to 8 seats works; the 9th shows a toast; taken seats can't be selected and shake on click.
- [ ] Totals are correct (`count × 560`, formatted `NPR 1,120.00`).
- [ ] Keyboard navigation and screen-reader labels work in the 2D chart.
- [ ] Confirming a booking marks seats taken in the chart (in memory) and clears the selection.

---

### Phase 2: Procedural 3D auditorium, lighting, picking

**Build:**
1. The persistent `<Canvas>` (§8.1) with branded loader, `frameloop="demand"`, dpr cap, WebGL-failure fallback to the 2D chart, and an error boundary.
2. All geometry from §8.2–§8.4: chair builder, instanced seats, curved screen + velvet border, side acoustic panels + LED strips, ceiling baffles, risers + LED edges + row letters, walkways, back wall with doorway and EXIT sign, projection booth + light cone. Seats positioned strictly from `generateSeats()`.
3. Video texture with canvas-animation fallback (§4.4); pause on hidden tab; `requestVideoFrameCallback`-driven invalidation.
4. Lighting (§8.5): house hemisphere light + screen-bounce light with 4 Hz color sampling. GSAP house-light dimming function (`setHouseLights('map' | 'pov', duration)`) ready to use (call it from a temporary debug key until Phase 3).
5. Seat status colors, hover brighten, single hover label, **3D picking with the 5 px click-vs-drag threshold**, select/deselect/taken-shake animations (§11), shared with the store so **3D and 2D stay in sync** (selecting in one instantly reflects in the other).
6. Enable the `3D Hall | 2D Chart` toggle. In this phase the 3D camera is a temporary fixed elevated view with `OrbitControls` (proper choreography is Phase 3).
7. Adaptive quality system and FPS monitor (§6) with a dev-only FPS overlay toggled by `?debug=1`.

**Do NOT:** use any model files, real-time shadows, postprocessing, more than 3 lights, or one mesh per seat.

**Definition of done:**
- [ ] 150 seats render from a single instanced mesh; total draw calls < 100 and triangles < 300k (report the numbers from `renderer.info`).
- [ ] Hall looks like a believable dark cinema: curved screen, side panels with LEDs, ceiling baffles, stepped risers with glowing edges and row letters, projector booth cone, back doorway.
- [ ] The screen is 70% of seat-block width and Seat 8 (rows A–I) is exactly centered on it.
- [ ] Selecting/hovering seats in 3D and in 2D stays perfectly in sync; the 5 px drag threshold prevents accidental selects.
- [ ] Idle MAP view uses near-zero GPU (verify the render loop stops when nothing changes, other than ~24 fps video frames).
- [ ] Forcing a low-quality tier or simulating WebGL failure falls back gracefully and never shows a blank screen.
- [ ] No console errors; no memory growth after switching views 20 times.

---

### Phase 3: Camera choreography and SEAT_POV

**Build:**
1. `CameraRig` with GSAP states LOBBY, MAP, SEAT_POV per §9 and the transition lock.
2. **LOBBY** hero overlay (§10.2) over the drifting camera; `Choose Seats` → MAP flight.
3. **MAP** constrained orbit/zoom.
4. **SEAT_POV**: flight in from MAP (or from the 2D chart via `Preview Seat in 3D`), house-light dimming to ~5% over 1.2 s, clamped head-turn look controls (±55° / ±25°), foreground headrest framing tuned per §8.6, lateral gliding with `← →` keys and buttons, cross-row jumps with the arc flight, bump feedback at row ends, taken-seat and J-gap skipping.
5. Entering SEAT_POV from a click on a seat in 3D: first click selects/highlights, a clear **`View from this seat`** action in the hover/selection tooltip enters POV (do not force POV on every click).
6. Minimal temporary POV controls (Prev/Next, Back to Map, Select this seat). The full HUD is Phase 4.
7. Reduced-motion handling for every camera move.

**Do NOT:** unmount or re-create the Canvas, let two flights overlap, or let the camera clip through geometry (verify extreme seats A1, A15, J1, J15 and the edge head-turn angles).

**Definition of done:**
- [ ] LOBBY → MAP → SEAT_POV → MAP all play smoothly (no hitches; first flight is as smooth as the tenth).
- [ ] From POV, the screen is framed correctly for seats A1, A8, A15, E8, J1, J8, J15 (screenshot each and include in the summary).
- [ ] Headrest framing is in the 12–15% target band for rows D–G (report tuned values).
- [ ] House lights dim and restore with the specified durations; the screen glow visibly lights the seats ahead.
- [ ] Head-turn clamps work; lateral glide skips taken seats and the J gap; arrow keys work; `Esc` goes back.
- [ ] Rapid inputs (spam clicking, repeated arrow keys) cannot break state or cause overlapping tweens.
- [ ] With `prefers-reduced-motion`, all moves are near-instant and everything still works.

---

### Phase 4: Framer Motion HUD, mini-map, audio, confirm ripple, ticket pass

**Build:**
1. The full **SEAT_POV HUD** (§10.4): seat badge, steppers, mini-map with pulsing active dot and jump-to-seat, audio toggle (opt-in unmute of the trailer video), Back to Map, Select-this-seat, auto-fade after 2.5 s idle.
2. **Confirm-booking sequence** with the stand-in checkout panel: on confirm → store `confirmBooking()` → **ripple animation** across the hall (§11.3) → PASS.
3. **PASS state:** camera pull-back, room dims behind the modal, and a **`TicketPass`** card (Framer Motion): movie, showtime, seats, total, customer name, booking id, and a **QR code** (via `qrcode`, encoding a JSON string with booking id, showtime and seats). The card is **tilt-reactive**: pointer position drives `rotateX/rotateY` (±10°) with `useSpring`, plus a moving specular highlight gradient. Buttons: `Book another` (→ LOBBY, fresh selection; keeps already-taken seats taken in memory) and `Close`.
4. The 2D flow (2D chart → checkout → pass) works identically when 3D is unavailable.

**Do NOT:** add persistence, extra backend, or payment fields.

**Definition of done:**
- [ ] POV HUD is minimal and does not block the view; mini-map matches the real layout (including row J's gap and overhang) and jumps correctly.
- [ ] Audio is off by default and only unmutes on explicit click.
- [ ] Booking plays the ripple, seats end up taken, selection is cleared, and the ticket pass appears with correct data and a scannable QR.
- [ ] Ticket tilt feels smooth (60 FPS, no layout shift).
- [ ] 2D-only path (3D disabled) works end to end.

---

### Phase 5: Reception desk, 3D hand-delivered form

**Build (this replaces the Phase 4 stand-in checkout panel in the 3D path; keep the stand-in for the 2D/fallback path and for reduced-motion):**
1. **Reception area:** a small lobby room **behind the back wall**, reached through the doorway behind row J's gap (§8.4). Procedural boxes/cylinders: counter desk, a small ticket printer, a stamp and ink pad, a pen, a warm lamp (the spare light, §8.5), a few emissive posters/panels (flat colored planes, no copyrighted imagery). Keep geometry tiny (< 3k triangles) and load it from the start (hidden behind the wall) so there's no first-use hitch.
2. **Flight:** on `Book` / `Continue` (3D path, motion allowed), the camera performs one smooth path (a `CatmullRomCurve3` driven by a single GSAP progress value, ~2.5 s): out of the current view, over the rows, through the doorway, settling at a seated-height view of the desk (FOV 50°). House lights ease up slightly to a warm "lobby" level.
3. **The hand:** a stylized, procedural **sleeve + hand** (capsules/rounded boxes for forearm, palm, thumb and four fingers, dark sleeve cuff, neutral skin tone; no face, no body, no receptionist character). A GSAP timeline slides the hand in from the desk's far side pushing a **paper form** across the desk, then retracts out of view. Timing ~1.8 s with an ease-out and a tiny settle.
4. **The paper form:** a thin plane (A5-ish ratio) with a very slight curl at one corner, paper-grain canvas texture, printed header (`CINEMA BOOKING FORM`, movie, showtime, **seats and total pre-filled** in a typewriter-style font), and labeled lines for Name, Phone, Email, Signature (optional).
5. **Typing on the paper:** after the form settles, the camera makes a small adjustment so the paper nearly fills the view (readable, mostly top-down). Real **HTML `<input>` elements** are overlaid on the paper with drei `<Html transform>` (so they follow the 3D paper exactly), or, if that renders blurry, a screen-aligned DOM layer positioned by projecting the paper's four corners once the paper stops moving. The inputs are styled to look handwritten (handwriting font, dark-blue ink color, transparent background, underline only). They must support Tab order, autofill, Enter-to-submit, and screen readers (`<label>`s, `aria-describedby` for errors).
   - Fields: **Full name** (required), **Phone** (required, 7–15 digits, optional leading `+`), **Email** (required, valid format), **Signature** (optional, typed, shown in the handwriting font, larger).
   - Inline validation on blur and on submit, with clear but unobtrusive error text under the line (never browser-default popups).
   - Inputs are enabled only after the paper has fully settled; the first field auto-focuses.
6. **Submit sequence:** the user clicks a **`Submit`** button on the paper → the stamp thumps down on the form (`APPROVED`, short squash + tiny camera shake of ~2 px) → the printer prints a ticket strip (a plane extruding from the printer slot over ~1.2 s) → the strip lifts toward the camera and **morphs/cross-fades into the DOM `TicketPass`** (Phase 4 component) while the booking is confirmed in the store → camera flies back toward the hall and the **seat ripple** (§11.3) plays on the booked seats as the closing beat, then the pass is interactive.
7. **Escape hatches:** a persistent **`Skip animation`** button during the flight/hand-over sequences (jumps to the settled form state or the final pass instantly); a **`Back to seats`** button on the form (returns to MAP, keeps the selection); `Esc` does the same.
8. **Reduced motion / 2D / fallback:** show the plain checkout panel with the same fields, validation and submit behavior (no 3D desk).
9. Dispose of or reuse all reception resources properly; no memory growth across repeated bookings.

**Do NOT:** add a receptionist face/body, load model files, add payment, or let the camera clip through walls on the way to the desk.

**Definition of done:**
- [ ] Booking flies smoothly to the reception; the hand slides the form over; the form shows the correct seats, showtime and total.
- [ ] All inputs are typeable with working Tab/Enter/autofill and visible handwriting-style text that stays locked to the paper as it settles; validation works.
- [ ] Stamp → printed ticket → pass → hall ripple plays as one continuous, hitch-free sequence.
- [ ] `Skip animation`, `Back to seats` and `Esc` all work at every moment of the sequence without leaving the app in a broken state.
- [ ] Reduced-motion and 2D paths use the plain checkout and still complete a booking.
- [ ] Final **performance audit** against §6 (report FPS on your machine, draw calls, triangles, texture sizes) and a final **accessibility pass** (keyboard-only booking possible end to end via the 2D path; focus order and labels correct).
- [ ] No console errors/warnings; `npm run build` and `npm run lint` clean.

---

## 13. Global "Do NOT" list (applies to every phase)

- Do NOT use any downloaded 3D model or texture image files (the video is the only external media).
- Do NOT use `localStorage`, `sessionStorage`, cookies, IndexedDB or any network request (except loading the local video and fonts at build).
- Do NOT create more than one `<Canvas>` or ever unmount it between states.
- Do NOT create a mesh per seat; do NOT add real-time shadows, postprocessing, or more than 3 lights.
- Do NOT compute seat positions anywhere except `generateSeats()`.
- Do NOT scatter magic numbers: constants live in `src/config/`.
- Do NOT autoplay audio; sound is opt-in only.
- Do NOT leave placeholder text like "lorem ipsum", dead buttons, or visible debug UI (the `?debug=1` overlay is the only exception).
- Do NOT add features beyond this document (no admin, no payments, no accounts, no mobile layout).

## 14. Future-proofing notes (do not build now, just don't block them)

- `generateSeats()`, `TIERS`/`tierForRow`, showtimes, and prices are config-driven so an admin/back-end can replace them later with API data.
- State lives in one store with a `confirmBooking()` action, so persistence can later be added at that single point.
- `createChairGeometry()` is the single swap point if a sculpted model is ever desired.
- Mobile can later default to the 2D chart with 3D as an optional upgrade.

---

**Begin with Phase 1. When finished, report back with a summary and wait for approval before starting Phase 2.**

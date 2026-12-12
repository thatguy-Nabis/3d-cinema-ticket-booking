/**
 * Auditorium geometry constants (1 unit = 1 meter).
 * Single source of truth for both 2D layout and 3D scene dimensions.
 */
export const HALL = {
  rows: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] as const, // A = front, J = back
  layoutColumns: 17,          // layout slots used by the grid
  centerColumn: 8,            // layout column that sits at x = 0 (screen centerline)
  seatPitchX: 0.68,           // center-to-center spacing between seats
  rowPitchZ: 1.35,            // depth between rows
  riserRise: 0.38,            // each row steps up by this
  frontRowZ: 5.5,             // distance from screen plane (z = 0) to row A
  cushionHeight: 0.45,        // top of cushion above its riser surface
  eyeHeightAboveRiser: 1.15,  // POV camera height above riser surface (tuned per §8.6)
  headrestTopAboveRiser: 1.17,// headrest top height above riser (tuned per §8.6)
  sideMargin: 2.4,            // walkway + panels between seat block and side wall (widened for front door)
  backMargin: 2.2,            // distance from last row to back wall
  ceilingHeight: 8.5,         // above row A floor level
  seatBlockWidth: 15 * 0.68,  // = 10.2 (derived; do not hardcode elsewhere)
  screenWidthRatio: 1.05,     // single screen-scale knob: 1.05x seatBlockWidth (10.71 m wide, clears front door)
  screenAspect: 2.39,         // 2.39:1 widescreen
  screenBottomAboveRowA: 1.2, // bottom edge of screen above row A floor level
  doorWidth: 1.1,             // hall entrance/exit single door width
  doorHeight: 2.2,            // hall entrance/exit single door height
  doorWallMargin: 0.3,        // gap between hall door outer jamb and side wall
  doorToScreenGap: 0.55,      // minimum clear wall between hall door and screen masking border
  frontWallZ: -0.35,          // front wall interior face z
  vestibuleLength: 9.0,       // dark entry corridor depth behind front wall
  vestibuleWidth: 3.2,        // corridor width
  vestibuleHeight: 3.0,       // corridor height
  antechamberWidth: 12.0,     // antechamber room width behind outer double doors
  antechamberDepth: 6.0,      // antechamber room depth
  antechamberHeight: 4.0,     // antechamber room height
  outerDoorLeafWidth: 1.0,    // each outer double fire-door leaf width (2.0 m total)
  outerDoorHeight: 2.2,       // outer double fire-door height
} as const;

const BASE_SCREEN_WIDTH_RATIO = 0.7;
const screenScale = HALL.screenWidthRatio / BASE_SCREEN_WIDTH_RATIO;
const screenWidth = HALL.seatBlockWidth * HALL.screenWidthRatio;
const screenHeight = screenWidth / HALL.screenAspect;
const screenCurveDepth = 0.6 * screenScale;
const screenBorderWidth = Math.min(0.2, 0.15 * Math.sqrt(screenScale));
const rowJOverhangRight = 2 * HALL.seatPitchX;
const xLeft = -(HALL.seatBlockWidth / 2) - HALL.sideMargin;
const xRight = HALL.seatBlockWidth / 2 + rowJOverhangRight + HALL.sideMargin;
const hallDoorCenterX = xLeft + HALL.doorWallMargin + HALL.doorWidth / 2;
const mirroredDoorCenterX = -hallDoorCenterX;
const doorClearStageHalfWidth = Math.abs(hallDoorCenterX + HALL.doorWidth / 2) - 0.15;
const screenStageWidth = Math.min(doorClearStageHalfWidth * 2, screenWidth + 1.1);
const screenBounceScale = Math.min(1.25, Math.max(1.15, 1 + (screenScale - 1) * 0.42));
const outerDoorZ = HALL.frontWallZ - HALL.vestibuleLength;

export const HALL_DERIVED = {
  screenScale,
  screenWidth,
  screenHeight,
  screenCurveDepth,
  screenBorderWidth,
  screenStageWidth,
  screenBounceScale,
  screenCenterY: HALL.screenBottomAboveRowA + screenHeight / 2,
  rowJOverhangRight,
  xLeft,
  xRight,
  hallDoorCenterX,
  mirroredDoorCenterX,
  outerDoorZ,
  roomWidth: HALL.seatBlockWidth + 2 * HALL.sideMargin + rowJOverhangRight,
  roomDepth: HALL.frontRowZ + (HALL.rows.length - 1) * HALL.rowPitchZ + HALL.backMargin,
} as const;

/**
 * Interior camera containment bounds with wall/ceiling/floor clearance so
 * OrbitControls scroll-out and GSAP flights never clip outside the auditorium.
 */
export const HALL_INTERIOR_BOUNDS = {
  minX: -(HALL.seatBlockWidth / 2) - HALL.sideMargin + 0.55,
  maxX: HALL.seatBlockWidth / 2 + rowJOverhangRight + HALL.sideMargin - 0.55,
  minY: 1.15,
  maxY: HALL.ceilingHeight - 0.95,
  minZ: Math.max(1.2, Number((0.55 + screenCurveDepth).toFixed(2))),
  maxZ: HALL_DERIVED.roomDepth - 0.65,
} as const;

/**
 * Front-facing camera poses looking from the front of the hall (+z) toward
 * all 10 rising rows of seats. Selecting a seat transitions to SEAT_POV facing
 * the screen (-z).
 */
export const CAMERA_POSES = {
  lobby: {
    position: [-3.9, 4.4, 2.05] as const,
    target: [0.6, 1.85, 10.6] as const,
    fov: 52,
  },
  map: {
    position: [0.6, 5.65, 1.6] as const,
    target: [0.6, 1.55, 9.4] as const,
    fov: 61,
  },
  povFov: 60,
} as const;

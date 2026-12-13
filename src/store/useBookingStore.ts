import { create } from 'zustand';
import { MAX_SEATS_PER_BOOKING, tierForRow } from '@/config/pricing.config';
import { SHOWTIMES } from '@/config/showtimes.config';
import { logDebugEvent } from '@/lib/debugInstrumentation';
import { jumpIntroProgress } from '@/lib/introProgress';
import { ALL_SEATS, SEAT_BY_ID, generateTakenSeats } from '@/lib/seatLayout';
import { findAdjacentAvailableSeat } from '@/lib/seatNavigation';

export type AppState =
  | 'LEADER'
  | 'DOORS'
  | 'LOBBY'
  | 'MAP'
  | 'SEAT_POV'
  | 'PASS';
export type IntroPhase = 'counting' | 'ready' | 'entering';
export type CurtainState = 'open' | 'closed';
export type HeroRevealState = 'hidden' | 'revealing' | 'shown';
export type ViewMode = '3d' | '2d';
export type QualityTier = 'high' | 'medium' | 'low';
export type PaymentMethod = 'card' | 'esewa' | 'khalti' | 'fonepay';

export type CheckoutFormData = {
  name: string;
  phone: string;
  email: string;
  signature: string;
};

export type Booking = {
  id: string;
  seatIds: string[];
  showtimeId: string;
  total: number;
  paymentMethod: PaymentMethod;
  customer: CheckoutFormData;
  createdAt: string;
};

export type ToggleSeatResult =
  | 'selected'
  | 'deselected'
  | 'taken'
  | 'limit'
  | 'invalid';

export type ToastItem = {
  id: number;
  message: string;
};

export type HouseLightsMode = 'map' | 'pov' | 'pass';

export type SeatAnimEvent = {
  seatId: string;
  type: 'select' | 'deselect' | 'taken';
  seq: number;
};

export type ConfirmRippleEvent = {
  seatIds: string[];
  seq: number;
};

export type PovBumpEvent = {
  dir: -1 | 1;
  seq: number;
};

export type PerfStats = {
  fps: number;
  drawCalls: number;
  triangles: number;
  textures: number;
  geometries: number;
};

const INITIAL_PERF_STATS: PerfStats = {
  fps: 60,
  drawCalls: 0,
  triangles: 0,
  textures: 0,
  geometries: 0,
};

const INITIAL_FORM_DATA: CheckoutFormData = {
  name: '',
  phone: '',
  email: '',
  signature: '',
};

const BOOKING_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function createInitialTakenByShowtime(): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const showtime of SHOWTIMES) {
    result[showtime.id] = generateTakenSeats(ALL_SEATS, showtime.seed);
  }
  return result;
}

function generateBookingId(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(Math.random() * BOOKING_ID_ALPHABET.length);
    code += BOOKING_ID_ALPHABET[idx];
  }
  return `CIN-${code}`;
}

export function getTotalForSeats(seatIds: readonly string[]): number {
  let total = 0;
  for (const id of seatIds) {
    const seat = SEAT_BY_ID.get(id);
    if (seat) {
      total += tierForRow(seat.row).price;
    }
  }
  return total;
}

export function sortSeatIds(seatIds: readonly string[]): string[] {
  return [...seatIds].sort((a, b) => {
    const seatA = SEAT_BY_ID.get(a);
    const seatB = SEAT_BY_ID.get(b);
    if (!seatA || !seatB) return a.localeCompare(b);
    if (seatA.rowIndex !== seatB.rowIndex) {
      return seatA.rowIndex - seatB.rowIndex;
    }
    return seatA.number - seatB.number;
  });
}

type BookingStore = {
  // Session
  appState: AppState;
  introPhase: IntroPhase;
  introComplete: boolean;
  leaderDismissed: boolean;
  reelMounted: boolean;
  curtain: CurtainState;
  doorsInputEnabled: boolean;
  heroRevealState: HeroRevealState;
  vestibuleMounted: boolean;
  isTransitioning: boolean;
  viewMode: ViewMode;
  quality: QualityTier;
  reducedMotion: boolean;
  webglOk: boolean;
  softwareRenderer: boolean;
  sceneReady: boolean;
  qualityFallbackNotice: string | null;
  houseLightsMode: HouseLightsMode;
  perfStats: PerfStats;
  setAppState: (state: AppState) => void;
  setIntroPhase: (phase: IntroPhase) => void;
  setLeaderDismissed: (dismissed: boolean) => void;
  setReelMounted: (mounted: boolean) => void;
  setCurtain: (curtain: CurtainState) => void;
  setDoorsInputEnabled: (enabled: boolean) => void;
  setHeroRevealState: (state: HeroRevealState) => void;
  setVestibuleMounted: (mounted: boolean) => void;
  startIntro: () => void;
  beginDoors: () => void;
  completeIntro: () => void;
  skipIntro: (toHall?: boolean) => void;
  setIsTransitioning: (transitioning: boolean) => void;
  setViewMode: (mode: ViewMode) => void;
  setQuality: (quality: QualityTier) => void;
  setReducedMotion: (reduced: boolean) => void;
  setWebglOk: (ok: boolean) => void;
  setSoftwareRenderer: (isSoftware: boolean) => void;
  setSceneReady: (ready: boolean) => void;
  setQualityFallbackNotice: (notice: string | null) => void;
  setHouseLightsMode: (mode: HouseLightsMode) => void;
  setPerfStats: (stats: PerfStats) => void;

  // Showtime
  showtimeId: string;
  takenByShowtime: Record<string, string[]>;
  setShowtime: (showtimeId: string) => void;

  // Selection
  selectedSeatIds: string[];
  hoveredSeatId: string | null;
  povSeatId: string | null;
  lastSelectedSeatId: string | null;
  seatAnimEvent: SeatAnimEvent | null;
  confirmRippleEvent: ConfirmRippleEvent | null;
  povBumpEvent: PovBumpEvent | null;
  toggleSeat: (seatId: string) => ToggleSeatResult;
  clearSelection: () => void;
  setHoveredSeat: (seatId: string | null) => void;
  setPovSeat: (seatId: string | null) => void;
  triggerPovBump: (dir: -1 | 1) => void;

  // Navigation state machine
  goToLobby: () => void;
  goToMap: () => void;
  enterSeatPov: (seatId: string) => void;
  stepPovSeat: (direction: 'prev' | 'next') => void;

  // Checkout & Pass
  checkoutOpen: boolean;
  paymentMethod: PaymentMethod;
  formData: CheckoutFormData;
  booking: Booking | null;
  setCheckoutOpen: (open: boolean) => void;
  setPaymentMethod: (method: PaymentMethod) => void;
  setFormData: (patch: Partial<CheckoutFormData>) => void;
  confirmBooking: () => Booking | null;
  enterPass: () => void;
  bookAnother: () => void;
  closePass: () => void;
  clearBooking: () => void;

  // Audio
  trailerSoundOn: boolean;
  setTrailerSoundOn: (on: boolean) => void;

  // Toast
  toast: ToastItem | null;
  showToast: (message: string) => void;
  dismissToast: () => void;
};

let toastCounter = 0;
let seatAnimCounter = 0;
let rippleCounter = 0;
let povBumpCounter = 0;

export const useBookingStore = create<BookingStore>((set, get) => ({
  // Boot into film countdown LEADER when WebGL is available
  appState: 'LEADER',
  introPhase: 'counting',
  introComplete: false,
  leaderDismissed: false,
  reelMounted: true,
  curtain: 'open',
  doorsInputEnabled: false,
  heroRevealState: 'hidden',
  vestibuleMounted: true,
  isTransitioning: false,
  viewMode: '3d',
  quality: 'high',
  reducedMotion: false,
  webglOk: true,
  softwareRenderer: false,
  sceneReady: false,
  qualityFallbackNotice: null,
  houseLightsMode: 'map',
  perfStats: INITIAL_PERF_STATS,
  setAppState: (appState) => {
    logDebugEvent('app-state', appState);
    set({ appState });
  },
  setIntroPhase: (introPhase) => set({ introPhase }),
  setLeaderDismissed: (leaderDismissed) => set({ leaderDismissed }),
  setReelMounted: (reelMounted) => set({ reelMounted }),
  setCurtain: (curtain) => set({ curtain }),
  setDoorsInputEnabled: (doorsInputEnabled) => set({ doorsInputEnabled }),
  setHeroRevealState: (heroRevealState) => set({ heroRevealState }),
  setVestibuleMounted: (vestibuleMounted) => set({ vestibuleMounted }),
  startIntro: () => {
    jumpIntroProgress(0);
    logDebugEvent('app-state', 'LEADER (startIntro)');
    set({
      appState: 'LEADER',
      introPhase: 'counting',
      introComplete: false,
      leaderDismissed: false,
      reelMounted: true,
      curtain: 'open',
      doorsInputEnabled: false,
      heroRevealState: 'hidden',
      vestibuleMounted: true,
      isTransitioning: false,
      povSeatId: null,
      hoveredSeatId: null,
      checkoutOpen: false,
      houseLightsMode: 'map',
    });
  },
  beginDoors: () => {
    const { webglOk, reducedMotion } = get();
    if (!webglOk) {
      jumpIntroProgress(1);
      logDebugEvent('app-state', 'MAP (2D fallback)');
      set({
        appState: 'MAP',
        viewMode: '2d',
        introPhase: 'entering',
        introComplete: true,
        leaderDismissed: true,
        reelMounted: false,
        doorsInputEnabled: false,
        heroRevealState: 'hidden',
        vestibuleMounted: false,
        isTransitioning: false,
        houseLightsMode: 'map',
      });
      return;
    }
    if (reducedMotion) {
      jumpIntroProgress(1);
      logDebugEvent('app-state', 'LOBBY (reducedMotion)');
      set({
        appState: 'LOBBY',
        viewMode: '3d',
        introPhase: 'entering',
        introComplete: true,
        leaderDismissed: true,
        reelMounted: false,
        doorsInputEnabled: false,
        heroRevealState: 'shown',
        vestibuleMounted: false,
        isTransitioning: false,
        houseLightsMode: 'map',
      });
      return;
    }
    jumpIntroProgress(0);
    logDebugEvent('app-state', 'DOORS');
    set({
      appState: 'DOORS',
      viewMode: '3d',
      introPhase: 'entering',
      introComplete: false,
      doorsInputEnabled: false,
      heroRevealState: 'hidden',
      vestibuleMounted: true,
      isTransitioning: false,
      houseLightsMode: 'map',
    });
  },
  completeIntro: () => {
    const { webglOk, heroRevealState, reducedMotion } = get();
    jumpIntroProgress(1);
    const nextState = webglOk ? 'LOBBY' : 'MAP';
    logDebugEvent('app-state', `${nextState} (completeIntro)`);
    const nextHeroState: HeroRevealState = !webglOk
      ? 'hidden'
      : heroRevealState === 'hidden'
        ? reducedMotion
          ? 'shown'
          : 'revealing'
        : heroRevealState;
    set({
      appState: nextState,
      viewMode: webglOk ? '3d' : '2d',
      introPhase: 'entering',
      introComplete: true,
      leaderDismissed: true,
      reelMounted: false,
      doorsInputEnabled: false,
      heroRevealState: nextHeroState,
      vestibuleMounted: webglOk ? get().vestibuleMounted : false,
      isTransitioning: false,
      houseLightsMode: 'map',
    });
  },
  skipIntro: (toHall = false) => {
    const { appState, introPhase, webglOk } = get();
    if (!toHall && appState === 'LEADER' && introPhase === 'counting') {
      set({ introPhase: 'ready' });
      return;
    }
    jumpIntroProgress(1);
    logDebugEvent('app-state', `${webglOk ? 'LOBBY' : 'MAP'} (skipIntro)`);
    set({
      appState: webglOk ? 'LOBBY' : 'MAP',
      viewMode: webglOk ? '3d' : '2d',
      introPhase: 'entering',
      introComplete: true,
      leaderDismissed: true,
      reelMounted: false,
      curtain: 'open',
      doorsInputEnabled: false,
      heroRevealState: webglOk ? 'shown' : 'hidden',
      vestibuleMounted: false,
      isTransitioning: false,
      houseLightsMode: 'map',
    });
  },
  setIsTransitioning: (isTransitioning) => set({ isTransitioning }),
  setViewMode: (viewMode) => {
    const { webglOk, isTransitioning, appState } = get();
    if (isTransitioning) return;
    if (viewMode === '3d' && !webglOk) return;
    if (viewMode === '2d' && appState !== 'MAP') {
      set({
        viewMode,
        appState: 'MAP',
        introComplete: true,
        povSeatId: null,
        houseLightsMode: 'map',
        hoveredSeatId: null,
        lastSelectedSeatId: null,
      });
      return;
    }
    set({ viewMode, hoveredSeatId: null, lastSelectedSeatId: null });
  },
  setQuality: (quality) => {
    logDebugEvent('quality-tier', quality);
    set({ quality });
  },
  setReducedMotion: (reducedMotion) => set({ reducedMotion }),
  setWebglOk: (webglOk) =>
    set((state) => ({
      webglOk,
      viewMode: webglOk ? state.viewMode : '2d',
      appState: webglOk
        ? state.appState
        : state.appState === 'LEADER'
          ? 'LEADER'
          : state.appState === 'PASS'
            ? 'PASS'
            : 'MAP',
      povSeatId: webglOk ? state.povSeatId : null,
      houseLightsMode: webglOk ? state.houseLightsMode : 'map',
      isTransitioning: webglOk ? state.isTransitioning : false,
      sceneReady: webglOk ? state.sceneReady : true,
    })),
  setSoftwareRenderer: (softwareRenderer) => set({ softwareRenderer }),
  setSceneReady: (sceneReady) => set({ sceneReady }),
  setQualityFallbackNotice: (qualityFallbackNotice) =>
    set({ qualityFallbackNotice }),
  setHouseLightsMode: (houseLightsMode) => set({ houseLightsMode }),
  setPerfStats: (perfStats) => set({ perfStats }),

  // Showtime
  showtimeId: SHOWTIMES[0].id,
  takenByShowtime: createInitialTakenByShowtime(),
  setShowtime: (showtimeId) => {
    const { showtimeId: currId, isTransitioning, appState, povSeatId, takenByShowtime } = get();
    if (isTransitioning) return;
    const exists = SHOWTIMES.some((st) => st.id === showtimeId);
    if (!exists || currId === showtimeId) return;

    const newTaken = takenByShowtime[showtimeId] ?? [];
    const povBecomesTaken =
      appState === 'SEAT_POV' && povSeatId !== null && newTaken.includes(povSeatId);

    set({
      showtimeId,
      selectedSeatIds: [],
      hoveredSeatId: null,
      lastSelectedSeatId: null,
      checkoutOpen: false,
      ...(povBecomesTaken
        ? {
            appState: 'MAP',
            povSeatId: null,
            houseLightsMode: 'map',
          }
        : {}),
    });
  },

  // Selection
  selectedSeatIds: [],
  hoveredSeatId: null,
  povSeatId: null,
  lastSelectedSeatId: null,
  seatAnimEvent: null,
  confirmRippleEvent: null,
  povBumpEvent: null,
  toggleSeat: (seatId) => {
    if (!SEAT_BY_ID.has(seatId)) return 'invalid';

    const { showtimeId, takenByShowtime, selectedSeatIds, lastSelectedSeatId } =
      get();
    const taken = takenByShowtime[showtimeId] ?? [];
    if (taken.includes(seatId)) {
      seatAnimCounter += 1;
      set({
        seatAnimEvent: { seatId, type: 'taken', seq: seatAnimCounter },
      });
      return 'taken';
    }

    if (selectedSeatIds.includes(seatId)) {
      seatAnimCounter += 1;
      const nextSelected = selectedSeatIds.filter((id) => id !== seatId);
      set({
        selectedSeatIds: nextSelected,
        lastSelectedSeatId:
          lastSelectedSeatId === seatId
            ? (nextSelected[nextSelected.length - 1] ?? null)
            : lastSelectedSeatId,
        seatAnimEvent: { seatId, type: 'deselect', seq: seatAnimCounter },
      });
      return 'deselected';
    }

    if (selectedSeatIds.length >= MAX_SEATS_PER_BOOKING) {
      return 'limit';
    }

    seatAnimCounter += 1;
    set({
      selectedSeatIds: [...selectedSeatIds, seatId],
      lastSelectedSeatId: seatId,
      seatAnimEvent: { seatId, type: 'select', seq: seatAnimCounter },
    });
    return 'selected';
  },
  clearSelection: () =>
    set({ selectedSeatIds: [], lastSelectedSeatId: null }),
  setHoveredSeat: (hoveredSeatId) => set({ hoveredSeatId }),
  setPovSeat: (povSeatId) => set({ povSeatId }),
  triggerPovBump: (dir) => {
    povBumpCounter += 1;
    set({ povBumpEvent: { dir, seq: povBumpCounter } });
  },

  // Navigation state machine
  goToLobby: () => {
    const { isTransitioning, webglOk, appState } = get();
    if (isTransitioning || !webglOk || appState === 'LOBBY') return;
    logDebugEvent('app-state', 'LOBBY');
    set({
      appState: 'LOBBY',
      viewMode: '3d',
      heroRevealState: 'shown',
      povSeatId: null,
      houseLightsMode: 'map',
      hoveredSeatId: null,
      lastSelectedSeatId: null,
      checkoutOpen: false,
    });
  },
  goToMap: () => {
    const { isTransitioning, appState } = get();
    if (isTransitioning || appState === 'MAP') return;
    logDebugEvent('app-state', 'MAP');
    set({
      appState: 'MAP',
      introComplete: true,
      vestibuleMounted: false,
      heroRevealState: 'hidden',
      povSeatId: null,
      houseLightsMode: 'map',
      hoveredSeatId: null,
      lastSelectedSeatId: null,
    });
  },
  enterSeatPov: (seatId) => {
    const { isTransitioning, webglOk, showtimeId, takenByShowtime, povSeatId, appState } =
      get();
    if (isTransitioning || !webglOk || !SEAT_BY_ID.has(seatId)) return;
    const taken = takenByShowtime[showtimeId] ?? [];
    if (taken.includes(seatId)) return;
    if (appState === 'SEAT_POV' && povSeatId === seatId) return;

    logDebugEvent('app-state', `SEAT_POV:${seatId}`);
    set({
      viewMode: '3d',
      appState: 'SEAT_POV',
      heroRevealState: 'hidden',
      povSeatId: seatId,
      houseLightsMode: 'pov',
      hoveredSeatId: null,
      lastSelectedSeatId: null,
      checkoutOpen: false,
    });
  },
  stepPovSeat: (direction) => {
    const {
      isTransitioning,
      appState,
      povSeatId,
      showtimeId,
      takenByShowtime,
      triggerPovBump,
    } = get();
    if (isTransitioning || appState !== 'SEAT_POV' || !povSeatId) return;

    const taken = takenByShowtime[showtimeId] ?? [];
    const nextSeat = findAdjacentAvailableSeat(povSeatId, direction, taken);
    if (nextSeat) {
      set({ povSeatId: nextSeat.id });
    } else {
      triggerPovBump(direction === 'prev' ? -1 : 1);
    }
  },

  // Checkout & Pass
  checkoutOpen: false,
  paymentMethod: 'card',
  formData: { ...INITIAL_FORM_DATA },
  booking: null,
  setCheckoutOpen: (checkoutOpen) =>
    set((state) => ({
      checkoutOpen,
      hoveredSeatId: checkoutOpen ? null : state.hoveredSeatId,
    })),
  setPaymentMethod: (paymentMethod) => set({ paymentMethod }),
  setFormData: (patch) =>
    set((state) => ({ formData: { ...state.formData, ...patch } })),
  confirmBooking: () => {
    const {
      showtimeId,
      selectedSeatIds,
      takenByShowtime,
      paymentMethod,
      formData,
    } = get();
    if (selectedSeatIds.length === 0) return null;

    const orderedSeats = sortSeatIds(selectedSeatIds);
    const total = getTotalForSeats(orderedSeats);
    const existingTaken = takenByShowtime[showtimeId] ?? [];
    const mergedTaken = Array.from(new Set([...existingTaken, ...orderedSeats]));

    const booking: Booking = {
      id: generateBookingId(),
      seatIds: orderedSeats,
      showtimeId,
      total,
      paymentMethod,
      customer: { ...formData },
      createdAt: new Date().toISOString(),
    };

    rippleCounter += 1;
    set({
      takenByShowtime: {
        ...takenByShowtime,
        [showtimeId]: mergedTaken,
      },
      selectedSeatIds: [],
      lastSelectedSeatId: null,
      checkoutOpen: false,
      booking,
      confirmRippleEvent: { seatIds: orderedSeats, seq: rippleCounter },
    });

    return booking;
  },
  enterPass: () => {
    set({
      appState: 'PASS',
      isTransitioning: false,
      povSeatId: null,
      houseLightsMode: 'pass',
      hoveredSeatId: null,
      lastSelectedSeatId: null,
      checkoutOpen: false,
      trailerSoundOn: false,
    });
  },
  bookAnother: () => {
    const { webglOk, viewMode } = get();
    const nextState = webglOk && viewMode === '3d' ? 'LOBBY' : 'MAP';
    logDebugEvent('app-state', `${nextState} (bookAnother)`);
    set({
      booking: null,
      formData: { ...INITIAL_FORM_DATA },
      paymentMethod: 'card',
      selectedSeatIds: [],
      lastSelectedSeatId: null,
      hoveredSeatId: null,
      povSeatId: null,
      checkoutOpen: false,
      trailerSoundOn: false,
      houseLightsMode: 'map',
      heroRevealState: nextState === 'LOBBY' ? 'shown' : 'hidden',
      appState: nextState,
    });
  },
  closePass: () => {
    set({
      booking: null,
      checkoutOpen: false,
      povSeatId: null,
      hoveredSeatId: null,
      lastSelectedSeatId: null,
      trailerSoundOn: false,
      houseLightsMode: 'map',
      appState: 'MAP',
    });
  },
  clearBooking: () => set({ booking: null, checkoutOpen: false }),

  // Audio
  trailerSoundOn: false,
  setTrailerSoundOn: (trailerSoundOn) => set({ trailerSoundOn }),

  // Toast
  toast: null,
  showToast: (message) => {
    toastCounter += 1;
    set({ toast: { id: toastCounter, message } });
  },
  dismissToast: () => set({ toast: null }),
}));

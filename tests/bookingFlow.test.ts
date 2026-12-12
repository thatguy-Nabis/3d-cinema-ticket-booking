import QRCode from 'qrcode';
import { beforeEach, describe, expect, it } from 'vitest';
import { INTRO } from '@/config/intro.config';
import { SHOWTIMES } from '@/config/showtimes.config';
import { ALL_SEATS } from '@/lib/seatLayout';
import { buildTicketQrPayload } from '@/components/ui/TicketPass';
import { getIntroProgress } from '@/lib/introProgress';
import { useBookingStore } from '@/store/useBookingStore';

describe('Intro state transitions (Stage 1 & Stage 2)', () => {
  it('boots into LEADER by default with Stage 2 config timings', () => {
    expect(useBookingStore.getInitialState().appState).toBe('LEADER');
    expect(useBookingStore.getInitialState().introPhase).toBe('counting');
    expect(useBookingStore.getInitialState().introComplete).toBe(false);
    expect(INTRO.countdownFrom).toBe(3);
    expect(INTRO.secondsPerNumber).toBe(1.0);
    expect(INTRO.cutToBlackSeconds).toBe(0.45);
    expect(INTRO.scrollDistancePx).toBe(5200);
    expect(INTRO.heroRevealAt).toBe(0.9);
    expect(INTRO.heroHideBelow).toBe(0.8);
    expect(INTRO.heroRevealSeconds).toBe(1.8);
    expect(INTRO.readyTimeoutMs).toBe(12000);
    expect(useBookingStore.getInitialState().curtain).toBe('open');
    expect(useBookingStore.getInitialState().heroRevealState).toBe('hidden');
    expect(useBookingStore.getInitialState().doorsInputEnabled).toBe(false);
    expect(useBookingStore.getInitialState().vestibuleMounted).toBe(true);
  });

  beforeEach(() => {
    useBookingStore.setState({
      appState: 'LOBBY',
      introPhase: 'counting',
      introComplete: false,
      viewMode: '3d',
      webglOk: true,
      reducedMotion: false,
      isTransitioning: false,
      booking: null,
      checkoutOpen: false,
      houseLightsMode: 'map',
    });
  });

  it('transitions LEADER -> DOORS -> LOBBY cleanly and tracks transient scroll progress', () => {
    const store = useBookingStore.getState();
    store.startIntro();
    expect(useBookingStore.getState().appState).toBe('LEADER');
    expect(useBookingStore.getState().introPhase).toBe('counting');
    expect(useBookingStore.getState().introComplete).toBe(false);
    expect(getIntroProgress()).toBe(0);

    // First skip while counting jumps to Enter Experience ready state
    useBookingStore.getState().skipIntro();
    expect(useBookingStore.getState().appState).toBe('LEADER');
    expect(useBookingStore.getState().introPhase).toBe('ready');

    // Entering doors in 3D
    useBookingStore.getState().beginDoors();
    expect(useBookingStore.getState().appState).toBe('DOORS');
    expect(useBookingStore.getState().introPhase).toBe('entering');
    expect(getIntroProgress()).toBe(0);

    useBookingStore.getState().completeIntro();
    expect(useBookingStore.getState().appState).toBe('LOBBY');
    expect(useBookingStore.getState().introComplete).toBe(true);
    expect(getIntroProgress()).toBe(1);

    // ?intro=0 path (skipIntro(true)) bypasses straight to LOBBY
    useBookingStore.getState().startIntro();
    useBookingStore.getState().skipIntro(true);
    expect(useBookingStore.getState().appState).toBe('LOBBY');
    expect(useBookingStore.getState().introComplete).toBe(true);

    // completeIntro routes directly to 2D MAP when WebGL is disabled
    useBookingStore.getState().startIntro();
    useBookingStore.getState().setWebglOk(false);
    useBookingStore.getState().completeIntro();
    expect(useBookingStore.getState().appState).toBe('MAP');
    expect(useBookingStore.getState().viewMode).toBe('2d');
    expect(useBookingStore.getState().introComplete).toBe(true);
  });

  it('skips DOORS when reducedMotion is enabled and enters 2D MAP when WebGL is off', () => {
    const store = useBookingStore.getState();
    store.startIntro();
    store.setReducedMotion(true);
    useBookingStore.getState().beginDoors();
    expect(useBookingStore.getState().appState).toBe('LOBBY');
    expect(useBookingStore.getState().introComplete).toBe(true);

    useBookingStore.getState().startIntro();
    useBookingStore.getState().setWebglOk(false);
    expect(useBookingStore.getState().appState).toBe('LEADER');
    useBookingStore.getState().beginDoors();
    expect(useBookingStore.getState().appState).toBe('MAP');
    expect(useBookingStore.getState().viewMode).toBe('2d');
    expect(useBookingStore.getState().introComplete).toBe(true);
  });
});

describe('Booking flow (Terms & Payment -> Ripple -> QR Pass)', () => {
  beforeEach(() => {
    const firstShowtime = SHOWTIMES[0].id;
    useBookingStore.setState({
      appState: 'MAP',
      viewMode: '3d',
      webglOk: true,
      isTransitioning: false,
      showtimeId: firstShowtime,
      selectedSeatIds: [],
      hoveredSeatId: null,
      booking: null,
      checkoutOpen: false,
      paymentMethod: 'card',
      trailerSoundOn: false,
      houseLightsMode: 'map',
    });
  });

  it('confirms booking with chosen payment method, emits ripple, marks seats taken, and keeps them taken across bookAnother()', async () => {
    const store = useBookingStore.getState();
    const taken = new Set(store.takenByShowtime[store.showtimeId]);
    const available = ALL_SEATS.filter((s) => !taken.has(s.id)).slice(0, 2);
    expect(available).toHaveLength(2);

    expect(store.toggleSeat(available[0].id)).toBe('selected');
    expect(store.toggleSeat(available[1].id)).toBe('selected');

    store.setHoveredSeat(available[0].id);
    store.setCheckoutOpen(true);
    expect(useBookingStore.getState().hoveredSeatId).toBeNull();

    useBookingStore.getState().setPaymentMethod('esewa');
    const booking = useBookingStore.getState().confirmBooking();
    expect(booking).not.toBeNull();
    expect(booking?.id).toMatch(/^CIN-[A-Z0-9]{6}$/);
    expect(booking?.total).toBe(1120);
    expect(booking?.paymentMethod).toBe('esewa');

    const afterConfirm = useBookingStore.getState();
    expect(afterConfirm.selectedSeatIds).toEqual([]);
    expect(afterConfirm.checkoutOpen).toBe(false);
    expect(afterConfirm.confirmRippleEvent?.seatIds).toEqual(booking?.seatIds);
    for (const id of booking!.seatIds) {
      expect(afterConfirm.takenByShowtime[afterConfirm.showtimeId]).toContain(id);
    }

    afterConfirm.enterPass();
    expect(useBookingStore.getState().appState).toBe('PASS');
    expect(useBookingStore.getState().houseLightsMode).toBe('pass');
    expect(useBookingStore.getState().trailerSoundOn).toBe(false);

    const payload = buildTicketQrPayload(booking!, SHOWTIMES[0].label);
    const parsed = JSON.parse(payload) as {
      id: string;
      showtime: string;
      seats: string[];
      total: number;
    };
    expect(parsed.id).toBe(booking?.id);
    expect(parsed.seats).toEqual(booking?.seatIds);
    expect(parsed.total).toBe(1120);

    const dataUrl = await QRCode.toDataURL(payload);
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);

    useBookingStore.getState().bookAnother();
    const reset = useBookingStore.getState();
    expect(reset.appState).toBe('LOBBY');
    expect(reset.booking).toBeNull();
    expect(reset.paymentMethod).toBe('card');
    for (const id of booking!.seatIds) {
      expect(reset.takenByShowtime[reset.showtimeId]).toContain(id);
    }
  });

  it('completes booking cleanly in 2D-only path when WebGL is unavailable', () => {
    const store = useBookingStore.getState();
    store.setWebglOk(false);

    const taken = new Set(store.takenByShowtime[store.showtimeId]);
    const pick = ALL_SEATS.find((s) => !taken.has(s.id))!;
    expect(store.toggleSeat(pick.id)).toBe('selected');

    const booking = useBookingStore.getState().confirmBooking();
    expect(booking).not.toBeNull();
    useBookingStore.getState().enterPass();
    expect(useBookingStore.getState().appState).toBe('PASS');

    useBookingStore.getState().bookAnother();
    expect(useBookingStore.getState().appState).toBe('MAP');
    expect(useBookingStore.getState().viewMode).toBe('2d');
  });
});

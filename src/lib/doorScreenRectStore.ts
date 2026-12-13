export type NormalizedRect = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export type DoorScreenRect = NormalizedRect & {
  floorY: number;
  innerAperture: NormalizedRect;
  seamX: number;
  hinges: {
    topLeft: NormalizedRect;
    botLeft: NormalizedRect;
    topRight: NormalizedRect;
    botRight: NormalizedRect;
  };
  handlePlate: NormalizedRect;
  handleLever: NormalizedRect;
  keyhole: {
    x: number;
    y: number;
    r: number;
  };
  wallGlow: {
    cx: number;
    cy: number;
    rx: number;
    ry: number;
  };
};

export const DEFAULT_DOOR_SCREEN_RECT: DoorScreenRect = {
  left: 0.328,
  right: 0.672,
  top: 0.175,
  bottom: 0.825,
  floorY: 0.825,
  innerAperture: {
    left: 0.334,
    right: 0.666,
    top: 0.184,
    bottom: 0.823,
  },
  seamX: 0.5,
  hinges: {
    topLeft: { left: 0.334, right: 0.337, top: 0.251, bottom: 0.281 },
    botLeft: { left: 0.334, right: 0.337, top: 0.745, bottom: 0.775 },
    topRight: { left: 0.663, right: 0.666, top: 0.251, bottom: 0.281 },
    botRight: { left: 0.663, right: 0.666, top: 0.745, bottom: 0.775 },
  },
  handlePlate: {
    left: 0.509,
    right: 0.517,
    top: 0.512,
    bottom: 0.567,
  },
  handleLever: {
    left: 0.511,
    right: 0.537,
    top: 0.522,
    bottom: 0.53,
  },
  keyhole: {
    x: 0.513,
    y: 0.553,
    r: 0.0014,
  },
  wallGlow: {
    cx: 0.5,
    cy: 0.24,
    rx: 0.45,
    ry: 0.6,
  },
};

let cachedDoorScreenRect: DoorScreenRect = structuredClone(
  DEFAULT_DOOR_SCREEN_RECT,
);
const listeners = new Set<(rect: DoorScreenRect) => void>();

export function getDoorScreenRect(): DoorScreenRect {
  return cachedDoorScreenRect;
}

export function setDoorScreenRect(rect: DoorScreenRect): void {
  if (
    !Number.isFinite(rect.left) ||
    !Number.isFinite(rect.right) ||
    !Number.isFinite(rect.top) ||
    !Number.isFinite(rect.bottom) ||
    !Number.isFinite(rect.floorY)
  ) {
    return;
  }
  cachedDoorScreenRect = rect;
  for (const listener of listeners) {
    listener(cachedDoorScreenRect);
  }
}

export function subscribeDoorScreenRect(
  listener: (rect: DoorScreenRect) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

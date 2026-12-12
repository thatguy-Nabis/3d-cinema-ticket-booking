import * as THREE from 'three';
import { HALL, HALL_DERIVED } from '@/config/hall.config';
import {
  introTimeline,
  OUTER_DOOR_LEAF_W,
  OUTER_DOOR_SEAM_HALF,
} from './introTimeline';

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

const DEFAULT_DOOR_SCREEN_RECT: DoorScreenRect = {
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

const scratchBox = new THREE.Box3();
const scratchCorner = new THREE.Vector3();
let scratchCamera: THREE.PerspectiveCamera | null = null;

function round4(v: number): number {
  return Number(v.toFixed(4));
}

function projectPoint(
  x: number,
  y: number,
  z: number,
  camera: THREE.Camera,
): { x: number; y: number } {
  scratchCorner.set(x, y, z).project(camera);
  return {
    x: (scratchCorner.x + 1) * 0.5,
    y: (1 - scratchCorner.y) * 0.5,
  };
}

function projectWorldBox(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  camera: THREE.Camera,
): NormalizedRect {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;

  for (let ix = 0; ix < 2; ix++) {
    for (let iy = 0; iy < 2; iy++) {
      for (let iz = 0; iz < 2; iz++) {
        scratchCorner
          .set(
            ix === 0 ? minX : maxX,
            iy === 0 ? minY : maxY,
            iz === 0 ? minZ : maxZ,
          )
          .project(camera);
        const sx = (scratchCorner.x + 1) * 0.5;
        const sy = (1 - scratchCorner.y) * 0.5;
        if (sx < left) left = sx;
        if (sx > right) right = sx;
        if (sy < top) top = sy;
        if (sy > bottom) bottom = sy;
      }
    }
  }

  return {
    left: round4(left),
    right: round4(right),
    top: round4(top),
    bottom: round4(bottom),
  };
}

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

export function computeDoorScreenRectFromCamera(
  scene: THREE.Scene,
  camera: THREE.Camera,
): DoorScreenRect | null {
  const doorsObj = scene.getObjectByName('intro-outer-doors');
  if (!doorsObj) {
    return null;
  }
  doorsObj.updateWorldMatrix(true, true);
  camera.updateMatrixWorld();
  scratchBox.setFromObject(doorsObj);
  if (scratchBox.isEmpty()) {
    return null;
  }

  const outerRect = projectWorldBox(
    scratchBox.min.x,
    scratchBox.max.x,
    scratchBox.min.y,
    scratchBox.max.y,
    scratchBox.min.z,
    scratchBox.max.z,
    camera,
  );

  // Exact world coordinates matching OuterDoubleDoors in IntroDoors.tsx & wall decal in Vestibule.tsx
  const doorX = HALL_DERIVED.hallDoorCenterX;
  const outerZ = HALL_DERIVED.outerDoorZ;
  const leafW = OUTER_DOOR_LEAF_W; // 1.0
  const seamHalf = OUTER_DOOR_SEAM_HALF; // 0.002
  const floorGap = 0.008;
  const leafH = HALL.outerDoorHeight - floorGap; // 2.192
  const leafThickness = 0.045;
  const faceZ = outerZ - leafThickness * 0.5;
  const hingeHalfX = leafW + seamHalf; // 1.002

  const floorPt = projectPoint(doorX, 0, outerZ - 0.078, camera);
  const floorY = round4(
    Number.isFinite(floorPt.y) ? floorPt.y : outerRect.bottom,
  );

  const innerAperture = projectWorldBox(
    doorX - hingeHalfX,
    doorX + hingeHalfX,
    floorGap,
    floorGap + leafH,
    faceZ,
    faceZ + 0.001,
    camera,
  );

  const seamPt = projectPoint(doorX, 1.1, faceZ - 0.006, camera);

  // Knuckle hinges (vertical cylinders on outer edges, viewer-left is +x side, viewer-right is -x side)
  const topHingeY = floorGap + leafH - 0.28; // 1.92
  const botHingeY = floorGap + 0.22; // 0.228
  const hingeHalfH = 0.05;
  const hingeR = 0.009;
  const leftHingeX = doorX + (hingeHalfX - 0.004);
  const rightHingeX = doorX - (hingeHalfX - 0.004);

  const topLeft = projectWorldBox(
    leftHingeX - hingeR,
    leftHingeX + hingeR,
    topHingeY - hingeHalfH,
    topHingeY + hingeHalfH,
    faceZ - hingeR,
    faceZ + hingeR,
    camera,
  );
  const botLeft = projectWorldBox(
    leftHingeX - hingeR,
    leftHingeX + hingeR,
    botHingeY - hingeHalfH,
    botHingeY + hingeHalfH,
    faceZ - hingeR,
    faceZ + hingeR,
    camera,
  );
  const topRight = projectWorldBox(
    rightHingeX - hingeR,
    rightHingeX + hingeR,
    topHingeY - hingeHalfH,
    topHingeY + hingeHalfH,
    faceZ - hingeR,
    faceZ + hingeR,
    camera,
  );
  const botRight = projectWorldBox(
    rightHingeX - hingeR,
    rightHingeX + hingeR,
    botHingeY - hingeHalfH,
    botHingeY + hingeHalfH,
    faceZ - hingeR,
    faceZ + hingeR,
    camera,
  );

  // White lever handle on viewer-right leaf (-x side), world plate center (doorX - 0.077, 1.0, faceZ - 0.006)
  const plateWorldX = doorX - hingeHalfX + (leafW - 0.075); // doorX - 0.077
  const handlePlate = projectWorldBox(
    plateWorldX - 0.024,
    plateWorldX + 0.024,
    1.0 - 0.09,
    1.0 + 0.09,
    faceZ - 0.012,
    faceZ,
    camera,
  );

  // Horizontal lever pointing right (-x), world center (plateWorldX - 0.068, 1.044, faceZ - 0.036)
  const leverCenterX = plateWorldX - 0.068;
  const handleLever = projectWorldBox(
    leverCenterX - 0.078,
    leverCenterX + 0.078,
    1.044 - 0.01,
    1.044 + 0.01,
    faceZ - 0.045,
    faceZ - 0.027,
    camera,
  );

  const keyCenterPt = projectPoint(plateWorldX, 1.0 - 0.048, faceZ - 0.014, camera);
  const keyEdgePt = projectPoint(
    plateWorldX + 0.0085,
    1.0 - 0.048,
    faceZ - 0.014,
    camera,
  );

  // Radial wall glow plane in Vestibule.tsx (5.4 m x 4.0 m centered at y = 2.0, z = outerZ - 0.078)
  const glowZ = outerZ - 0.078;
  const glowCenter = projectPoint(doorX, 2.0, glowZ, camera);
  const glowRightEdge = projectPoint(doorX - 2.7, 2.0, glowZ, camera);
  const glowTopEdge = projectPoint(doorX, 4.0, glowZ, camera);

  return {
    ...outerRect,
    floorY,
    innerAperture,
    seamX: round4(seamPt.x),
    hinges: {
      topLeft,
      botLeft,
      topRight,
      botRight,
    },
    handlePlate,
    handleLever,
    keyhole: {
      x: round4(keyCenterPt.x),
      y: round4(keyCenterPt.y),
      r: round4(Math.max(0.0005, Math.abs(keyEdgePt.x - keyCenterPt.x))),
    },
    wallGlow: {
      cx: round4(glowCenter.x),
      cy: round4(glowCenter.y),
      rx: round4(Math.max(0.1, Math.abs(glowRightEdge.x - glowCenter.x))),
      ry: round4(Math.max(0.1, Math.abs(glowCenter.y - glowTopEdge.y))),
    },
  };
}

export function computeDoorScreenRectForViewport(
  scene: THREE.Scene,
  width: number,
  height: number,
): DoorScreenRect | null {
  const startPose = introTimeline(0);
  const aspect = Math.max(0.1, width / Math.max(1, height));
  if (!scratchCamera) {
    scratchCamera = new THREE.PerspectiveCamera(
      startPose.camera.fov,
      aspect,
      0.1,
      80,
    );
  } else {
    scratchCamera.fov = startPose.camera.fov;
    scratchCamera.aspect = aspect;
  }
  scratchCamera.position.set(...startPose.camera.position);
  scratchCamera.updateProjectionMatrix();
  scratchCamera.lookAt(...startPose.camera.target);
  scratchCamera.updateMatrixWorld();

  return computeDoorScreenRectFromCamera(scene, scratchCamera);
}

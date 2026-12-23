/**
 * The scene of `ar-gestures.html` with its controls and gestures: the same in
 * AR and in the desk view. The page hands it a camera per frame.
 *
 * Sidecar: `gesture-stage.ts.md`.
 */
import * as THREE from "three";
import {
  NO_GESTURE,
  gestureStep,
  type ArEditKind,
  type ArItemPose,
  type GestureEvent,
  type GestureParams,
  type GestureStep,
} from "../../ar-edit/ar-gesture";
import {
  createHeightHandle,
  drawHandlePicture,
} from "../../ar-edit/ar-height-handle";
import {
  arParts,
  handleSpot,
  touchTargetAt,
  type ArParts,
  type HeldRing,
} from "../../ar-edit/ar-parts";
import { listenToFingers } from "../../ar-edit/ar-pointers";
import {
  groundDistanceM,
  metresPerPxAt,
  metresPerPxAtOneM,
  projectToScreen,
  type ArView,
} from "../../ar-edit/ar-view";
import { createGizmo, drawGizmoPictures } from "../../editor3d/editor3d-gizmo";
import type { GizmoHandle, ScreenPoint } from "../../editor3d/gizmo-maths";
import { pickObject } from "../../object-pick";
import { gestureBody, type GestureBody } from "./gesture-bodies";
import {
  itemSelected,
  selectedEdited,
  type GestureItemId,
  type GestureItemsStore,
} from "./gesture-items";

const RAD = Math.PI / 180;
const SIZE_BOUNDS = { min: 0.1, max: 20 };
/** Just over the floor: from eye height the 3D view's own heights draw the
 *  knob off its ring. */
const LIFTS = { ringM: 0.005, discM: 0.01, dotM: 0.015, knobM: 0.015 };
/** The value's words stand this far over the item, and as far inside the
 *  screen. */
const LABEL_OVER_PX = 34;
const LABEL_EDGE_PX = 56;

export interface StageLabel {
  readonly text: string;
  readonly at: ScreenPoint;
}

const ITEM_IDS: readonly GestureItemId[] = ["model", "picture", "pin"];

const metres = (m: number): string => `${m.toFixed(m < 10 ? 2 : 1)} m`;

/** The value that changes, in words as short as they get. */
function valueText(
  kind: ArEditKind,
  view: ArView,
  from: ArItemPose,
  now: ArItemPose,
): string {
  switch (kind) {
    case "move":
      return metres(groundDistanceM(view, now));
    case "size":
      return metres(now.sizeM);
    case "lift":
      return metres(now.liftM);
    case "turn": {
      const by = now.headingDeg - from.headingDeg;
      return `${Math.round(by - 360 * Math.round(by / 360))}°`;
    }
  }
}

const HOVERED: Readonly<Record<ArEditKind, GizmoHandle | null>> = {
  move: "move",
  turn: "turn",
  size: "dot",
  lift: null,
};

export interface GestureStage {
  readonly scene: THREE.Scene;
  /** Puts the scene on the floor at `at`, its north along `yaw` (radians
   *  about y), and shows it. */
  place(at: THREE.Vector3, yaw: number): void;
  /** Reads the fingers and draws the controls for this frame's camera; the
   *  page renders after it. */
  frame(from: THREE.PerspectiveCamera): void;
  /** Lets the item go; a gesture that is on is taken back. */
  letGo(): void;
  /** Where things are drawn (CSS px), for the browser test to aim at. */
  spots(): Readonly<Record<string, ScreenPoint | null>>;
  dispose(): void;
}

/** The side of the item its height handle stands on. */
const sideOf = (parts: ArParts | null) => parts?.handle?.side;

export function createGestureStage(input: {
  readonly store: GestureItemsStore;
  readonly params: GestureParams;
  /** Covers the screen; the fingers are read on it. */
  readonly root: HTMLElement;
  /** The value beside the item, or null; told every frame. */
  readonly showLabel: (label: StageLabel | null) => void;
}): GestureStage {
  const { store, params, root } = input;
  const scene = new THREE.Scene();
  /** The floor and what stands on it: x east, z south, y 0 the floor. */
  const world = new THREE.Group();
  world.visible = false;
  scene.add(world, new THREE.HemisphereLight(0xffffff, 0x667788, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(2, 6, 3);
  scene.add(sun);

  const bodies = new Map<GestureItemId, GestureBody>();
  const roots = new Map<GestureItemId, THREE.Object3D>();
  for (const id of ITEM_IDS) {
    const made = gestureBody(id);
    bodies.set(id, made);
    roots.set(id, made.body);
    world.add(made.body);
  }
  const gizmo = createGizmo(world, drawGizmoPictures(), LIFTS);
  const handle = createHeightHandle(world, drawHandlePicture());

  let camera: THREE.PerspectiveCamera | null = null;
  let view: ArView | null = null;
  let step: GestureStep = {
    state: NO_GESTURE,
    pose: null,
    changing: null,
    edit: null,
    tap: null,
  };
  let parts: ArParts | null = null;
  /** What the controls were when the value began to change. */
  let held: {
    readonly ring: HeldRing;
    readonly from: ArItemPose;
    readonly place: ArParts["handle"];
  } | null = null;
  let side: 1 | -1 = 1;

  const selectedPose = (): ArItemPose | null => {
    const { selected, poses } = store.getState();
    return selected && poses[selected];
  };

  function itemAt(at: ScreenPoint): GestureItemId | null {
    if (camera === null || view === null) return null;
    const ndc = {
      x: (at.x / view.widthPx) * 2 - 1,
      y: 1 - (at.y / view.heightPx) * 2,
    };
    return pickObject(camera, roots, { ndc }) as GestureItemId | null;
  }

  function send(event: GestureEvent): void {
    if (view === null || !world.visible) return;
    const pose = selectedPose();
    const selected = pose && { pose, sizeBounds: SIZE_BOUNDS };
    step = gestureStep(
      step.state,
      event,
      { view, groundY: 0, selected },
      params,
    );
    if (step.edit !== null) store.dispatch(selectedEdited(step.edit));
    if (step.tap !== null) {
      store.dispatch(itemSelected(step.tap.itemId as GestureItemId | null));
    }
    holdControls();
    layOut();
  }

  /** The ring and the handle go with a value from where they were when it
   *  began to change. */
  function holdControls(): void {
    const kind = step.changing;
    const from = selectedPose();
    if (kind === null || from === null || parts === null) {
      held = null;
    } else if (held?.ring.kind !== kind) {
      held = {
        ring: { kind, ringM: parts.ringM, sizeM: from.sizeM },
        from,
        place: parts.handle,
      };
    }
  }

  /** Where the controls are now; a finger that lands next meets these. */
  function layOut(): void {
    const { selected } = store.getState();
    const pose = step.pose ?? selectedPose();
    if (selected === null || pose === null || view === null) {
      parts = null;
      return;
    }
    const { halfWidth, height } = bodies.get(selected)!;
    parts = arParts({
      view,
      groundY: 0,
      pose,
      shape: {
        halfWidthM: halfWidth * pose.sizeM,
        heightM: height * pose.sizeM,
      },
      turns: true,
      side,
      ...(held && { held: held.ring }),
      ...(held?.ring.kind === "lift" && { keepHandle: held.place }),
    });
    side = sideOf(parts) ?? side;
  }

  const fingers = listenToFingers({
    root,
    send,
    targetAt: (at) =>
      view === null
        ? { part: null, itemId: null }
        : touchTargetAt(view, parts, at, itemAt),
  });

  function readView(from: THREE.PerspectiveCamera): ArView {
    world.updateMatrixWorld();
    const eye = world.worldToLocal(
      new THREE.Vector3().setFromMatrixPosition(from.matrixWorld),
    );
    return {
      viewProjection: from.projectionMatrix
        .clone()
        .multiply(from.matrixWorldInverse)
        .multiply(world.matrixWorld)
        .toArray(),
      eye: { x: eye.x, y: eye.y, z: eye.z },
      widthPx: root.clientWidth,
      heightPx: root.clientHeight,
    };
  }

  function drawItems(): void {
    const { poses, selected } = store.getState();
    for (const [id, body] of roots) {
      const pose = (id === selected && step.pose) || poses[id];
      body.position.set(pose.x, pose.liftM, pose.z);
      body.rotation.y = (180 - pose.headingDeg) * RAD;
      body.scale.setScalar(pose.sizeM);
    }
  }

  function drawControls(now: ArView): void {
    if (parts === null) {
      gizmo.update(null);
      handle.update(null);
      return;
    }
    const spritePerPx = metresPerPxAtOneM(now);
    const kind = step.changing;
    const { layout, base } = parts;
    gizmo.update({
      layout,
      spritePerPx,
      groundY: () => 0,
      hovered: kind && HOVERED[kind],
    });
    // The arrow goes while another value changes; the line to the ground stays,
    // for it shows how high the item hangs and over which spot.
    const at = kind === null || kind === "lift" ? handleSpot(now, parts) : null;
    handle.update({
      at,
      ground: { x: layout.centre.x, y: 0, z: layout.centre.z },
      baseY: base.y,
      metresPerPx: metresPerPxAt(now, base) ?? 0,
      spritePerPx,
      held: kind === "lift",
    });
  }

  /** Over the item: at its side a wide item near the screen's edge leaves no
   *  room, and the hand comes from below. */
  function labelOf(now: ArView): StageLabel | null {
    const { selected } = store.getState();
    const { pose, changing } = step;
    if (selected === null || pose === null || changing === null) return null;
    if (held === null || parts === null) return null;
    const base = projectToScreen(now, parts.base);
    const metresPerPx = metresPerPxAt(now, parts.base);
    if (base === null || metresPerPx === null) return null;
    const tall = (bodies.get(selected)!.height * pose.sizeM) / metresPerPx;
    const within = (v: number, most: number) =>
      Math.min(most - LABEL_EDGE_PX, Math.max(LABEL_EDGE_PX, v));
    return {
      text: valueText(changing, now, held.from, pose),
      at: {
        x: within(base.x, now.widthPx),
        y: within(base.y - tall - LABEL_OVER_PX, now.heightPx),
      },
    };
  }

  function spots(): Readonly<Record<string, ScreenPoint | null>> {
    const now = view;
    if (now === null) return {};
    const on = (p: { x: number; z: number }, y = 0) =>
      projectToScreen(now, { x: p.x, y, z: p.z });
    const { poses } = store.getState();
    const items = ITEM_IDS.map((id) => {
      const { liftM, sizeM } = poses[id];
      return [id, on(poses[id], liftM + (bodies.get(id)!.height * sizeM) / 2)];
    });
    const { knob, dots } = parts?.layout ?? {};
    const lift = parts && handleSpot(now, parts);
    return {
      ...(Object.fromEntries(items) as Record<string, ScreenPoint | null>),
      knob: knob ? on(knob) : null,
      dot: dots?.[0] ? on(dots[0]) : null,
      handle: lift && on(lift, lift.y),
    };
  }

  return {
    scene,
    spots,
    place(at, yaw) {
      world.position.copy(at);
      world.rotation.y = yaw;
      world.visible = true;
    },
    frame(from) {
      camera = from;
      view = readView(from);
      if (!world.visible) return;
      fingers.flush();
      layOut();
      drawItems();
      drawControls(view);
      input.showLabel(labelOf(view));
    },
    letGo() {
      send({ kind: "reset" });
      store.dispatch(itemSelected(null));
      layOut();
    },
    dispose() {
      fingers.dispose();
      gizmo.dispose();
      handle.dispose();
      world.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const { geometry, material } = o as THREE.Mesh<
          THREE.BufferGeometry,
          THREE.MeshBasicMaterial
        >;
        geometry.dispose();
        material.map?.dispose();
        material.dispose();
      });
      input.showLabel(null);
    },
  };
}

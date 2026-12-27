/**
 * The scene of `ar-gestures.html` with its controls and gestures: the same in
 * AR and in the desk view. The page hands it a camera per frame.
 *
 * Sidecar: `gesture-stage.ts.md`.
 */
import * as THREE from "three";
import {
  NO_STEP,
  gestureStep,
  type ArEditKind,
  type ArItemPose,
  type GestureEvent,
  type GestureParams,
  type GestureStep,
} from "../../ar-edit/ar-gesture";
import {
  createArControls,
  drawControlPictures,
} from "../../ar-edit/ar-controls";
import { listenToFingers } from "../../ar-edit/ar-pointers";
import {
  groundDistanceM,
  projectToScreen,
  type ArView,
} from "../../ar-edit/ar-view";
import type { ScreenPoint } from "../../editor3d/gizmo-maths";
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
  const controls = createArControls(world, drawControlPictures());

  let camera: THREE.PerspectiveCamera | null = null;
  let view: ArView | null = null;
  let step: GestureStep = NO_STEP;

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
    layOut();
  }

  /** Where the controls are now; a finger that lands next meets these. */
  function layOut(): void {
    if (view === null) return;
    const { selected } = store.getState();
    const stored = selectedPose();
    if (selected === null || stored === null) {
      controls.layOut(view, null);
      return;
    }
    const { halfWidth, height } = bodies.get(selected)!;
    const shown = step.pose ?? stored;
    const shape = {
      halfWidthM: halfWidth * shown.sizeM,
      heightM: height * shown.sizeM,
    };
    const { changing } = step;
    controls.layOut(view, { stored, shown, changing, shape, groundY: 0 });
  }

  const fingers = listenToFingers({
    root,
    send,
    targetAt: (at) =>
      view === null
        ? { part: null, itemId: null }
        : controls.targetAt(view, at, itemAt),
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

  function labelOf(now: ArView): StageLabel | null {
    const { pose, changing } = step;
    const from = controls.from();
    const at = controls.labelAt(now);
    if (pose === null || changing === null || !from || !at) return null;
    return { text: valueText(changing, now, from, pose), at };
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
    return {
      ...(Object.fromEntries(items) as Record<string, ScreenPoint | null>),
      ...controls.spots(now),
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
      controls.draw(view);
      input.showLabel(labelOf(view));
    },
    letGo() {
      send({ kind: "reset" });
      store.dispatch(itemSelected(null));
      layOut();
    },
    dispose() {
      fingers.dispose();
      controls.dispose();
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

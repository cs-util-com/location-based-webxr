/**
 * The controls of the selected item in AR, drawn: the ring on the ground with
 * its knob and dots, the height handle, and the place for a name or a value.
 * They go with a value from where they were when it began to change.
 *
 * @see ar-controls.ts.md
 */
import type { Object3D, Texture } from "three";
import {
  createGizmo,
  drawGizmoPictures,
  type GizmoPictures,
} from "../editor3d/editor3d-gizmo.js";
import {
  GIZMO,
  type GizmoHandle,
  type ScreenPoint,
  type WorldPoint,
} from "../editor3d/gizmo-maths.js";
import type { ArEditKind, ArItemPose, TouchTarget } from "./ar-gesture.js";
import { createHeightHandle, drawHandlePicture } from "./ar-height-handle.js";
import {
  arParts,
  handleSpot,
  touchTargetAt,
  type ArParts,
  type HandlePlace,
  type HeldRing,
  type ItemShape,
} from "./ar-parts.js";
import {
  metresPerPxAt,
  metresPerPxAtOneM,
  projectToScreen,
  type ArView,
} from "./ar-view.js";

/** Just over the floor: from eye height the 3D view's own heights draw the
 *  knob off its ring. */
const LIFTS = { ringM: 0.005, discM: 0.01, dotM: 0.015, knobM: 0.015 };
/** The words stand this far over the item, and as far inside the screen. */
const LABEL_OVER_PX = 34;
const LABEL_EDGE_PX = 56;

const HOVERED: Readonly<Record<ArEditKind, GizmoHandle | null>> = {
  move: "move",
  turn: "turn",
  size: "dot",
  lift: null,
};

/** What is painted for the controls: on a 2D canvas, once. */
export interface ControlPictures {
  readonly gizmo: GizmoPictures;
  readonly handle: Texture;
}
export const drawControlPictures = (): ControlPictures => ({
  gizmo: drawGizmoPictures(),
  handle: drawHandlePicture(),
});

/** The selected item. */
export interface ControlledItem {
  readonly stored: ArItemPose;
  /** What is shown while a gesture holds it; else the stored pose. */
  readonly shown: ArItemPose;
  readonly changing: ArEditKind | null;
  readonly shape: ItemShape;
  readonly groundY: number;
  /** Whether it has the knob, the dots and the height handle; each unless
   *  said otherwise. */
  readonly turns?: boolean;
  readonly sizes?: boolean;
  readonly lifts?: boolean;
}

export interface ArControls {
  /** Where the controls are now; a finger that lands next meets these. Null:
   *  nothing is selected. */
  layOut(view: ArView, item: ControlledItem | null): void;
  /** What a finger at `at` comes down on. */
  targetAt(
    view: ArView,
    at: ScreenPoint,
    itemAt: (at: ScreenPoint) => string | null,
  ): TouchTarget;
  /** Draws what was laid out. */
  draw(view: ArView): void;
  /** The pose at which the value began to change; null while none does. */
  from(): ArItemPose | null;
  /** Where the item's name or value stands: over it, and always on the
   *  screen. Null while nothing of it is ahead. */
  labelAt(view: ArView): ScreenPoint | null;
  /** Where the parts are drawn, for a browser test to aim at. */
  spots(
    view: ArView,
  ): Readonly<Record<"knob" | "dot" | "handle", ScreenPoint | null>>;
  dispose(): void;
}

/** Draws into `parent`, whose axes are those of the views. */
export function createArControls(
  parent: Object3D,
  pictures: ControlPictures,
): ArControls {
  const gizmo = createGizmo(parent, pictures.gizmo, LIFTS);
  const handle = createHeightHandle(parent, pictures.handle);
  // For whoever looks for them in the scene.
  gizmo.parts.ring.name = "ring";
  gizmo.parts.knob.name = "knob";
  gizmo.parts.dots[0]!.name = "dot";
  handle.parts.arrow.name = "handle";
  let item: ControlledItem | null = null;
  let parts: ArParts | null = null;
  /** What the controls were when the value began to change. */
  let held: {
    readonly ring: HeldRing;
    readonly from: ArItemPose;
    readonly place: HandlePlace | null;
  } | null = null;
  let side: 1 | -1 = 1;

  function hold({ changing: kind, stored: from }: ControlledItem): void {
    if (kind === null) held = null;
    else if (held?.ring.kind !== kind) {
      const ringM = parts?.ringM ?? GIZMO.modelRingPerSizeM * from.sizeM;
      const ring = { kind, ringM, sizeM: from.sizeM };
      held = { ring, from, place: parts?.handle ?? null };
    }
  }

  const drawnAt = (
    view: ArView,
    spot: { readonly x: number; readonly z: number } | null | undefined,
    y: number,
  ): ScreenPoint | null =>
    spot ? projectToScreen(view, { x: spot.x, y, z: spot.z }) : null;

  return {
    layOut(view, next) {
      item = next;
      if (next === null) {
        held = null;
        parts = null;
        return;
      }
      hold(next);
      parts = arParts({
        view,
        groundY: next.groundY,
        pose: next.shown,
        shape: next.shape,
        turns: next.turns ?? true,
        sizes: next.sizes ?? true,
        lifts: next.lifts ?? true,
        side,
        ...(held && { held: held.ring }),
        ...(held?.ring.kind === "lift" && { keepHandle: held.place }),
      });
      side = parts?.handle?.side ?? side;
    },
    targetAt: (view, at, itemAt) => touchTargetAt(view, parts, at, itemAt),
    draw(view) {
      if (parts === null || item === null) {
        gizmo.update(null);
        handle.update(null);
        return;
      }
      const spritePerPx = metresPerPxAtOneM(view);
      const { changing: kind, groundY } = item;
      const { layout, base } = parts;
      gizmo.update({
        layout,
        spritePerPx,
        groundY: () => groundY,
        hovered: kind && HOVERED[kind],
      });
      // The arrow goes while another value changes; the line to the ground
      // stays, for it shows how high the item hangs and over which spot.
      const hasArrow = kind === null || kind === "lift";
      handle.update({
        at: hasArrow ? handleSpot(view, parts) : null,
        ground: { x: layout.centre.x, y: groundY, z: layout.centre.z },
        baseY: base.y,
        metresPerPx: metresPerPxAt(view, base) ?? 0,
        spritePerPx,
        held: kind === "lift",
      });
    },
    from: () => held?.from ?? null,
    // At its side a wide item near the screen's edge leaves no room, and the
    // hand comes from below.
    labelAt(view) {
      if (item === null) return null;
      const { shown, shape, groundY } = item;
      const foot: WorldPoint = {
        x: shown.x,
        y: groundY + shown.liftM,
        z: shown.z,
      };
      const base = projectToScreen(view, foot);
      const metresPerPx = metresPerPxAt(view, foot);
      const top =
        base !== null && metresPerPx !== null
          ? { x: base.x, y: base.y - shape.heightM / metresPerPx }
          : projectToScreen(view, { ...foot, y: foot.y + shape.heightM });
      if (top === null) return null;
      const within = (v: number, most: number) =>
        Math.min(most - LABEL_EDGE_PX, Math.max(LABEL_EDGE_PX, v));
      return {
        x: within(top.x, view.widthPx),
        y: within(top.y - LABEL_OVER_PX, view.heightPx),
      };
    },
    spots(view) {
      const y = item?.groundY ?? 0;
      const { knob, dots } = parts?.layout ?? {};
      const lift = parts && handleSpot(view, parts);
      return {
        knob: drawnAt(view, knob, y),
        dot: drawnAt(view, dots?.[0], y),
        handle: lift && projectToScreen(view, lift),
      };
    },
    dispose() {
      gizmo.dispose();
      handle.dispose();
    },
  };
}

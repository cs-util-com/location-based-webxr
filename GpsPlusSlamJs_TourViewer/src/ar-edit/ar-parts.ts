/**
 * Where the controls of a selected item lie in AR: the editor's ring on the
 * ground, its knob and dots, and the height handle beside the item; and which
 * of them a finger meets. Pure.
 *
 * @see ar-parts.ts.md
 */
import {
  GIZMO,
  gizmoLayout,
  handleAt,
  type GizmoLayout,
  type GroundSpot,
  type ScreenPoint,
  type WorldPoint,
} from "../editor3d/gizmo-maths.js";
import type { ArEditKind, ArItemPose, TouchTarget } from "./ar-gesture.js";
import {
  beside,
  metresPerPxAt,
  projectToScreen,
  type ArView,
} from "./ar-view.js";

export const AR_PARTS = Object.freeze({
  /** The ring's radius on the screen: at least this, or its far side and its
   *  near side meet ten metres away... */
  ringLeastPx: 90,
  /** ...and at most this, or its dots leave a phone's screen close by. */
  ringMostPx: 150,
  /** A finger takes a part within a circle this wide. */
  gripPx: 48,
  /** The height handle as drawn. */
  handleWidthPx: 40,
  handleHeightPx: 64,
  /** Between the item's side and the handle's middle. */
  handleGapPx: 44,
  /** Kept free between the handle and the highest place of the knob. */
  clearPx: 6,
  /** With the eye less far over or under the ring than this, as a share of
   *  its distance (about 6 degrees), knob and dots are not shown. */
  flatShare: 0.1,
});

/** The item's outline, for what stands beside it (m). */
export interface ItemShape {
  readonly halfWidthM: number;
  readonly heightM: number;
}

/** A place on the screen from where the item's base is drawn (px). */
export interface HandlePlace {
  readonly side: 1 | -1;
  readonly dx: number;
  readonly dy: number;
}

/** The gesture that is on, for a ring that goes along with it. */
export interface HeldRing {
  readonly kind: ArEditKind;
  readonly ringM: number;
  readonly sizeM: number;
}

export interface ArParts {
  readonly layout: GizmoLayout;
  readonly ringM: number;
  /** Where the item's base is, in the air or on the ground. */
  readonly base: WorldPoint;
  /** Null while the item is off the screen, and for one that has none. */
  readonly handle: HandlePlace | null;
}

const clamp = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

const apart = (a: ScreenPoint, b: ScreenPoint): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

/** The ring's radius: the editor's for a model of this size, held between
 *  what can be told apart and what fits the screen. While a dot is dragged it
 *  grows with the size, so that the dot stays under the finger. */
function ringRadiusM(
  sizeM: number,
  metresPerPx: number,
  held: HeldRing | null,
): number {
  if (held?.kind === "size") return (held.ringM * sizeM) / held.sizeM;
  return clamp(
    GIZMO.modelRingPerSizeM * sizeM,
    AR_PARTS.ringLeastPx * metresPerPx,
    AR_PARTS.ringMostPx * metresPerPx,
  );
}

/** How far over the item's spot the knob can be drawn, wherever it points. */
function knobRisePx(
  view: ArView,
  centre: WorldPoint,
  spot: ScreenPoint,
  knobM: number,
): number {
  let rise = 0;
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    const at = projectToScreen(view, {
      x: centre.x + Math.sin(a) * knobM,
      y: centre.y,
      z: centre.z + Math.cos(a) * knobM,
    });
    if (at !== null) rise = Math.max(rise, spot.y - at.y);
  }
  return rise;
}

/** Whether any of the item's outline, `base` below its middle, is on the
 *  screen. */
const onScreen = (
  view: ArView,
  base: ScreenPoint | null,
  halfWidthPx: number,
  heightPx: number,
): boolean =>
  base !== null &&
  base.x + halfWidthPx > 0 &&
  base.x - halfWidthPx < view.widthPx &&
  base.y > 0 &&
  base.y - heightPx < view.heightPx;

/**
 * The height handle's place: beside the item, on the right unless that is off
 * the screen or it already stands on the left and fits there, and always above
 * every place the knob can take, so the two never cover each other. The same
 * height over the item's base wherever that is lifted to: the handle goes with
 * the finger that lifts.
 */
function handlePlace(input: {
  readonly view: ArView;
  readonly spot: ScreenPoint;
  readonly risePx: number;
  readonly halfWidthPx: number;
  readonly heightPx: number;
  readonly side: 1 | -1;
}): HandlePlace {
  const { view, spot, side } = input;
  const half = AR_PARTS.handleWidthPx / 2;
  const least = half + 4;
  const most = view.widthPx - least;
  const out = input.halfWidthPx + AR_PARTS.handleGapPx;
  const fits = (s: 1 | -1) =>
    spot.x + s * out >= least && spot.x + s * out <= most;
  const chosen = fits(side) || !fits(side === 1 ? -1 : 1) ? side : -side;
  const s = chosen === 1 ? 1 : -1;
  // An item wider than the screen: the handle stands over it.
  const x = clamp(spot.x + s * out, least, most);
  const over =
    input.risePx +
    AR_PARTS.gripPx / 2 +
    AR_PARTS.clearPx +
    AR_PARTS.handleHeightPx / 2;
  // The middle of a tall item close by may be over the top of the screen.
  const middle = Math.min(input.heightPx / 2, spot.y - view.heightPx * 0.15);
  return { side: s, dx: x - spot.x, dy: -Math.max(middle, over) };
}

/**
 * The controls for an item at `pose`; null when its spot on the ground is
 * behind the viewer. `held` is the gesture that is on, `handle` the handle's
 * place to keep meanwhile (else `side`, the side it stood on last).
 */
export function arParts(input: {
  readonly view: ArView;
  readonly groundY: number;
  readonly pose: ArItemPose;
  readonly shape: ItemShape;
  readonly turns: boolean;
  /** Whether it has the dots, and the height handle; left out: it has. */
  readonly sizes?: boolean;
  readonly lifts?: boolean;
  readonly held?: HeldRing | null;
  readonly keepHandle?: HandlePlace | null;
  readonly side?: 1 | -1;
}): ArParts | null {
  const { view, pose, shape, held = null } = input;
  const centre = { x: pose.x, y: input.groundY, z: pose.z };
  const metresPerPx = metresPerPxAt(view, centre);
  const spot = projectToScreen(view, centre);
  if (metresPerPx === null || spot === null) return null;
  const ringM = ringRadiusM(pose.sizeM, metresPerPx, held);
  const full = gizmoLayout(
    {
      centre,
      headingDeg: pose.headingDeg,
      turns: input.turns,
      extent: {
        kind: "scale",
        value: pose.sizeM,
        // The radius as worked out above, whatever the size.
        ring: { baseM: ringM, perM: 0 },
      },
      locked: false,
    },
    metresPerPx,
  );
  const knobM = ringM + GIZMO.knobGapPx * metresPerPx;
  const base = { ...centre, y: input.groundY + pose.liftM };
  const halfWidthPx = shape.halfWidthM / metresPerPx;
  const heightPx = shape.heightM / metresPerPx;
  const place = () =>
    onScreen(view, projectToScreen(view, base), halfWidthPx, heightPx)
      ? handlePlace({
          view,
          spot,
          risePx: knobRisePx(view, centre, spot, knobM),
          halfWidthPx,
          heightPx,
          side: input.side ?? 1,
        })
      : null;
  const { sizes = true, lifts = true } = input;
  return {
    layout: shownLayout(
      view,
      sizes ? full : { ...full, dots: [] },
      held?.kind ?? null,
    ),
    ringM,
    base,
    handle: lifts ? (input.keepHandle ?? place()) : null,
  };
}

/** Whether the ring is seen so flat that a few pixels turn or size the item
 *  by all there is. Two fingers do both then. */
const isFlat = ({ eye }: ArView, { x, y, z }: WorldPoint): boolean =>
  Math.abs(eye.y - y) < AR_PARTS.flatShare * Math.hypot(x - eye.x, z - eye.z);

/** The layout without what would only confuse: while a value changes, the
 *  parts that set another one; knob and dots of a ring that is seen flat; else
 *  a dot that the knob is drawn onto (all
 *  dots do the same, the knob does something else). */
function shownLayout(
  view: ArView,
  layout: GizmoLayout,
  changing: ArEditKind | null,
): GizmoLayout {
  if (changing !== null) {
    return {
      ...layout,
      dots: changing === "size" ? layout.dots : [],
      ...(changing === "turn" ? {} : { knob: null, bar: null }),
    };
  }
  const y = layout.centre.y;
  if (isFlat(view, layout.centre)) {
    return { ...layout, dots: [], knob: null, bar: null };
  }
  const knob = layout.knob && projectToScreen(view, { ...layout.knob, y });
  if (knob === null) return layout;
  const dots = layout.dots.filter((dot) => {
    const at = projectToScreen(view, { ...dot, y });
    return at === null || apart(at, knob) >= AR_PARTS.gripPx;
  });
  return { ...layout, dots };
}

/** Where the height handle is in the world: facing the viewer, as far away
 *  as the item's base. Null when that is behind the viewer or the item is off
 *  the screen. */
export const handleSpot = (
  view: ArView,
  { base, handle }: ArParts,
): WorldPoint | null =>
  handle && beside(view, base, { x: handle.dx, y: handle.dy });

/** What a finger at `pointer` comes down on: the height handle, the knob or a
 *  dot, else the scene with the item `itemAt` finds there. */
export function touchTargetAt(
  view: ArView,
  parts: ArParts | null,
  pointer: ScreenPoint,
  itemAt: (at: ScreenPoint) => string | null,
): TouchTarget {
  if (parts === null) return { part: null, itemId: itemAt(pointer) };
  const { layout, handle } = parts;
  const y = layout.centre.y;
  const drawn = (spot: GroundSpot) => projectToScreen(view, { ...spot, y });
  const base = projectToScreen(view, parts.base);
  if (base !== null && handle !== null) {
    const dx = Math.abs(pointer.x - base.x - handle.dx);
    const dy = Math.abs(pointer.y - base.y - handle.dy);
    if (
      dx <= AR_PARTS.gripPx / 2 &&
      dy <= Math.max(AR_PARTS.gripPx, AR_PARTS.handleHeightPx) / 2
    ) {
      const { x, z } = layout.centre;
      return { part: "lift", grip: { x, z } };
    }
  }
  const dots = layout.dots.flatMap((spot) => {
    const at = drawn(spot);
    return at === null ? [] : [{ spot, at }];
  });
  const part = handleAt({
    pointer,
    knob: layout.knob && drawn(layout.knob),
    dots: dots.map((d) => d.at),
    onDisc: false,
    underPointer: null,
    leastGripPx: AR_PARTS.gripPx,
  });
  if (part === "turn") return { part, grip: layout.knob! };
  if (part === "dot") {
    const nearest = dots.reduce((a, b) =>
      apart(b.at, pointer) < apart(a.at, pointer) ? b : a,
    );
    return { part: "size", grip: nearest.spot };
  }
  return { part: null, itemId: itemAt(pointer) };
}

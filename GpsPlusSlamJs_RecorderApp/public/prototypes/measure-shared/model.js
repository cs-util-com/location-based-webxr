// The document: measurements -> points -> rays. Every step takes a state and
// gives a new one, or the very same object when the step is not possible.
// Only rays are stored; where a point is, its quality, lengths and areas are
// worked out from them by `viewOf`.
import { SETTINGS } from './settings.js';
import {
  areaOf,
  crossesItself,
  heightDifference,
  lengthError,
  lengthOf,
  levelDistance,
  pairsOf,
  totalLength,
} from './shape.js';
import { solve } from './solve.js';

export const emptyDocument = (settings = SETTINGS) => ({
  settings,
  /** `[{ id, points: [{ id, rays, acceptedAs }], isClosed }]` */
  measurements: [],
  /** The line that new points go to, or null: the next ray starts one. */
  activeId: null,
  /** The point being aimed at: `{ measurementId, pointId, rays, isRetake }`. */
  open: null,
  nextId: 1,
  past: [],
});

// ------------------------------------------------------------------- steps

/** Starts a line. `addRay` does it by itself when no line is active. */
export function startMeasurement(state) {
  const id = `m${state.nextId}`;
  return {
    ...state,
    measurements: [...state.measurements, { id, points: [], isClosed: false }],
    activeId: id,
    nextId: state.nextId + 1,
  };
}

/** Ends the line; the next ray starts the next one. Drops an open point. */
export const finishLine = (state) =>
  state.activeId || state.open
    ? step(state, { ...state, activeId: null, open: null })
    : state;

/**
 * One more ray for the open point; the first one opens it. Older rays with
 * another `epoch` are dropped: the tracking moved its frame in between.
 */
export function addRay(state, ray) {
  if (!canAddRay(state)) return state;
  let base = state;
  if (!base.open) {
    if (!base.activeId) base = startMeasurement(base);
    base = {
      ...base,
      nextId: base.nextId + 1,
      open: {
        measurementId: base.activeId,
        pointId: `p${base.nextId}`,
        rays: [],
        isRetake: false,
      },
    };
  }
  const fitting = base.open.rays.filter((r) => r.epoch === ray.epoch);
  return step(state, {
    ...base,
    open: { ...base.open, rays: [...fitting, ray] },
  });
}

export const canAddRay = ({ open, settings }) =>
  !open || open.rays.length < settings.maxRays;

/**
 * Accepts the open point, a weak one too: `acceptedAs` keeps which it was. A
 * retake now takes the old point's place in the line.
 */
export function finishPoint(state) {
  const { open, settings } = state;
  const quality = open && solved(open.rays, settings);
  if (!quality?.canAccept) return state;
  const point = {
    id: open.pointId,
    rays: open.rays,
    acceptedAs: quality.state,
  };
  const next = withMeasurement(state, open.measurementId, (m) => ({
    ...m,
    points: open.isRetake
      ? m.points.map((p) => (p.id === point.id ? point : p))
      : [...m.points, point],
  }));
  return step(state, { ...next, open: null });
}

/** Measures a point again. The old one stays until the new one is accepted. */
export function retakePoint(state, pointId) {
  const holder = holderOf(state, pointId);
  if (!holder || (state.open?.isRetake && state.open.pointId === pointId)) {
    return state;
  }
  const open = { measurementId: holder.id, pointId, rays: [], isRetake: true };
  return step(state, { ...state, open });
}

export const cancelRetake = (state) =>
  state.open?.isRetake ? dropOpenPoint(state) : state;

/** Gives up the point being aimed at. The line and an old point stay. */
export const dropOpenPoint = (state) =>
  state.open ? step(state, { ...state, open: null }) : state;

/** Drops only the rays, for when the tracking moved. A retake goes on. */
export function clearOpenRays(state) {
  if (!state.open?.rays.length) return state;
  if (!state.open.isRetake) return dropOpenPoint(state);
  return step(state, { ...state, open: { ...state.open, rays: [] } });
}

/** Takes a point out; its neighbours join. Two points are no area any more. */
export function deletePoint(state, pointId) {
  const holder = holderOf(state, pointId);
  if (!holder) return state;
  const points = holder.points.filter((p) => p.id !== pointId);
  const isOpened = holder.isClosed && points.length < 3;
  const next = withMeasurement(state, holder.id, (m) => ({
    ...m,
    points,
    isClosed: m.isClosed && !isOpened,
  }));
  return step(state, {
    ...next,
    activeId: state.activeId ?? (isOpened ? holder.id : null),
    open: state.open?.pointId === pointId ? null : state.open,
  });
}

/** Why the active line cannot be closed, or null when it can. */
export function whyNotClose(state) {
  const active = state.measurements.find((m) => m.id === state.activeId);
  if (!active || active.points.length < 3) return 'few-points';
  if (state.open) return 'open-point';
  const positions = active.points.map(
    (p) => solved(p.rays, state.settings).point
  );
  return crossesItself(positions) ? 'crosses' : null;
}

/** Makes the active line an area. That also ends it. */
export function closeArea(state) {
  if (whyNotClose(state)) return state;
  return step(state, {
    ...withMeasurement(state, state.activeId, (m) => ({
      ...m,
      isClosed: true,
    })),
    activeId: null,
  });
}

/** Goes on with a finished line, or makes an area a line again. */
export function reopen(state, measurementId) {
  const found = state.measurements.find((m) => m.id === measurementId);
  if (!found || found.id === state.activeId) return state;
  return step(state, {
    ...withMeasurement(state, found.id, (m) => ({ ...m, isClosed: false })),
    activeId: found.id,
    open: null,
  });
}

/** Takes the last step back. An id is never given out twice. */
export function undo(state) {
  const before = state.past.at(-1);
  if (!before) return state;
  return { ...before, nextId: state.nextId, past: state.past.slice(0, -1) };
}

/** Every step keeps what was before it, and leaves no empty line behind. */
function step({ past, ...before }, after) {
  const measurements = after.measurements.filter(
    (m) => m.points.length > 0 || m.id === after.open?.measurementId
  );
  const isActiveLeft = measurements.some((m) => m.id === after.activeId);
  return {
    ...after,
    measurements,
    activeId: isActiveLeft ? after.activeId : null,
    past: [...past, before],
  };
}

const holderOf = (state, pointId) =>
  state.measurements.find((m) => m.points.some((p) => p.id === pointId));
const withMeasurement = (state, id, change) => ({
  ...state,
  measurements: state.measurements.map((m) => (m.id === id ? change(m) : m)),
});

const solutions = new WeakMap();
function solved(rays, settings) {
  const kept = solutions.get(rays);
  if (kept?.settings === settings) return kept.quality;
  const quality = solve(rays, settings);
  solutions.set(rays, { settings, quality });
  return quality;
}

// -------------------------------------------------------------------- view

const views = new WeakMap();

/** Everything a page shows, worked out from the rays. See NOTES.md. */
export function viewOf(state) {
  if (!views.has(state)) views.set(state, buildView(state));
  return views.get(state);
}

function buildView(state) {
  const { open, settings } = state;
  const measurements = state.measurements.map((m) => viewOfOne(m, state));
  const quality = open && solved(open.rays, settings);
  return {
    measurements,
    active: measurements.find((m) => m.isActive) ?? null,
    open: open && { ...open, quality },
    canAddRay: canAddRay(state),
    canAccept: Boolean(quality?.canAccept),
    canUndo: state.past.length > 0,
    whyNotClose: whyNotClose(state),
  };
}

function viewOfOne(measurement, { open, settings, activeId }) {
  const { id, isClosed } = measurement;
  const points = measurement.points.map((p) => {
    const quality = solved(p.rays, settings);
    return {
      id: p.id,
      position: quality.point,
      quality,
      acceptedAs: p.acceptedAs,
      rays: p.rays,
      epoch: p.rays[0].epoch,
      isRetaken: Boolean(open?.isRetake) && open.pointId === p.id,
    };
  });
  const positions = points.map((p) => p.position);
  return {
    id,
    isActive: id === activeId,
    isClosed,
    points,
    segments: pairsOf(points, isClosed).map(segmentOf),
    totalM: totalLength(positions, isClosed),
    area: isClosed ? areaOf(positions, settings) : null,
    /** The tracking moved its frame between two of the points. */
    isUncertain: points.some((p) => p.epoch !== points[0].epoch),
  };
}

const segmentOf = ([a, b]) => ({
  fromId: a.id,
  toId: b.id,
  from: a.position,
  to: b.position,
  lengthM: lengthOf(a.position, b.position),
  levelM: levelDistance(a.position, b.position),
  heightM: heightDifference(a.position, b.position),
  errorM: lengthError(a.quality.errorM, b.quality.errorM),
  isUncertain: a.epoch !== b.epoch,
});

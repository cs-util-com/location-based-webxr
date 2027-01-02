/**
 * `measurements` slice: the lengths and areas a person measured with rays
 * while recording. PERSISTED: its actions are part of the recording, so a
 * replay brings every measurement back.
 *
 * The rays are what is stored. Where a point is, how good it is, and every
 * length and area are worked out from them (`measurements-view.ts`), so a
 * better solver also improves an old recording.
 *
 * A plain reducer instead of `createSlice`: the steps compare objects of the
 * state with those of its history, and Immer's drafts have no stable identity.
 *
 * @see measurements-slice.ts.md
 */
import { createAction, type UnknownAction } from '@reduxjs/toolkit';
import type { Vector3 } from 'gps-plus-slam-js';
import { endSession } from './recording-slice';

/** The last ray of a point; after it only a step back helps. It may only
 *  grow: a replay refuses rays past it, also those of an old recording. */
export const MAX_RAYS = 6;

export interface MeasuredRay {
  /** Raw WebXR, like every pose in a recording. */
  readonly origin: Vector3;
  readonly direction: Vector3;
  /** When it was aimed: epoch ms, the XR frame's clock. */
  readonly capturedAt: number;
  /** Which tracking frame it was aimed in. Only a difference means anything. */
  readonly frame: number;
}

export interface MeasuredPointRays {
  readonly id: string;
  readonly rays: readonly MeasuredRay[];
}

export interface Measurement {
  readonly id: string;
  readonly points: readonly MeasuredPointRays[];
  /** An area: the last point is joined with the first. */
  readonly isClosed: boolean;
}

/** The point being aimed at. */
export interface OpenPoint extends MeasuredPointRays {
  readonly measurementId: string;
  /** It replaces the point of this id once it is done. */
  readonly isRetake: boolean;
}

interface MeasurementsDocument {
  readonly measurements: readonly Measurement[];
  /** The line new points go to; null: the next ray starts one. */
  readonly activeId: string | null;
  readonly open: OpenPoint | null;
}

export interface MeasurementsState extends MeasurementsDocument {
  /** Never goes back, so no id is given out twice. */
  readonly nextId: number;
  /** What was there before each step, for undo. */
  readonly past: readonly MeasurementsDocument[];
}

const initialState: MeasurementsState = {
  measurements: [],
  activeId: null,
  open: null,
  nextId: 1,
  past: [],
};

/** One ray at the open point; without one it opens the next point of the
 *  line. `completesPoint` is the verdict at that moment, recorded so that a
 *  replay never sorts the rays into points differently. */
export const rayFired = createAction<{
  ray: MeasuredRay;
  completesPoint: boolean;
}>('measurements/rayFired');
/** Ends the line; the next ray starts a new measurement. */
export const lineFinished = createAction('measurements/lineFinished');
/** Makes the active line an area, which also ends it. */
export const areaClosed = createAction('measurements/areaClosed');
/** Goes on with a finished line; an area becomes a line again. */
export const lineReopened = createAction<{ measurementId: string }>(
  'measurements/lineReopened'
);
/** Measures a point again; the old one stays until the new one is done. */
export const retakeStarted = createAction<{ pointId: string }>(
  'measurements/retakeStarted'
);
export const pointDeleted = createAction<{ pointId: string }>(
  'measurements/pointDeleted'
);
export const stepUndone = createAction('measurements/stepUndone');
/** The tracking moved its frame: rays from before it fit no later one. */
export const openRaysDropped = createAction('measurements/openRaysDropped');
/** The person stopped measuring: a point that is not done goes. */
export const measuringLeft = createAction('measurements/measuringLeft');

export function measurementsReducer(
  state: MeasurementsState = initialState,
  action: UnknownAction
): MeasurementsState {
  return STEPS[action.type]?.(state, action.payload) ?? state;
}

type Step = (state: MeasurementsState, payload: unknown) => MeasurementsState;

const STEPS: Readonly<Record<string, Step>> = {
  [rayFired.type]: (state, payload) => {
    const { ray, completesPoint } = fieldsOf(payload);
    return isRay(ray) ? addRay(state, ray, completesPoint === true) : state;
  },
  [lineFinished.type]: (state) =>
    state.activeId || state.open
      ? step(state, { activeId: null, open: null })
      : state,
  [areaClosed.type]: closeArea,
  [lineReopened.type]: (state, payload) =>
    reopen(state, fieldsOf(payload).measurementId),
  [retakeStarted.type]: (state, payload) =>
    retake(state, fieldsOf(payload).pointId),
  [pointDeleted.type]: (state, payload) =>
    deletePoint(state, fieldsOf(payload).pointId),
  [stepUndone.type]: undo,
  [openRaysDropped.type]: (state) =>
    state.open?.rays.length
      ? forgetOpen(
          state,
          state.open.isRetake ? { ...state.open, rays: [] } : null,
          (open) => open.rays.length > 0
        )
      : state,
  [measuringLeft.type]: leave,
  // Recorded as well, so a replay ends without the open point too.
  [endSession.type]: leave,
};

// ----------------------------------------------------------------- the steps

function addRay(
  state: MeasurementsState,
  ray: MeasuredRay,
  completesPoint: boolean
): MeasurementsState {
  const base = state.open?.rays.some((r) => r.frame !== ray.frame)
    ? STEPS[openRaysDropped.type]!(state, undefined)
    : state;
  const opened = base.open ? base : openNextPoint(base);
  const { open } = opened;
  if (!open || open.rays.length >= MAX_RAYS) return state;
  const now = { ...open, rays: [...open.rays, ray] };
  const next = completesPoint
    ? { ...withPoint(opened, now), open: null }
    : { ...opened, open: now };
  return { ...step(base, next), nextId: opened.nextId };
}

/** The next point of the active line, or of a new one. */
function openNextPoint(state: MeasurementsState): MeasurementsState {
  const isNew = state.activeId === null;
  const activeId = state.activeId ?? `m${state.nextId}`;
  const pointNumber = isNew ? state.nextId + 1 : state.nextId;
  return {
    ...state,
    measurements: isNew
      ? [...state.measurements, { id: activeId, points: [], isClosed: false }]
      : state.measurements,
    activeId,
    open: {
      id: `p${pointNumber}`,
      measurementId: activeId,
      rays: [],
      isRetake: false,
    },
    nextId: pointNumber + 1,
  };
}

/** The finished point in its line: at the end, or in the old one's place. */
function withPoint(
  state: MeasurementsState,
  { id, rays, measurementId, isRetake }: OpenPoint
): MeasurementsState {
  const point = { id, rays };
  return changed(state, measurementId, (m) => ({
    ...m,
    points: isRetake
      ? m.points.map((p) => (p.id === id ? point : p))
      : [...m.points, point],
  }));
}

function closeArea(state: MeasurementsState): MeasurementsState {
  const active = state.measurements.find((m) => m.id === state.activeId);
  if (!active || active.points.length < 3 || state.open) return state;
  const { measurements } = changed(state, active.id, (m) => ({
    ...m,
    isClosed: true,
  }));
  return step(state, { measurements, activeId: null });
}

function reopen(state: MeasurementsState, id: unknown): MeasurementsState {
  const found = state.measurements.find((m) => m.id === id);
  if (!found || found.id === state.activeId) return state;
  const { measurements } = changed(state, found.id, (m) => ({
    ...m,
    isClosed: false,
  }));
  return step(state, { measurements, activeId: found.id, open: null });
}

function retake(state: MeasurementsState, id: unknown): MeasurementsState {
  const holder = holderOf(state, id);
  if (!holder || state.open?.id === id) return state;
  const open: OpenPoint = {
    id: id as string,
    measurementId: holder.id,
    rays: [],
    isRetake: true,
  };
  return step(state, { open });
}

function deletePoint(state: MeasurementsState, id: unknown): MeasurementsState {
  const holder = holderOf(state, id);
  if (!holder) return state;
  const points = holder.points.filter((p) => p.id !== id);
  // Two points enclose nothing: the area is a line that can go on.
  const isOpened = holder.isClosed && points.length < 3;
  const { measurements } = changed(state, holder.id, (m) => ({
    ...m,
    points,
    isClosed: m.isClosed && !isOpened,
  }));
  return step(state, {
    measurements,
    activeId: state.activeId ?? (isOpened ? holder.id : null),
    open: state.open?.id === id ? null : state.open,
  });
}

function undo(state: MeasurementsState): MeasurementsState {
  const before = state.past.at(-1);
  return before
    ? { ...before, nextId: state.nextId, past: state.past.slice(0, -1) }
    : state;
}

function leave(state: MeasurementsState): MeasurementsState {
  return state.open ? forgetOpen(state, null, () => true) : state;
}

// ------------------------------------------------------------------- helpers

/** Every step keeps what was before it. */
function step(
  before: MeasurementsState,
  after: Partial<MeasurementsDocument>
): MeasurementsState {
  const past = [...before.past, documentOf(before)];
  return { ...tidy({ ...before, ...after }), past };
}

/**
 * Drops the open point, or its rays, also from the history: undo must not
 * bring back rays that no longer count. A step that then changes nothing
 * the person sees goes too, so that no press of Undo is wasted.
 */
function forgetOpen(
  state: MeasurementsState,
  open: OpenPoint | null,
  isForgotten: (open: OpenPoint) => boolean
): MeasurementsState {
  const next = tidy({ ...state, open });
  const past = state.past.filter((p) => !p.open || !isForgotten(p.open));
  while (past.length > 0 && looksSame(past.at(-1)!, next)) past.pop();
  return { ...next, past };
}

function looksSame(a: MeasurementsDocument, b: MeasurementsDocument): boolean {
  return (
    a.activeId === b.activeId &&
    a.open?.id === b.open?.id &&
    a.measurements.length === b.measurements.length &&
    a.measurements.every((m, i) => m === b.measurements[i])
  );
}

/** Leaves no line without a point behind. */
function tidy(state: MeasurementsState): MeasurementsState {
  const measurements = state.measurements.filter(
    (m) => m.points.length > 0 || m.id === state.open?.measurementId
  );
  const isActiveLeft = measurements.some((m) => m.id === state.activeId);
  return {
    ...state,
    measurements,
    activeId: isActiveLeft ? state.activeId : null,
  };
}

const documentOf = ({
  measurements,
  activeId,
  open,
}: MeasurementsState): MeasurementsDocument => ({
  measurements,
  activeId,
  open,
});

const changed = (
  state: MeasurementsState,
  id: string,
  change: (m: Measurement) => Measurement
): MeasurementsState => ({
  ...state,
  measurements: state.measurements.map((m) => (m.id === id ? change(m) : m)),
});

const holderOf = (
  state: MeasurementsState,
  pointId: unknown
): Measurement | undefined =>
  state.measurements.find((m) => m.points.some((p) => p.id === pointId));

/** Actions of a recording come from a file: nothing in them is trusted. */
function fieldsOf(payload: unknown): Readonly<Record<string, unknown>> {
  return typeof payload === 'object' && payload !== null
    ? (payload as Record<string, unknown>)
    : {};
}

function isRay(value: unknown): value is MeasuredRay {
  const { origin, direction, capturedAt, frame } = fieldsOf(value);
  return (
    isTriple(origin) &&
    isTriple(direction) &&
    direction.some((n) => n !== 0) &&
    Number.isFinite(capturedAt) &&
    Number.isFinite(frame)
  );
}

const isTriple = (value: unknown): value is Vector3 =>
  Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

export function selectMeasurements(state: {
  readonly measurements: MeasurementsState;
}): MeasurementsState {
  return state.measurements;
}

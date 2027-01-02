/**
 * What is written about a measurement: on the cards while measuring, and in
 * the summary and its text after the recording.
 *
 * @see describe.ts.md
 */
import type {
  MeasurementsView,
  MeasurementView,
  PointView,
  SegmentView,
} from 'gps-plus-slam-app-framework/state/measurements-view';
import type { MeasuringCard } from '../state/measuring-mode-slice';
import {
  aboutError,
  capital,
  formatArea,
  formatLength,
} from './measure-format';

type Row = readonly [name: string, value: string];

export interface Description {
  readonly title: string;
  /** The one big number; null when there is none to trust. */
  readonly value: string | null;
  readonly note: string;
  readonly rows: readonly Row[];
}

const JUMPED = 'Not certain: the view jumped in between.';
const CROSSES = 'The outline crosses itself, so it has no size.';
const BENT = 'The corners do not lie in one flat surface.';

const notes = (...parts: ReadonlyArray<string | false>): string =>
  parts.filter(Boolean).join(' ');

/** An area always says which of its two sizes it is. */
export function describeMeasurement(m: MeasurementView): Description {
  const doubt = m.isUncertain && JUMPED;
  if (!m.isClosed) {
    const count = m.points.length;
    return {
      title: count === 2 ? 'Line' : `Line of ${count} points`,
      value: formatLength(m.totalM),
      note: notes(doubt),
      rows: [],
    };
  }
  const around: Row = ['Length around', formatLength(m.totalM)];
  const { area } = m;
  if (!area || area.crosses) {
    return { title: 'Area', value: null, note: CROSSES, rows: [around] };
  }
  const level: Row = ['Level area, from above', formatArea(area.levelM2)];
  const plane: Row = ['Area of the surface', formatArea(area.planeM2)];
  const [main, other] =
    area.headline === 'level' ? [level, plane] : [plane, level];
  return {
    title: main[0],
    value: main[1],
    note: notes(area.isBent && BENT, doubt),
    rows: [other, around],
  };
}

export type CardAction =
  'close-area' | 'retake-point' | 'delete-point' | 'add-points' | 'dismiss';

interface CardButton {
  readonly action: CardAction;
  readonly label: string;
  readonly isMain: boolean;
}

export interface CardContent extends Description {
  readonly buttons: readonly CardButton[];
}

const button = (
  action: CardAction,
  label: string,
  isMain = false
): CardButton => ({ action, label, isMain });

/** Null when what the card is about is gone. */
export function cardContent(
  card: MeasuringCard | null,
  view: MeasurementsView
): CardContent | null {
  switch (card?.kind) {
    case 'point':
      return pointCard(card.id, view);
    case 'segment':
      return segmentCard(card, view);
    case 'shape':
      return shapeCard(card.id, view);
    default:
      return null;
  }
}

function pointCard(
  id: string,
  { measurements, active, closeProblem }: MeasurementsView
): CardContent | null {
  const holder = measurements.find((m) => m.points.some((p) => p.id === id));
  if (!holder) return null;
  const index = holder.points.findIndex((p) => p.id === id);
  const point = holder.points[index]!;
  const isFirst = holder === active && index === 0;
  const edit = [
    button('retake-point', 'Measure again'),
    button('delete-point', 'Delete point'),
  ];
  if (isFirst && closeProblem === null) {
    return {
      title: 'Close this as an area?',
      value: null,
      note: `It joins point ${holder.points.length} with point 1.`,
      rows: [],
      buttons: [button('close-area', 'Close area', true), ...edit],
    };
  }
  return {
    title: `Point ${index + 1}`,
    value: null,
    note: notes(
      pointNote(point),
      isFirst &&
        closeProblem === 'crosses' &&
        'The outline crosses itself, so it cannot be an area.'
    ),
    rows: [],
    buttons: edit,
  };
}

const pointNote = ({ errorM, isWeak }: PointView): string =>
  `${capital(aboutError(errorM))}${isWeak ? ', a weak point' : ''}.`;

function segmentCard(
  { fromId, toId }: { readonly fromId: string; readonly toId: string },
  { measurements }: MeasurementsView
): CardContent | null {
  const segment = measurements
    .flatMap((m) => m.segments)
    .find((s) => s.fromId === fromId && s.toId === toId);
  return segment ? { ...describeSegment(segment), buttons: [] } : null;
}

const describeSegment = (s: SegmentView): Description => ({
  title: 'Length',
  value: formatLength(s.lengthM),
  note: s.isUncertain
    ? 'Not certain: the view jumped between these two points.'
    : `${capital(aboutError(s.errorM))}.`,
  rows: [
    ['Height difference', formatLength(Math.abs(s.heightM))],
    ['Level distance', formatLength(s.levelM)],
  ],
});

function shapeCard(
  id: string,
  { measurements }: MeasurementsView
): CardContent | null {
  const shape = measurements.find((m) => m.id === id);
  if (!shape) return null;
  return {
    ...describeMeasurement(shape),
    buttons: [
      button('add-points', 'Add more points'),
      button('dismiss', 'Next measurement', true),
    ],
  };
}

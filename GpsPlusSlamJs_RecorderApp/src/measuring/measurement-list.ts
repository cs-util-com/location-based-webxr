/**
 * All measurements of a recording as a list for the summary, and the same
 * list as text.
 *
 * @see measurement-list.ts.md
 */
import type {
  MeasurementsView,
  MeasurementView,
  SegmentView,
} from 'gps-plus-slam-app-framework/state/measurements-view';
import { describeMeasurement } from './describe';
import {
  aboutError,
  capital,
  formatLength,
  lengthWithError,
} from './measure-format';

export interface MeasurementListItem {
  readonly title: string;
  /** Null for an outline that has no size. */
  readonly value: string | null;
  /** Further numbers and every doubt, one per line. */
  readonly details: readonly string[];
}

/** A single point has no size, so it is left out. */
export function measurementList({
  measurements,
}: MeasurementsView): MeasurementListItem[] {
  return measurements.filter((m) => m.segments.length > 0).map(itemOf);
}

function itemOf(m: MeasurementView): MeasurementListItem {
  const { title, value, note, rows } = describeMeasurement(m);
  const details = rows.map(([name, size]) => `${name}: ${size}`);
  const [only, ...more] = m.segments;
  if (only && more.length === 0) details.push(...singleLength(only));
  else details.push(`${m.isClosed ? 'Sides' : 'Parts'}: ${lengthsOf(m)}`);
  if (m.points.some((p) => p.isWeak)) {
    details.push('A weak point is in it, so it is less exact.');
  }
  if (note) details.push(note);
  return { title, value, details };
}

/** The error first: it is that of the length, not of the two after it. */
const singleLength = (s: SegmentView): string[] => [
  ...(s.isUncertain ? [] : [`${capital(aboutError(s.errorM))}.`]),
  `Height difference: ${formatLength(Math.abs(s.heightM))}`,
  `Level distance: ${formatLength(s.levelM)}`,
];

function lengthsOf({ segments, points }: MeasurementView): string {
  const weak = new Set(points.filter((p) => p.isWeak).map((p) => p.id));
  return segments
    .map((s) => {
      const marks = [
        ...(weak.has(s.fromId) || weak.has(s.toId) ? ['weak'] : []),
        ...(s.isUncertain ? ['not certain'] : []),
      ];
      const mark = marks.length > 0 ? ` (${marks.join(', ')})` : '';
      const length = s.isUncertain
        ? formatLength(s.lengthM)
        : lengthWithError(s.lengthM, s.errorM);
      return `${length}${mark}`;
    })
    .join(', ');
}

export const measurementsAsText = (
  items: readonly MeasurementListItem[]
): string =>
  [
    'Measurements',
    ...items.flatMap(({ title, value, details }, i) => [
      `${i + 1}. ${title}${value === null ? '' : `: ${value}`}`,
      ...details.map((detail) => `   ${detail}`),
    ]),
  ].join('\n');

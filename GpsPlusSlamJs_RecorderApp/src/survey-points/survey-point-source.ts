/**
 * What the app needs from a land register's data service, whatever state
 * runs it.
 *
 * @see survey-point-source.ts.md
 */
import type { LatLon, UtmZone } from './utm';

interface LatLonBounds {
  readonly minLat: number;
  readonly maxLat: number;
  readonly minLon: number;
  readonly maxLon: number;
}

/** A box on the UTM grid of the source's zone, in meters. */
export interface UtmBox {
  readonly minE: number;
  readonly minN: number;
  readonly maxE: number;
  readonly maxN: number;
}

export interface SurveyPoint {
  /** The object id of the boundary point. */
  readonly id: string;
  /** In the frame of GPS. */
  readonly lat: number;
  readonly lon: number;
  readonly markCode: number;
  readonly accuracyCode?: number;
}

export interface SurveyPointIo {
  readonly fetchImpl: typeof fetch;
  readonly signal: AbortSignal;
}

interface SurveyPointAnswer {
  /** Every marked point of the box. */
  readonly points: readonly SurveyPoint[];
  /** The service had more positions than it returned. */
  readonly incomplete: boolean;
}

export interface SurveyPointSource {
  readonly id: string;
  readonly zone: UtmZone;
  readonly credit: string;
  /** Where the source has data, from its own capabilities document. */
  readonly bounds: LatLonBounds;
  /**
   * The points of a box. It gets the box and never the user's position, so
   * a request cannot depend on where in the box the user stands.
   */
  load(box: UtmBox, io: SurveyPointIo): Promise<SurveyPointAnswer>;
}

/**
 * The service sent something that is no answer. The message names the kind
 * of fault only, never what was sent or asked, because it is logged.
 */
export class SurveyPointAnswerError extends Error {
  override readonly name = 'SurveyPointAnswerError';
}

/** The first source whose bounds hold the position, or null. */
export function sourceFor(
  position: LatLon,
  sources: readonly SurveyPointSource[]
): SurveyPointSource | null {
  const { lat, lon } = position;
  return (
    sources.find(
      ({ bounds: b }) =>
        lat >= b.minLat && lat <= b.maxLat && lon >= b.minLon && lon <= b.maxLon
    ) ?? null
  );
}

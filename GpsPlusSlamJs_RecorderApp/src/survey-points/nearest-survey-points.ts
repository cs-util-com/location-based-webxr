/**
 * Which of the held survey points are drawn: a full town box holds several
 * hundred, and each is one draw call.
 *
 * @see nearest-survey-points.ts.md
 */
import type { SurveyPoint } from './survey-point-source';
import type { LatLon } from './utm';

/** The most symbols drawn. To be lowered first if a phone's frame rate
 *  drops visibly; not measured on a phone yet. */
export const MAX_SHOWN_POINTS = 200;

/** The `MAX_SHOWN_POINTS` points nearest to `from`, in no given order. */
export function nearestSurveyPoints(
  points: readonly SurveyPoint[],
  from: LatLon
): readonly SurveyPoint[] {
  if (points.length <= MAX_SHOWN_POINTS) return points;
  // A flat map around the user orders points within a few hundred meters
  // as their true distances do.
  const lonScale = Math.cos((from.lat * Math.PI) / 180);
  return points
    .map((point) => ({
      point,
      distance: Math.hypot(
        point.lat - from.lat,
        (point.lon - from.lon) * lonScale
      ),
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, MAX_SHOWN_POINTS)
    .map(({ point }) => point);
}

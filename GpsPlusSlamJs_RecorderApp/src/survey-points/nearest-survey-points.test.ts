/**
 * Why these tests matter: a wrong choice hides the mark right in front of
 * the user while far ones are drawn.
 */
import { describe, expect, it } from 'vitest';
import { MAX_SHOWN_POINTS, nearestSurveyPoints } from './nearest-survey-points';

const HERE = { lat: 60, lon: 9 };
const point = (id: string, lat: number, lon: number) => ({
  id,
  lat,
  lon,
  markCode: 1000,
});
const ids = (points: readonly { id: string }[]) =>
  new Set(points.map((p) => p.id));

describe('nearestSurveyPoints', () => {
  // Why: most boxes hold fewer; the same array spares the display a sync.
  it('returns the points themselves when all can be drawn', () => {
    const points = [point('a', 60, 9)];
    expect(nearestSurveyPoints(points, HERE)).toBe(points);
  });

  it('keeps the nearest when there are more', () => {
    const points = Array.from({ length: MAX_SHOWN_POINTS + 50 }, (_, i) =>
      point(String(i), 60 + (MAX_SHOWN_POINTS + 50 - i) * 1e-5, 9)
    );
    const shown = nearestSurveyPoints(points, HERE);
    expect(shown).toHaveLength(MAX_SHOWN_POINTS);
    expect(ids(shown)).toEqual(ids(points.slice(50)));
  });

  // Why: at 60 degrees a degree of longitude is half as long as one of
  // latitude. Unweighted, marks to the east and west lose.
  it('weighs longitude by the latitude', () => {
    const near = Array.from({ length: MAX_SHOWN_POINTS - 1 }, (_, i) =>
      point(`near-${i}`, 60, 9)
    );
    const east = point('east', 60, 9 + 3e-4); // 1.5e-4 of latitude
    const north = point('north', 60 + 2e-4, 9);
    const shown = nearestSurveyPoints([...near, north, east], HERE);
    expect(ids(shown).has('east')).toBe(true);
    expect(ids(shown).has('north')).toBe(false);
  });
});

# `survey-points/nearest-survey-points.ts`

## Purpose

Chooses which of the held survey points are drawn. A box in a dense town holds several hundred marks, and each symbol is a draw call.

## Public API

- `MAX_SHOWN_POINTS`: 200. The note counts with it too.
- `nearestSurveyPoints(points, from) -> readonly SurveyPoint[]`: the 200 nearest to `from`, or `points` itself when there are no more than that. Never throws; the order of the result means nothing.

## Invariants and assumptions

- Distances are compared on a flat map around `from`, which is exact enough for the few hundred meters of a box. The result is an order, not a distance in meters.
- **200 is a single value,** not measured on a phone. If the frame rate drops visibly against a visit without survey points, 100 comes before any other change.

## Example

```ts
const shown = nearestSurveyPoints(state.points, { lat: 51, lon: 7 });
```

## Tests

- `nearest-survey-points.test.ts`: few points, more than 200 points, and that east-west degrees are weighed by the latitude.

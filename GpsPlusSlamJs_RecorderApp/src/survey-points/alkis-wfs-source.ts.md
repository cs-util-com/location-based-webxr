# `survey-points/alkis-wfs-source.ts`

## Purpose

The first `SurveyPointSource`: boundary points from the land register of North Rhine-Westphalia (ALKIS), licence `dl-de/zero-2.0`, through its WFS.

## Public API

- `createNwSurveyPointSource({ now? }) -> SurveyPointSource`: `now` gives the time for the plate motion (default `Date.now`). `load` and its errors: see [`survey-point-source.ts`](survey-point-source.ts.md).

## How a box is loaded

1. The positions (`AX_PunktortTA`) in the box. The box filter goes there because a boundary point has no position of its own.
2. The boundary points (`AX_Grenzpunkt`) of all those positions, by id, in batches of 400, one after the other. Not sent when the box is empty.
3. The join by id. A position without a boundary point is another kind of survey point and is left out. Of two positions of one boundary point, the one with the better accuracy class counts, then the lower id.
4. Only points with a known physical mark are kept (`survey-point-codes.ts`), converted to latitude and longitude and moved into the frame of GPS.

## Invariants and assumptions

- **The addresses hold the box and nothing about the user.** Every id of the box is asked for, sorted; asking for the nearest ones only would tell the server where the user stands.
- **GET without own headers,** so the browser sends no preflight request.
- **Checked per answer:** status 200, an XML content type, at most 5 MB (`readResponseBodyCapped`), then the parser's rules.
- **A position must lie in the box, with 5 m to spare,** else it is dropped. If none does, the answer is broken: this catches swapped axes and a wrong zone.
- **Limits, measured on ten boxes of 300 m:** at most 674 positions per box (`COUNT=2000` leaves room for three times that), and an address with 471 ids was accepted while 674 ids were refused.
- **The log line holds only how many features were unusable,** never the box, an address, a position or how many points came back. The log becomes part of the recording and goes along with error reports; the register is public and the boxes lie on a fixed grid, so the counts could name the box.
- **`incomplete`** is true when either kind of answer was cut, or when 2,000 positions came back, because a service may leave the total open (`numberMatched="unknown"`).

## Example

```ts
const source = createNwSurveyPointSource();
const { points } = await source.load(box, { fetchImpl, signal });
```

## Tests

- `alkis-wfs-source.test.ts`: both addresses to the letter, the join, the choice between two positions, the batches, the box check, every broken answer, the size cap, a cut answer of either kind. The answers are invented; no test asks the real service.

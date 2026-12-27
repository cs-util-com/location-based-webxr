# `survey-points/alkis-wfs-parse.ts`

## Purpose

Reads the answers of a WFS 2.0 that serves the AAA model of the German land registers as GML: the positions of a box, and the boundary points those positions belong to.

## Public API

- `parsePositions(xml, zone) -> ParsedAnswer<ParsedPosition>`: id, the boundary point's id, east, north and the accuracy class if there is one.
- `parseBoundaryPoints(xml) -> ParsedAnswer<ParsedBoundaryPoint>`: id and the mark code if there is one.
- `ParsedAnswer`: `features`, `dropped` (how many could not be read) and `incomplete` (`numberMatched` above `numberReturned`; false when the service leaves the total open).
- Both throw `SurveyPointAnswerError`, and nothing else, for a broken answer.

## Invariants and assumptions

- **Broken as a whole:**
  - a document type declaration, refused before parsing, because entities can blow up a small file
  - XML the browser cannot parse
  - an `ExceptionReport` anywhere, also at the end of an answer the server broke off
  - a root that is not `wfs:FeatureCollection`
  - features came back and none is readable: the format changed, and "no marks here" would be a wrong statement
- **Dropped alone:** a feature with an id that is not 16 letters or digits, a code that is not an integer from 0 to 99999, coordinates that are not two plain decimal numbers, or another coordinate system than that of `zone`.
- **A missing mark or accuracy element is no fault.** An empty box has no member.
- The features' own namespace is not checked, because it carries a version number.
- The text comes from a body with a size cap (`alkis-wfs-source.ts`).
- Needs `DOMParser`, so it runs on the page, not in a worker.

## Example

```ts
const { features } = parsePositions(await body.text(), 32);
```

## Tests

- `alkis-wfs-parse.test.ts`: the real shape with invented values, an empty box, each broken answer, each bad feature next to a good one.
- `alkis-wfs-parse.property.test.ts`: any string either parses or throws the module's own error type.

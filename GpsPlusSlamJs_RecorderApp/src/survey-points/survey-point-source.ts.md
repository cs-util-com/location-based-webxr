# `survey-points/survey-point-source.ts`

## Purpose

The interface between the app and a state's data service for boundary points, and the choice of the source for a position.

## Public API

- `SurveyPointSource`: `id`, the UTM `zone`, the `credit` line, the `bounds` of its data and `load(box, { fetchImpl, signal })`.
  - `load` resolves with every marked point of the box and whether the service cut its answer (`incomplete`).
  - It rejects with `SurveyPointAnswerError` for a broken answer, with the framework's `ArchiveLimitError` for a body that is too large, and with whatever `fetchImpl` rejects with (network failure, abort).
- `SurveyPoint`: `lat` and `lon` are in the frame of GPS, ready for the scene.
- `SurveyPointAnswerError`: its message names the kind of fault, never content, an address or a position, because it goes into the session log.
- `sourceFor(position, sources) -> SurveyPointSource | null`: the first source whose bounds hold the position. Null for a position that is not finite.
- `UtmBox`, `SurveyPointIo`: the shapes `load` takes.

## Invariants and assumptions

- **`load` gets no position,** so no request can tell the server where in the box the user stands.
- **The bounds are a rectangle.** It reaches beyond the state, for the first source up to about 110 km. A user there causes a request that comes back empty, and the note says that this register has no marks here. A state outline would save that request at the price of more code.

## Example

```ts
const source = sourceFor({ lat: 51, lon: 7 }, sources);
if (source) await source.load(box, { fetchImpl: fetch, signal });
```

## Tests

- `alkis-wfs-source.test.ts`: `sourceFor` at and outside the bounds.

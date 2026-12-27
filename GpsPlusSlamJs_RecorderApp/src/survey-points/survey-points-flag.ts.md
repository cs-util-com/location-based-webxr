# `survey-points/survey-points-flag.ts`

## Purpose

Reads the one switch of the survey points from the page address.

## Public API

- `surveyPointsEnabledFromSearch(search) -> boolean`: true when the `surveyPoints` parameter is `1` or `true`, in any case and with spaces around it. Never throws.

## Invariants and assumptions

- Without the parameter the app makes no request and shows nothing of the feature. The wiring depends on this flag alone (`main.ts`, `ar/wire-ar-scene.ts`).
- Nothing is stored, and there is no setting: the link decides.
- Same rule as the framework's `utils/debug-flag.ts`.

## Example

```ts
surveyPointsEnabledFromSearch('?surveyPoints=1'); // true
```

## Tests

- `survey-points-flag.test.ts`: the accepted spellings, and that everything else is off.

# `data-saver.ts`

## Purpose

Says whether the browser was told to save data.

## Public API

- `savesData(navigator): boolean`: true only for `connection.saveData === true`.

## Invariants & assumptions

- Browsers without `navigator.connection` (Safari, Firefox) count as not saving.
- `main.ts` asks for no neighbour cells then, and the globe no live clouds.

## Examples

```ts
savesData({ connection: { saveData: true } }); // true
```

## Tests

- `data-saver.test.ts`: no interface, no flag, off and on.

No test data required.

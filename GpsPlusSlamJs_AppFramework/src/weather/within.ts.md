# `within.ts`

## Purpose

A time limit for a promise that may never settle.

## Public API

- `within(work, ms, late)`: settles as `work` does, or with what `late` returns or throws after `ms`. Clears its timer when the work is first.

## Invariants & assumptions

- The work is not stopped; the caller aborts it in `late` where it can. A result that comes after the limit is ignored, a late rejection included (it is handled, so nothing is reported as unhandled).

## Example

```ts
await within(store.get('key'), 2000, () => undefined);
```

## Tests

`weather-source.test.ts`: a fetch that ignores its abort signal, a storage that never answers.

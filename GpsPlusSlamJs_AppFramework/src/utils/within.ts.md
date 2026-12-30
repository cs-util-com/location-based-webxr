# `within.ts`

## Purpose

A time limit for a promise that may never settle.

## Public API

- `within(work, ms, late)`: settles as `work` does, or with what `late` returns or throws after `ms`. Clears its timer when the work is first.

## Invariants & assumptions

- **A blocked thread does not use up the limit.** The wait goes in 20 steps, so a block costs one step, and an answer that came meanwhile is delivered before the next one ends. A single timer was seen to win over a stored answer that was already there while a page started, which asked a weather service again after a reload. The limit is therefore the least time waited, longer on a busy page.
- The work is not stopped; the caller aborts it in `late` where it can. A result that comes after the limit is ignored, a late rejection included (it is handled, so nothing is reported as unhandled).

## Example

```ts
await within(store.get('key'), 2000, () => undefined);
```

## Tests

`within.test.ts` (a blocked thread, work that never settles), `weather-source.test.ts` (both limits through the source), the map demo's `arrives-within.test.ts`.

# `slow-start.ts`

## Purpose

Says in plain words that the page's start takes long. Before the worker's first
answer nothing else on the page could.

## Public API

- `sayWhenSlow(start, say, unsay): Promise<T>`: what `start` settles to. After
  `SLOW_START_MS` without it `say(SLOW_START_MESSAGE)` runs once, and `unsay` when
  `start` has settled after that.
- `SLOW_START_MS`: 10 s. The rule table alone may take 8 s of a healthy start on a weak
  line; a page that says nothing for much longer looks broken.

## Invariants & assumptions

- A quick start says nothing and leaves no timer.
- A rejection passes through, and takes the words down first.
- It limits nothing: what asks again is [`worker-start.ts`](worker/worker-start.ts.md).

## Examples

```ts
const loaded = await sayWhenSlow(worker.call("init", request), show, clear);
```

## Tests

`slow-start.test.ts`: the words at the limit and not before, gone with the answer and
with a failure, and none for a quick start.

# `slow-start.ts`

## Purpose

Says in plain words that the page's start takes long. Before the worker's first
answer nothing else on the page could.

## Public API

- `sayWhenSlow(start, { say, unsay, fail }): Promise<T>`: what `start` settles to. After
  `SLOW_START_MS` without it `say(SLOW_START_MESSAGE)` runs once, and `unsay` when
  `start` is done after that. When `start` fails, at any time, `fail` gets
  `Failed: <reason>` once and the promise rejects.
- `SLOW_START_MS`: 10 s. The rule table alone may take 8 s of a healthy start on a weak
  line; a page that says nothing for much longer looks broken.

## Invariants & assumptions

- A quick start says nothing and leaves no timer.
- A rejection passes through, and its reason takes the place of the slow words: without
  the worker's answer nothing else fills the page.
- It limits nothing: what asks again is [`worker-start.ts`](worker/worker-start.ts.md).

## Examples

```ts
const loaded = await sayWhenSlow(worker.call("init", request), {
  say: overlay.show,
  unsay: overlay.clear,
  fail: overlay.fail,
});
```

## Tests

`slow-start.test.ts`: the words at the limit and not before, gone with the
answer, the reason of a slow and of a quick failure, and nothing for a quick start.

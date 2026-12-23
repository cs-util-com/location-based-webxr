# `error-notices.ts`

## Purpose

Decides which error notices the page still shows. The toast holds one text, so
a repeated notice, or one that only follows from a dead worker, hides the
message the user needs.

## Public API

`createErrorNotices() -> ErrorNotices`. Nothing here throws.

- `isNew(message)`: whether the message is new since the last `startOver()`,
  and notes it as told. The filter of the draws that repeat at every pass of
  a widening run (`renderSafely`) and of the grid's build.
- `startOver()`: all messages are news again. `main.ts` calls it when a refresh
  starts and when the user changes what is drawn.
- `workerDied(message)`: from here on this message is the only one. The first
  call wins.
- `toShow(message)`: the message itself, or the dead worker's. `main.ts` asks
  it in its one error channel, `showError`.

## Invariants & assumptions

- **A notice the user asked for is not filtered by `isNew`.** A second press
  on a button that fails again must answer again.
- **After the worker died a later failure shows the worker's message again**
  and not nothing: the pressed button still gets an answer.
- **That holds for a failure with a cause of its own too**, such as a refused
  location. Without the worker no map can be drawn at any location, so the
  only useful step is to load the page again. The toast holds one text, and
  the other failure would hide why. After the reload it is told as usual.
- Only a new page has a new worker, so `startOver()` does not clear the death.
- It keeps texts, not state: what is loading or failed stays in the store.

## Examples

```ts
const notices = createErrorNotices();
renderSafely(access, "3D view", draw, notices.isNew);
const showError = (message: string) => toast.show(notices.toShow(message));
```

## Tests

`error-notices.test.ts`: once per run and again in the next, another message in
the same run, and the dead worker's message in place of any later one, also
of one with another cause, after a new run and after a second death.

`playwright-tests/boot-and-shell.spec.js` ("a worker that dies later stays the
one error notice"): the page's forests fail after the worker's death.

No test data required.

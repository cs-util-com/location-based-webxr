# `worker-errors.ts` - a worker hands its errors to its page

## Purpose

A page sees an uncaught error of its Web Worker without the stack, and a
rejection in it not at all. A worker that does not report by itself calls
`forwardWorkerErrors()`; its page wraps the worker in `reportWorkerErrors`
(`app-monitor.ts`) and reports what arrives.

Deep import only (`gps-plus-slam-app-framework/utils/worker-errors`). It
carries no error service: about 0.4 kB in the worker's file.

## Public API

- `forwardWorkerErrors(): void` - call it once, as the first statement after
  the worker's imports. Never throws. On a page, or without `postMessage`, it
  does nothing.
- `WorkerErrorMessage`, `ForwardedError` - what is posted: the mark
  `workerErrors: true`, the error as plain text (`name`, `message`, `stack`,
  `isRejection`) and the bundle's debug ids, by which the error service finds
  the worker's source map.

## Invariants

- **The page has to wrap the worker,** also where it reports nothing: else the
  app's own message handler gets these messages.
- **Text only is posted.** Not every thrown value can be cloned, and a post
  that throws in the error handler would raise the next error. Of a value that
  is neither an error nor a plain text or number, only that is said; an
  error's `cause` is left out.
- **The app keeps its own `error` event:** nothing is prevented here.
- An error thrown while the worker's imports run comes before the call. The
  page still reports it, without a stack.
- The switch, the limit per page load and the removals are the page's.

## Example

```ts
// in the worker
import { forwardWorkerErrors } from 'gps-plus-slam-app-framework/utils/worker-errors';
forwardWorkerErrors();

// on the page
const worker = reportWorkerErrors(
  new Worker(new URL('./my.worker.ts', import.meta.url), { type: 'module' })
);
```

## Tests

`worker-errors.test.ts` (what is posted), `worker-errors.property.test.ts` (any
thrown value can be posted, no content of an object and no `cause` is), `app-monitor.test.ts` (what the page
sends), `tests/repo-config/visitor-pages-report.test.js` (every worker of a
visitor page uses it). In a built page in Chromium, an error and a rejection
arrived once each, with the worker's stack and its debug id, also when the app
ends the worker in its `error` handler. Other browsers were not run; where one
delivers the `error` event before the message, the error arrives twice.

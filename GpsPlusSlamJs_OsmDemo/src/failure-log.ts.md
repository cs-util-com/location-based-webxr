# `failure-log.ts`

## Purpose

How a failed refresh, city build or other load is written to the log: what it was built
from and where in the code it failed, never where the user is.

## Public API

- `reportFailedBuild(error, onBuildFailed?)`: logs at ERROR under the tag
  `OsmRefresh`. A failed city build is logged with its choices, which also go to
  `onBuildFailed`; every other failure by its name and stack frames.
- `reportFailure(what, error, notify)`: any other load that failed (the terrain, the elevation reference of AR,
  the grid). Logs under the same tag without the message, and hands `notify` the
  line for the page, `<what> failed: <message>`.
- `failedBuildError(failed)`: a reply's `CityBuildFailure` as the
  `MeshBuildError` the page throws or logs, with the worker's stack.

## Invariants & assumptions

- **Never a cell, a position or a message.** The log buffer can leave the
  device, and a data error can name its cell. A failed build's message is on
  screen already.
- **The message is cut out of the stack too.** V8 opens a stack with it, so
  there only the `at` lines are kept. Firefox and Safari list bare frames; there
  every line with a ": " before its first `@` goes, and so does any line equal
  to the message. A V8 stack without frames therefore keeps none of its message
  lines, also when its header names another error than the one thrown.

## Examples

```ts
if (reply.city.failed !== undefined) {
  reportFailedBuild(failedBuildError(reply.city.failed));
}
```

## Tests

`failure-log.test.ts`: `reportFailure` shows the message and keeps it out of the
log. The rest through its caller in `refresh-cycle.test.ts`: a failed build is logged with
the worker's frames and its choices and without its message; any other failure
without its message, in V8's stack format and in Firefox's and Safari's.

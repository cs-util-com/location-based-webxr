# viewer-log.ts

## Purpose

Writes what the page's log says of a walk through splats: plain lines
that a person copies with one tap when something is wrong on their device.

## Public API

- `createViewerLog(log: RunLog) -> ViewerLog` - `opening` (begins a new log),
  `walking` (the page's own finished splats: its log goes on),
  `opened`, `drawing`, `stretch`, `frame`, `hidden`, `trouble`, `line`.
- `frameRow()` - frames a second for each half minute.

## Invariants & assumptions

- **No name of a file or a place** gets in: sizes, counts, times and the
  reader's kinds of refusal only.
- **The rate counts only frames that followed another at once.** The page draws
  nothing while nothing moves. A half minute with less than a second of
  movement is `-`. The longest frame stands beside each figure. Its line stays
  when the log is cut to its limit.
- The log itself, its limit of lines and its copy in the browser's storage, one
  for each open tab, are
  `src/splat-trainer/run-log.ts`'s.

## Example

```ts
const viewerLog = createViewerLog(
  createRunLog({ key: "splat-live.run-log", storage, now }),
);
viewerLog.opening(file.size);
```

## Tests

`viewer-log.test.ts`.

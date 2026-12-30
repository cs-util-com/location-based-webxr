# viewer-log.ts

## Purpose

Writes the splat viewer's log, in the way of the splat trainer's: plain lines
that a person copies with one tap when something is wrong on their device.

## Public API

- `createViewerLog(log: RunLog) -> ViewerLog` - `opening` (begins a new log),
  `walking` (a page's own finished splats: its log goes on),
  `opened`, `drawing`, `stretch`, `frame`, `hidden`, `trouble`, `line`.
- `VIEWER_LOG_KEY` - where the browser keeps it, for `createRunLog`'s `key`.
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
  createRunLog({ key: VIEWER_LOG_KEY, storage, now }),
);
viewerLog.opening(file.size);
```

## Tests

`viewer-log.test.ts`.

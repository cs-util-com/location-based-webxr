# run-log.ts

## Purpose

The run log of the splat trainer and the splat viewer: lines of text with the time since the run
began. It is copied by hand ("Copy log" on the page) after a trial on a
device nobody can look into. A tab that dies takes its memory along, so
every change is also written to `localStorage`, and the log of the last run
is offered at the next visit, however the run ended.

## Public API

- `createRunLog({ storage, now, key? }) -> RunLog`; `storage` is
  `localStorage` or null, `now` a clock in ms, `key` the page's own place in
  the storage (the trainer page's, `RUN_LOG_KEY`, if absent).
  - `fact(text)` - a line about the page or the device; every run's log
    opens with the facts, and one that arrives during a run is also added
    there.
  - `begin()` - a new run: the log holds the facts only, the time starts at
    0:00, and the stored log of the run before is overwritten.
  - `line(text) -> LogLine` - a line; `set(text)` replaces its text in its
    place, keeping the time it began at, and does nothing once the line has
    left the log.
  - `hasRun()` - whether a run has begun since the page opened.
  - `text()` - the log as it is now.
  - `previous` - the stored log of the last run, as it was when this log was
    made; null when none is stored.
- `RUN_LOG_KEY`, `RUN_LOG_LINES` (200), `LogStorage`.

## Invariants & assumptions

- **At most 200 lines**, in memory and stored. Past them the oldest line
  goes, but never a fact (settings, device, limits) nor the line that says
  no copy is kept: without them the rest cannot be read. A stretch takes
  about four lines.
- **Nothing is stored before the first `begin()`**, so opening the page
  does not replace the log the person came back for.
- **The log is a diagnostic buffer, not app state**: nothing on the page
  depends on its content.
- What is read back is not trusted: anything that is not
  `{ lines: string[] }` with a line in it is no log.
- A storage that is missing, throws or is full costs the copy, never the
  run: the log goes on in memory and says so once.
- **Two tabs of the page share one stored log**: the last one to write wins,
  and a run in one tab overwrites the log of the other. A trial uses one
  tab.
- The log does not look at what it is given. That no name of a file or a
  place gets in is `run-recorder.ts`'s part.

## Example

```ts
const log = createRunLog({
  storage: localStorage,
  now: () => performance.now(),
});
log.begin();
const steps = log.line("0 steps");
steps.set("200 steps");
```

## Tests

`run-log.test.ts`: the times and the facts, a line replaced in place, the
200 lines with the facts kept, the stored log offered however its run ended
and left alone until a new run begins, whether a run has begun, stored values
that are no log, and a storage that is missing or refuses.

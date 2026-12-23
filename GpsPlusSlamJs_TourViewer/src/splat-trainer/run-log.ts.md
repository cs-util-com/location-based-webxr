# run-log.ts

## Purpose

The splat trainer's run log: lines of text with the time since the run
began. It is copied by hand ("Copy log" on the page) after a trial on a
device nobody can look into. A tab that dies takes its memory along, so
every change is also written to `localStorage`, and the log of a run that
did not end by itself is offered at the next visit.

## Public API

- `createRunLog({ storage, now }) -> RunLog`; `storage` is `localStorage`
  or null, `now` a clock in ms.
  - `fact(text)` - a line about the page or the device; every run's log
    opens with the facts, and one that arrives during a run is also added
    there.
  - `begin()` - a new run: the log holds the facts only, the time starts at
    0:00, and the stored log of the run before is overwritten.
  - `line(text) -> LogLine` - a line; `set(text)` replaces its text in its
    place, keeping the time it began at, and does nothing once the line has
    left the log.
  - `running(on)` - whether a run is under way. A log stored with `true` is
    one that did not end by itself.
  - `text()` - the log as it is now.
  - `previous` - the stored log of a run that did not end by itself, as it
    was when this log was made; null otherwise.
- `RUN_LOG_KEY`, `RUN_LOG_LINES` (200), `LogStorage`.

## Invariants & assumptions

- **At most 200 lines**, in memory and stored; the oldest go first. A
  stretch takes about four, so the device's facts go after about 45
  stretches.
- **Nothing is stored before the first `begin()`**, so opening the page
  does not replace the log the person came back for.
- **The log is a diagnostic buffer, not app state**: nothing on the page
  depends on its content.
- What is read back is not trusted: anything that is not
  `{ ended: false, lines: string[] }` with a line in it is no log.
- A storage that is missing, throws or is full costs the copy, never the
  run: the log goes on in memory and says so once.
- Two tabs of the page write the same key; the last one to write wins.
- The log does not look at what it is given. That no name of a file or a
  place gets in is `run-recorder.ts`'s part.

## Example

```ts
const log = createRunLog({
  storage: localStorage,
  now: () => performance.now(),
});
log.begin();
log.running(true);
const steps = log.line("0 steps");
steps.set("200 steps");
```

## Tests

`run-log.test.ts`: the times and the facts, a line replaced in place, the
200 lines, the log of a cut-off run offered until a new run begins and not
after a run that ended, the stored log left alone until then, stored values
that are no log, and a storage that is missing or refuses.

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
    includes the facts, and one that arrives during a run is also added
    there.
  - `begin(header?)` starts a run with optional lines before the facts. These
    lines survive trimming until the next run. Time starts at
    0:00, and this page's stored log is overwritten. Those of other pages stay.
  - `resume(earlier)` goes on with the text of a log that was stored with a run
    (`../splat-live/run-keeper.ts`): its lines first, then this page's facts that
    are not among them. Time starts at 0:00 again; the caller adds a line that
    says so. Of a full log the old run's lines go first, its facts too.
  - `line(text, keep?) -> LogLine` - a line; with `keep` it stays when the log is
    cut. `set(text)` replaces its text in its
    place, keeping the time it began at, and does nothing once the line has
    left the log.
  - `hasRun()` - whether a run has begun since the page opened.
  - `text()` - the log as it is now.
  - `copyText(withoutRun?)` - what "Copy log" gives on both pages: this page's log once a
    run has begun, then each of `kept` under `--- an earlier log, 1 of 3 ---`.
    Null when there is nothing to offer; the button then stays hidden. With
    `withoutRun` this page's lines come first even before a run: a device the
    trainer refuses can begin none, and its facts say why.
  - `kept` - all the stored logs at that time, the last one written first: of
    earlier visits and of other tabs. Both pages copy them all.
- `RUN_LOG_KEY`, `RUN_LOG_LINES` (200), `LogStorage`.

## Invariants & assumptions

- **At most 200 lines**, in memory and stored. Past them the oldest line
  goes, but never a fact (settings, device, limits), a line that is to be kept
  (the viewer's frame rate) nor the line that says no copy is kept: without them the rest cannot be read. A stretch takes
  about four lines.
- **Nothing is stored before the first `begin()`**, so opening the page
  does not replace the log the person came back for.
- **The log is a diagnostic buffer, not app state**: nothing on the page
  depends on its content.
- What is read back is not trusted: anything in `{ logs: [...] }` that is not
  `{ id: string, lines: string[] }` with a line in it is no log.
- A storage that is missing, throws or is full costs the copy, never the
  run: the log goes on in memory and says so once.
- **Each open page has a stored log of its own**, under one key of the storage:
  a page reads the others anew before it writes, and replaces only its own.
  Five are kept, the last ones written: "Look at it" opens a tab for each
  stretch. Two tabs that write in the same instant can lose the change of one
  of them until its next line.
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

`run-log.test.ts`: run headers, the times and the facts, a line replaced in place, the
200 lines with the facts kept, the stored log offered however its run ended
and left alone until a new run begins, whether a run has begun, stored values
that are no log, several open tabs, the five that are kept, and a storage that is missing or refuses.

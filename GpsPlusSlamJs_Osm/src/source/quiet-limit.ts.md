# `source/quiet-limit.ts`

## Purpose

A limit on how long a download may stay **quiet**, in place of a limit on how
long it takes. A limit on the whole download has to guess the file's size and
the line's speed: it cuts a large file on a slow line while its bytes are still
coming, and it notices a dead connection only at its very end.

## Public API

- `new QuietLimit(limitMs)` - starts to count at once. `limitMs` is not checked
  here; the class that has the option does that.
- `signal` - aborts with a `DOMException` named `TimeoutError` once nothing was
  heard for `limitMs`. Compose it with the caller's signal
  (`compose-signals.ts`), whose abort is an `AbortError`: the two must stay
  distinguishable.
- `heard()` - something arrived (the headers); the count starts anew. Without
  effect after `stop()` or once the limit has run out.
- `readText(response)` - `response.text()`, where every piece of the body
  counts as heard. Same text, byte order mark and split letters included.
- `stop()` - ends the count. Whoever made it calls it in a `finally`: the timer keeps
  running otherwise.

## Invariants

- **Bytes in the queue are not silence.** The limit is counted in ten parts
  with an interval, not with one timer. After the thread was busy (a city being
  built in the same worker) or the device slept, a single timer would be due
  before the waiting bytes and would end a healthy download; an interval that
  was held up fires once, so such a pause counts as a tenth of the limit.
- **A last part that ended more than 50 ms late gets one more part.** The thread
  was busy when the limit ran out, and an answer may wait right behind that
  timer. It is one part (2 s of 20 s when timers run on time) and never a
  second: in a hidden tab every timer comes late, and a dead connection must
  still end. A thread held up for less than
  50 ms at that point gets none.
- Timers count whole milliseconds, so a limit that is no multiple of 10 ms ends up
  to 9 ms early.
- The request itself must use `signal`: that is what makes the body's read end.

## Example

```ts
const limit = new QuietLimit(20_000);
try {
  const response = await fetch(url, { signal: limit.signal });
  limit.heard();
  return await limit.readText(response);
} finally {
  limit.stop();
}
```

## Tests

- `quiet-limit.test.ts`: the limit running out as a `TimeoutError`, starting
  anew with every piece (also as a property over random limits and gaps), the
  text compared with split letters and a byte order
  mark, a thread busy for longer than the limit or just as it runs out, timers
  that all come late, no timer left behind.

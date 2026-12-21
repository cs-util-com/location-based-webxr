# `recording/session-log-collector.ts`

## Purpose

The recording's own log: every framework log line from Start until the
summary is left, for `diagnostics/logs.txt` in the zip. The logger's ring
holds only the last 100 lines, so a session's start, where setup problems
show, was lost by the time anyone looked.

## Public API

- `SESSION_LOG_ZIP_SUBDIR` (`'diagnostics'`), `SESSION_LOG_FILE_NAME`
  (`'logs.txt'`).
- `SESSION_LOG_MAX_LINE_CHARS` (4096): a longer line is cut there and ends
  in `[cut: N more characters]`. The line cut itself (`capLogLine`) is
  module-private.
- `createSessionLogCollector({ subscribe?, maxLines?, headLines? })`:
  subscribes to the framework logger (`subscribeToLogs`) now. `maxLines`
  (20000) bounds all kept lines; `headLines` (a twentieth of it, so 1000) of the
  first are always kept, at most `maxLines - 1`. Returns:
  - `text()`: a header line (`# N log lines`, plus
    `, M lines dropped after the first H` once over the cap), then the
    head lines, the marker `# ... M lines dropped here ...` at the gap,
    and the newest lines.
  - `close()`: unsubscribes; the text stays readable. Idempotent.
- `formatLogLine(entry)`: `ISO-time LEVEL [tag] message` (`?` for a broken
  time).
- `droppedMarkerLine(dropped)`: the gap marker, exported for the tests.
- `createSessionLogZipContributor(getCollector)`: writes
  `diagnostics/logs.txt` from the collector `getCollector` returns, or
  nothing when it returns null.
- Types: `SessionLogCollector`, `SessionLogCollectorOptions`.

## Invariants and defensive measures

- **Bounded, both ends kept**: at most 20000 lines of at most 4096
  characters. That bound is a worst case of about 80 MB of text, reached
  only by a log of nothing but maximal lines; real lines are about 100
  characters, so a full log is about 2 MB. A phone in AR logs about 8 lines
  a second, so the newest 19000 lines are roughly the last 40 minutes of a
  session. The first 1000 stay (setup problems show at the start), the
  newest 19000 are a ring (what led to Stop), and the lines between go; the
  header and a marker line at the gap count them, so a reader knows the
  file is not the whole session. The ring is circular, so a long session
  never shifts thousands of lines per entry.
- **Lifetime**: `recording-session-handlers.ts` opens it first thing in
  `handleStartRecording`; it keeps collecting after Stop, so a background
  packaging retry still gets `diagnostics/logs.txt`; leaving the summary
  (`cleanupForNewRecording`) closes and drops it. The crash-safety syncs
  and the zip build read it through `runtime.logCollector` when they run,
  so the zip holds the log up to its build.
- **No collector, no file**: a recording completed from the setup screen's
  unfinished-zips sheet after a reload has no collector; its `logs.txt`
  comes only from the carry-over of the picked zip (a new file has none).
- **Privacy**: the log can hold scenario and folder names and the
  recording-options dump, and whatever else a module logs. It goes wherever
  the zip is shared, like the rest of the recording.

## Example

```ts
runtime.logCollector = createSessionLogCollector(); // at Start
runtime.logCollector.close(); // when the summary is left
const contributor = createSessionLogZipContributor(() => runtime.logCollector);
```

## Tests

- `session-log-collector.test.ts`: the first lines survive past 100 log
  lines, the default cap keeping the first 1000 and the newest 19000 with the
  marker, the line cut, close stops collecting and keeps the text, the line
  format, the contributor's file (the full log for a large session) and its
  no-collector case.
- `session-log-collector.property.test.ts`: for any session length, cap and
  head size, the head and the newest lines in order, the marker, and an
  exact dropped count.
- `recording-session-handlers.test.ts`: the collector stays open from Start
  until the summary is left, writes `diagnostics/logs.txt`, and closes on a
  failed start, a second Start, and summary exit.
- `zip-contributors.test.ts`: the session's contributors include it.

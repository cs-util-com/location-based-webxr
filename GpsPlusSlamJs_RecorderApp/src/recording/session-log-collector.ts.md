# `recording/session-log-collector.ts`

## Purpose

The recording's own log: every framework log line from Start until the
summary is left, for
`diagnostics/logs.txt` in the zip and for the summary's Copy log. The
logger's ring holds only the last 100 lines, so a session's start, where
setup problems show, was lost by the time anyone looked.

## Public API

- `SESSION_LOG_ZIP_SUBDIR` (`'diagnostics'`), `SESSION_LOG_FILE_NAME`
  (`'logs.txt'`).
- `SESSION_LOG_MAX_LINE_CHARS` (4096): a longer line is cut there and ends
  in `[cut: N more characters]`. The line cut itself (`capLogLine`) is
  module-private.
- `SESSION_LOG_COPY_MAX_CHARS` (200000): the most characters a Copy log
  copy holds (see "Copy log is bounded" below).
- `createSessionLogCollector({ subscribe?, maxLines?, headLines? })`:
  subscribes to the framework logger (`subscribeToLogs`) now. `maxLines`
  (20000) bounds all kept lines; `headLines` (a twentieth of it, so 1000) of the
  first are always kept, at most `maxLines - 1`. Returns:
  - `text(maxChars?)`: a header line (`# N log lines`, plus
    `, M lines dropped after the first H` once over the cap), then the
    head lines, the marker `# ... M lines dropped here ...` at the gap,
    and the newest lines. With `maxChars` and a longer text: the header,
    the head lines that fit in about the first 20000 characters, one
    `omittedMarkerLine` and the newest lines that fit the rest. The
    zip's file takes it without `maxChars`.
  - `close()`: unsubscribes; the text stays readable. Idempotent.
- `formatLogLine(entry)`: `ISO-time LEVEL [tag] message` (`?` for a broken
  time).
- `droppedMarkerLine(dropped)`: the gap marker, exported for the tests.
- `omittedMarkerLine(omitted, fullLogInZip = true)`: the bounded copy's one
  marker,
  `# ... K lines left out of this copy; the full log is in the zip as diagnostics/logs.txt ...`
  for a session log, or `# ... K lines left out of this copy ...` with
  `fullLogInZip` false (the logger's ring, which has no zip).
- `loggerRingText(entries?, maxChars?)`: the logger's ring (its last 100
  lines) in the same format, without a dropped count: what Copy log copies
  when there is no session log. With `maxChars` it is cut like a session
  copy, under the marker without the zip clause (there is no zip).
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
  session. The
  first 1000 stay (setup problems show at the start), the newest 19000 are
  a ring (what led to Stop), and the lines between go; the
  header and a marker line at the gap count them, so a reader knows the
  file is not the whole session. The ring is circular, so a long session
  never shifts thousands of lines per entry.
- **Copy log is bounded to 200000 characters**: Android hands clipboard
  text to the system in one transaction of about 1 MB, and its strings take
  two bytes a character, so a full log (about 2 MB) can be refused by the
  system while `writeText` still resolves, and "Copied" would be a false
  success. The copy keeps the header, the start (about 20000 characters)
  and the newest lines. Its one marker counts every session line not in the
  copy, the ones the collector already dropped included: with dropped
  lines the start stops at the head and the end at the newest lines, so
  there is only ever one gap. `maxChars` must leave room for the header,
  the marker and a line or two; the only caller passes 200000. The
  logger's ring takes the same bound: 100 lines of up to 4096 characters
  are about 410000 characters at worst.
- **Lifetime**: `recording-session-handlers.ts` opens it first thing in
  `handleStartRecording`; it keeps collecting after Stop, so a background
  packaging failure is in Copy log; leaving the summary
  (`cleanupForNewRecording`) closes and drops it. The crash-safety syncs
  and the zip build read it through `runtime.logCollector` when they run,
  so the zip holds the log up to its build.
- **No collector, no file**: a recording packaged by the recovery list after
  a reload has no collector and gets no `logs.txt`; the recovery row's note
  (`ui/pending-exports-view.ts`) says the session log is not in that zip.
- **Privacy**: the log can hold scenario and folder names and the
  recording-options dump, and whatever else a module logs. It goes wherever
  the zip is shared, like the rest of the recording, and the Copy log text
  goes to the clipboard.

## Example

```ts
runtime.logCollector = createSessionLogCollector(); // at Start
runtime.logCollector.close(); // when the summary is left
const contributor = createSessionLogZipContributor(() => runtime.logCollector);
```

## Tests

- `session-log-collector.test.ts`: the first lines survive past 100 log
  lines, the default cap keeping the first 1000 and the newest 19000 with the
  marker, the copy bounded to 200000 characters with its start, newest
  lines and marker (and a short log copied whole), the line cut, close
  stops collecting and keeps the text, the line format, the logger's ring
  of maximal lines bounded under the marker without the zip clause, the
  contributor's file (the whole log, past the copy bound) and its
  no-collector case.
- `session-log-collector.property.test.ts`: for any session length, cap and
  head size, the head and the newest lines in order, the marker, and an
  exact dropped count; for any line lengths and bound, the copy is never
  over the bound, keeps the header, the first and the newest line, the start
  and the end in session order, counts exactly the lines it leaves out, and
  leaves out no newest line that would have fitted; a bound of exactly the
  text's length copies it whole, one less cuts it.
- `recording-session-handlers.test.ts`: the log is readable from Start until
  the summary is left, still collects after Stop, and
  `getSessionLogText(maxChars)` passes its bound on.
- `main.qr-wiring.test.ts`: Copy log asks for the session log, or else the
  logger's ring, bounded to 200000 characters.
- `zip-contributors.test.ts`: the session's contributors include it.

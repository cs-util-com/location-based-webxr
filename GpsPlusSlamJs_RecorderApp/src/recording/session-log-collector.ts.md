# `recording/session-log-collector.ts`

## Purpose

The recording's own log: every framework log line from Start to Stop, for
`diagnostics/logs.txt` in the zip and for the summary's Copy log. The
logger's ring holds only the last 100 lines, so a session's start, where
setup problems show, was lost by the time anyone looked.

## Public API

- `SESSION_LOG_ZIP_SUBDIR` (`'diagnostics'`), `SESSION_LOG_FILE_NAME`
  (`'logs.txt'`).
- `createSessionLogCollector({ subscribe?, maxLines? })`: subscribes to the
  framework logger (`subscribeToLogs`) now. Returns:
  - `text()`: a header line (`# N log lines`, plus `, M older lines dropped`
    once over the cap), then one line per entry.
  - `close()`: unsubscribes; the text stays readable. Idempotent.
- `formatLogLine(entry)`: `ISO-time LEVEL [tag] message` (`?` for a broken
  time).
- `loggerRingText(entries?)`: the logger's ring (its last 100 lines) in the
  same format, without a dropped count: what Copy log copies when there is
  no session log.
- `createSessionLogZipContributor(getCollector)`: writes
  `diagnostics/logs.txt` from the collector `getCollector` returns, or
  nothing when it returns null.
- Types: `SessionLogCollector`, `SessionLogCollectorOptions`.

## Invariants and defensive measures

- **Bounded**: at most 5000 lines; the oldest go first and the header counts
  them, so a reader knows the file is not the whole session.
- **Lifetime**: `recording-session-handlers.ts` opens it first thing in
  `handleStartRecording`, `performStop` closes it once the summary data is
  logged, and leaving the summary (`cleanupForNewRecording`) drops it. The
  zip build after Stop and the crash-safety syncs during the recording read
  it through `runtime.logCollector`.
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
runtime.logCollector.close(); // at Stop
const contributor = createSessionLogZipContributor(() => runtime.logCollector);
```

## Tests

- `session-log-collector.test.ts`: the first lines survive past 100 log
  lines, the 5000-line cap with its dropped count, close stops collecting and
  keeps the text, the line format, the contributor's file and its no-collector
  case.
- `session-log-collector.property.test.ts`: for any session length and cap,
  the newest lines in order and an exact dropped count.
- `recording-session-handlers.test.ts`: the log is readable from Start until
  the summary is left and ends at Stop.

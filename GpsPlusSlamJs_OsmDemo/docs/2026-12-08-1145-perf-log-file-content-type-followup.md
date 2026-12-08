# Follow-up: align OsmDemo perf log file extension and MIME type with its content

## Context

OsmDemo's `?perf=1` export button writes `buildPerfReport` output into a file named `YYYY-MM-DD-HHMM-osmdemo-perf-log-<id>.json` with `JSON_FILE_TYPE` (`application/json`). However, `buildPerfReport` produces a hybrid human-readable report (`== Summary ==`, `== Readout ==`, ..., `== JSON ==` followed by one JSON line), so `JSON.parse` on the whole file fails.

## Open question (unverified)

Chrome on Android may refuse to share a `.json` file under the Web Share API file allowlist (`navigator.canShare({ files })` returning `false`, falling back to download instead of opening the share sheet). The next phone check settles whether `.json` shares on Android Chrome or whether `.txt` (`text/plain`) is needed for sharing as well as content accuracy.

## Options

- Keep the hybrid text + JSON format and export it as `.txt` (`text/plain`) by adding a `TEXT_FILE_TYPE` constant beside `JSON_FILE_TYPE` in `GpsPlusSlamJs_AppFramework/src/storage/zip-export.ts`.
- Or export pure JSON (the object already assembled inside `buildPerfReport`) so the `.json` file parses directly with `JSON.parse` / `jq` / browser viewers.

# orphan-session-metadata.ts

## Purpose

A recording whose page was killed has no `session.json`: the page writes it only at Stop. The loaders need one. This module rebuilds it from the folder's own files, as a live save builds it from what it wrote. The Tour Viewer (`recording-folders.ts`, its orphan offer) and the Recorder (completing an unfinished recording) both use it.

## Public API

- `SESSION_METADATA_FILE` (`"session.json"`).
- `recordingStartOf(name): number | null`: the start time a `recording-<UTC timestamp>[-N]` folder name carries, or null for any other name. A calendar-impossible date is refused: the parse is checked by formatting it back.
- `recordedFixes(action)`: a recorded GPS action's fixes in order (one for `recordGpsEvent`, each event of `recordGpsEventBatch`, none otherwise). A fix without finite coordinates is skipped alone; a non-string source stamp becomes `"unknown"`.
- `interface RecordingEnvironment { userAgent, pageUrl, getBuildInfo? }`: what the saving page knows about itself.
- `interface RecordingTagEvidence { earlierTag, actionTypes }`: what the folder says about its kind.
- `buildOrphanSessionMetadata(folder, startedAtMs, environment, chooseTag, frameCount = 0): Promise<SessionMetadataRecord>`.

## Invariants and assumptions

- Start: `startedAtMs` (from the folder's name). End: the newest action file's `lastModified`, never before the start.
- Coverage and `actionCount`: the GPS actions, through `recordedFixes` and the shared `buildSessionMetadataRecord`.
- Tag: the caller decides from the evidence (an earlier `session.json`'s `contextTag`, the parsed action types). The Tour Viewer picks authoring or viewing; the Recorder keeps an earlier tag or uses the scenario.
- An action file that does not parse is skipped: a killed tab can leave a truncated last write, and the loaders skip it the same way.
- Every action file is read once. The rebuild is rare and runs behind a busy state.

## Example

```ts
const record = await buildOrphanSessionMetadata(
  folder,
  startedAtMs,
  env,
  ({ earlierTag }) =>
    typeof earlierTag === 'string' ? earlierTag : 'scenario',
  imageCount
);
```

## Tests

`orphan-session-metadata.test.ts`: names read and refused, a record built from a folder with a truncated action (coverage, tag evidence, image count), an earlier tag handed to the caller, and fixes with their source stamp. The Tour Viewer's `recording-folders.test.ts` covers its tag rule and the orphan pack end to end.

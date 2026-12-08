# Recording format: one owner for the action stream and its time - plan

Status: proposed, 2026-12-05. Read at `origin2/main` 4248e8d03. Packages: `GpsPlusSlamJs_AppFramework` (owner), `GpsPlusSlamJs_RecorderApp`, `GpsPlusSlamJs_PhysicsDemo`. Related: `GpsPlusSlamJs_AppFramework/docs/2026-12-04-0231-replay-pacing-readers-followup.md` (this plan closes its item 1 and folds in item 2).

## 1. The problem

### What the format is

- A recording is a zip. Its action stream is one JSON file per persisted Redux action, `actions/000001.json` onwards, each holding `{ "type": ..., "payload": ... }` exactly as the action was dispatched.
  - Written: the persistence middleware is the only production caller of `StorageBackend.writeAction` (`AppFramework/src/state/persistence-middleware.ts:334-351`). Every backend ends in `opfs-storage.ts` `writeAction` (`opfs-storage.ts:370-393`), which packs depth samples and calls `JSON.stringify`: the Recorder's `scenario-storage.ts:526-527`, the Tour Viewer's `authoring-recording.ts:225-231`, the framework's `opfs-storage-backend.ts:36-37`.
  - Read: `zip-reader.ts` `parseActionText` (`zip-reader.ts:316-343`) accepts any object with a string `type` and unpacks depth samples; `loadActionsFromZip` and `loadActionsFromEntries` use it. On top of it: the Recorder's `loadRecording` with its era migration (`RecorderApp/src/storage/recording-loader.ts:339-352`), the framework's `startReplaySession` and `replayRecording`, the PhysicsDemo's `loadRecordingActions` (`PhysicsDemo/src/replay-launch.ts:41-47`), the Tour Viewer's tour session and splat trainer.
  - Read outside this repository: consumers of the published framework (`zip-reader.ts:67-81` names one), and the core library's own replay reader, `replayActionsFromJson()` (`RecorderApp/README.md:32`).
- The file layout already has one home per rule: `isActionEntryName` and `isSessionJsonEntryName` (`zip-reader.ts:209-246`), `formatActionFilename` (`storage/file-system-utils.ts:24`), the depth pack (`storage/depth-sample-codec.ts`).
- **What has no owner is time.** An action file records what happened, not when. Every reader that needs "when" (today: replay pacing) re-derives it per action type from the payload, and each type keeps its time in a different field and on a different clock.

### The evidence

- The framework's rule is a switch on type literals, `extractActionTimestamp` (`AppFramework/src/state/replay-engine.ts:114-201`):
  - `rawGpsPoint.timestamp` or `gpsPoint.timestamp` for a GPS event (`:122-123`), the first finite event time for a batch (`:125-137`), `payload.startTime` for a session start (`:139-145`), `payload.timestamp` with two fallbacks for a reference point mark (`:147-163`), `payload.atMs` for a diagnostic note (`:178-183`), a positive `payload.timestamp` for a phase marker that no app records any more (`:185-192`).
  - Everything else is `null`: depth samples, QR detections, frame captures (`gpsData/add2dImage`), the end of a session, every app action.
- The engine paces pairwise (`replay-engine.ts:216-230`, used at `:426-433`): when either neighbour is `null`, the delay is 0. **One untimed action between two timed ones erases the whole gap between them.**
  - This bug class has been fixed three times, one type at a time: the batch case (`:126-130`, and `replay-engine.ts.md` "Unpaced, a recording made of batches replayed with no pauses at all"), the diagnostic note (`:181-182`), the phase marker (`:188-189`).
  - It is still live for every type the switch does not name. Frame captures and depth samples are recorded throughout a Recorder walk; how much of a real walk this removes is measured in M1, not assumed.
- The Recorder's ref point entry is no longer in the framework's switch (framework `CHANGELOG.md:5-14`, under Unreleased, as a breaking change). Each app that replays Recorder recordings now carries the rule itself:
  - `RecorderApp/src/replay/recorder-action-timestamp.ts:24-28`;
  - `PhysicsDemo/src/replay-launch.ts:23-38`, a second implementation of the same function, with the type as a string literal (`:26`). Its sidecar says a Recorder test pins that string; nothing pins the behaviour.
  - The CHANGELOG entry tells every other consumer to write the same reader again.
- The clock knowledge per type drifts on its own: `replay-engine.ts.md:25` and `:77` say a depth sample's time is page-relative `performance.now()`, while the code comment at `replay-engine.ts:104-109` says it is epoch ms. Recordings of different ages may hold either; this is why the legacy rule must never read it.
- A reader that inspects an action file's keys exists: the Recorder's `isBareEndSessionMarker` (`RecorderApp/src/recording/match-picked-zips.ts:200-227`) accepts the end marker only as `{ "type": "recording/endSession" }` with no other key. It decides whether a zip that misses only its final file still matches its recording.

### What a developer observes today

- A replay runs through stretches of a walk with no waiting at all: minutes of the walk pass in a blink, with no error and no log line. Whether a stretch waits depends on which action types happen to sit between the GPS fixes.
- A newly persisted action type replays with no delay on either side until someone adds a case to the framework's switch or to an app's reader. Nothing fails when they forget.
- The same zip replays at a different pace in two apps as soon as one app's reader changes and the other's does not.
- A consumer of `startReplaySession` that does not know about `timestampOf` replays Recorder recordings without the pause around each reference point mark.

### Scenarios where a change in one package silently breaks replay in another

- **The Recorder adds a timed action.** The Recorder starts persisting a second action of its own with a time in its payload, for example an edit of a reference point, and teaches `recorderActionTimestamp` to read it. Recorder replay waits around each edit. The PhysicsDemo replays the same zip with its own copy, which returns `null` for the new type: the gaps on both sides of every edit vanish, the depth stream arrives faster than it did live, and the occupancy mesh builds at a different rate. Every test in both packages stays green: the Recorder's tests pin the type string of the existing entry, not the behaviour, and no test runs one zip through both apps.
- **The Recorder moves a field.** The ref point entry's time moves from `payload.timestamp` to another field. The Recorder updates its reader and its migration; the PhysicsDemo's copy keeps reading `payload.timestamp`, gets `null`, and the pause around every mark disappears in the PhysicsDemo only. The type string did not change, so its pin still passes.
- **The core library adds an action.** The core adds a GPS action shape (as it did with the batch action). Until the framework's switch learns it, every app replays recordings made of it with no pauses, and the core cannot tell: it is outside this repository and does not see the switch.

### Scope

- In scope: who owns the action file's shape, the one rule for an action's time, writing that time into every new recording, and reading old recordings with the same result as today.
- Not in scope, with the reason:
  - Payload schemas and the era migration (`recording-migration.ts:77-114` and `:253-363`) stay in the Recorder. The framework's replay stays "current era only" as `composition/replay-session.ts:15-19` documents (see open question 5).
  - `state/tracking-quality.ts:1019-1028` and `state/segmenting-actions.ts:18-23` match action types inside the live store. They are the store's contract with the core and the framework slices, not the file format, and nothing here changes them.
  - The Tour Viewer's `RECORDER_SCAN_FOLDER` (`TourViewer/src/tour-read-set.ts:141`) is about the Recorder's contributor folders (`sparse/`, `refPoints/`), not the action stream, and a test that reads the Recorder's contributors already guards it (comment at `:134-140`).
  - `GpsPlusSlamJs_ExampleRecordings` stays data only; it becomes the legacy corpus of the compatibility test.

## 2. The target

### The owning module

- **`GpsPlusSlamJs_AppFramework/src/storage/recorded-action.ts`**, with its sidecar, exported from `storage/index.ts`, the root barrel and the deep path `gps-plus-slam-app-framework/storage/recorded-action`.
- It owns the shape of one action file and the one rule for an action's time. It imports nothing from `state/`: every type it names is a fixed string, because the strings are a file format. Tests hold each string to its action creator, the pattern `depth-sample-codec.ts` already follows for `recordDepthSample`.
- Its sidecar lists the other format rules and where each lives (entry names, file names, the depth pack, `session.json`), so one file tells a reader the whole format. They do not move.
- The framework README's "Recording & Replay" section gets a "Recording format" subsection: the layout, the action file shape, the time field. The Recorder README's stale "Recording Format & Folder Layout" bullet (`RecorderApp/README.md:583-586`, "timestamped NDJSON", a TODO) points to it instead.

### The shape

```ts
/** The key the writer adds beside `type` and `payload`; a file format,
 *  so a fixed string. */
export const RECORDED_AT_KEY = 'recordedAtMs';

/** One persisted action as an `actions/NNNNNN.json` file holds it.
 *  `type` and `payload` are the dispatched action, unchanged. */
export type RecordedAction = {
  type: string;
  payload?: unknown;
  /** Epoch ms, an integer, at which the recording store reduced this
   *  action. Written on every persisted action; absent in recordings
   *  made before the field existed. */
  recordedAtMs?: number;
};

/** A copy of `action` with `atMs` as its recording time, the key last.
 *  Never mutates `action`. Throws RangeError for an `atMs` that is not a
 *  positive safe integer. */
export function withRecordedTime<A extends { readonly type: string }>(
  action: A,
  atMs: number
): A & { readonly recordedAtMs: number };

/** The epoch ms replay paces `action` by, or null: its `recordedAtMs`
 *  when that is a positive finite number, else the frozen rule for
 *  recordings made before the field. Never throws. */
export function recordedTimeOf(action: {
  readonly type: string;
  readonly payload?: unknown;
  readonly recordedAtMs?: unknown;
}): number | null;

/** Is `key` one the writer adds beside `type` and `payload`? For a reader
 *  that checks an action file's keys. */
export function isRecordedActionEnvelopeKey(key: string): boolean;
```

- `RecordedAction` moves here from `zip-reader.ts:94`, which re-exports it, so no import breaks. The added field is optional, so no existing value stops type-checking.
- **A sibling key, not a wrapper.** `{ "type": "...", "payload": {...}, "recordedAtMs": 1765000000000 }`. A wrapper such as `{ "v": 1, "atMs": ..., "action": {...} }` would have no top-level `type`, and every reader built before it (`parseActionText`, published framework versions, the core's reader) would skip every action of a new recording as "missing type".
- **Not `meta`.** `meta` is the standard Redux slot an action creator's `prepare` or a thunk may already fill; stamping it would have to merge with values the core may set (outside this repository), and matchers read it on replay. A dedicated key collides with nothing.
- **Not inside `payload`.** Payloads belong to their slices, the core's included; a reducer that stores a payload whole would store the time in state, and payload-less actions (`endSession`) would gain a payload.

### Where it is written

- In `createPersistenceMiddleware`, right after `next(action)` returned and the gates passed, before the write is queued: `storageBackend.writeAction(withRecordedTime(typedAction, now()), index)`.
  - The clock is read at dispatch, not in the backend: the write queue (`persistence-middleware.ts:30-84`) can hold a write for seconds on slow storage, so a backend would stamp the write time.
  - `now` is a new option of the middleware, default `() => Math.round(performance.timeOrigin + performance.now())` (open question 1), so tests inject a clock.
  - The dispatched action is never mutated. This is load-bearing: the replay engine reads an action's time after dispatching it (`replay-engine.ts:401` then `:427`), and on a replay store the middleware's gate is open, so a mutating stamp would overwrite the recorded time with the replay's clock.
- `StorageBackend.writeAction(action, index)` keeps its signature; backends receive the stamped copy and write it as they write any action. `packDepthAction` and `unpackDepthAction` spread the action (`depth-sample-codec.ts:160-163`, `:240-249`), so the key survives the pack and the parse.
- The core library needs no change: every action it creates reaches disk through this middleware (verified: no other production caller of `writeAction` exists in this repository).

### Where it is read

- `recordedTimeOf` is the only reader of the time. `ReplayEngine` uses it as its only rule; no app passes a reader any more.
- `isBareEndSessionMarker` (`match-picked-zips.ts:208-227`) accepts `type` plus envelope keys, and still accepts the bare form that phones hold today.
- Everything else reads `type` and `payload` and ignores the key; a store ignores it on dispatch.

### Old recordings: read, never rewritten

- Nothing on disk is migrated. `recordedTimeOf` falls back, per action, to a frozen copy of today's rule: the framework's switch (`replay-engine.ts:114-201`, its reference point mark case reduced to `gpsEventTimestamp` as the follow-up doc's item 2 suggests), plus the ref point entry's positive finite `payload.timestamp`.
- **Frozen means closed.** New recordings carry their time, so no new type is ever added to the table. The table is a record of what recordings on disk look like, like the phase marker case that already stays for recordings "no app records any more".
- **Per action, not per recording.** A stream that mixes stamped and unstamped actions reads each correctly. A session-level version flag in `session.json` would not cover a stream continued by a newer build, and costs a read of `session.json` before every pacing decision.
- **A read-side rule, not a fill.** Filling the field at load would make a guessed time look recorded, would have to run in every load path (the framework's two, the Recorder's loader, readers on older framework versions), and would copy every action of a recording. The read-side rule needs none of that.
- The Recorder's migration keeps injecting ref point entries into old streams (`recording-migration.ts:128-206`, with `timestamp: 0` when the mark had none); the frozen rule reads them exactly as the Recorder's reader does today.

### The round-trip property test

- `storage/recorded-action.property.test.ts` (`fast-check`):
  - **Round trip.** For any action `{ type, payload }` of JSON values without the key, and any positive safe integer `t`: `JSON.parse(JSON.stringify(withRecordedTime(a, t)))` gives `recordedTimeOf(...) === t`, and without the key deep-equals `a`. The input, deep-frozen, is unchanged.
  - **Precedence.** With a valid key, the key wins whatever the payload holds; with an invalid one (0, negative, NaN, a string), the frozen rule decides.
  - **Legacy equality.** For any action without the key, `recordedTimeOf` equals an oracle: today's `recorderActionTimestamp` composition, copied verbatim into the test file and never edited again. Arbitraries cover every type in the table with well-formed, missing and malformed payloads.
- One end-to-end case through the real pipeline (`test-utils/zip-round-trip-helpers.ts`): a store with the real middleware and an OPFS mock records a short stream, depth sample included, the zip is exported and read back through `loadActionsFromZip`; every action carries the time the injected clock gave at its dispatch, and each, without the key, equals what was dispatched.

## 3. Milestones

Each is one PR well under 100 files. M1 and M2 change no file on disk; M2 needs M1, M3 comes after both, and M4 waits for a decision.

### M1: the owning module and the one rule (framework only)

- Changes:
  - New `storage/recorded-action.ts`, `.md`, unit and property tests.
  - The frozen rule moves out of `replay-engine.ts` into the module; `ReplayEngine`'s default becomes `recordedTimeOf`. `extractActionTimestamp` (released) stays exported as a deprecated alias of `recordedTimeOf` (open question 6).
  - Framework tests pin every fixed string to its action creator (`startSession`, `recordDepthSample`, `recordDiagnostic`, the core's `recordGpsEvent`, `recordGpsEventBatch`, `markReferencePoint`).
  - `replay-engine.ts.md` loses its clock table (now in the module's sidecar, with the depth sample clock stated as unknown across recording ages); README and CHANGELOG entries.
- Test first:
  - Fails before: "`new ReplayEngine()` with no options waits the real gap before and after a `refPoints/addRefPointEntry`" (today `null` on both sides). "`recordedTimeOf` prefers `recordedAtMs` to the payload" (module missing).
  - Characterization, green before and after: for every action of every zip in `GpsPlusSlamJs_ExampleRecordings`, read through a range-reading source so no image is inflated, the time list equals the one the Recorder's current reader gives. The expected lists are stored as one digest per recording (action count, timed count, a hash of the list), generated with the current code before the move. The test also reports each recording's paced length against its recorded length: the size of the gap loss above. If none of the zips holds a ref point entry, a hand-built legacy stream covers that case.
- Risk: low; no recording changes. The one failure mode is a case lost in the move, which the characterization test and the legacy-equality property catch. The framework names a Recorder type string again, as a closed record of old files.
- Compatibility: old recordings pace exactly as today in the Recorder and the PhysicsDemo (both still pass their reader, which now agrees with the default); `startReplaySession` without a reader paces ref point entries again.

### M2: the apps drop their readers; the unreleased option goes

- Changes:
  - Delete `RecorderApp/src/replay/recorder-action-timestamp.ts` with its sidecar and test; `replay-mode.ts` passes no reader.
  - Delete `recordingActionTimestamp` and `REF_POINT_ENTRY_ACTION_TYPE` from `PhysicsDemo/src/replay-launch.ts`, with the sidecar and test lines.
  - Remove `timestampOf`, `ActionTimestampReader`, `ReplayEngineOptions` and `payloadEpochTimestamp` from the framework (`replay-engine.ts:52-83`, `composition/replay-session.ts:100-106`, `:332`, the barrels), all unreleased (`CHANGELOG.md:121-126`), provided no release ships them first (open question 4).
  - Rewrite the Unreleased breaking entry (`CHANGELOG.md:5-14`): replay paces the ref point entry by itself again; the option is gone.
  - A RecorderApp test holds `addRefPointEntry.type` to the framework's fixed string.
  - The follow-up doc's status: item 1 closed, item 2 folded into M1.
- Test first: the change is a removal, so its hypothesis is that it changes no pacing. Before deleting, `replay-mode.test.ts` ("waits the real gap before and after a ref point entry") and the PhysicsDemo's pacing case are rewritten to run with no reader passed; they pass on M1's framework, which shows the readers redundant; then the readers go and the tests stay green. The pin test fails if the Recorder renames the action.
- Risk: low. API removal only; nothing reaches a recording. If a framework release ships between M1 and M2, the option is deprecated instead of removed.
- Compatibility: both apps pace every recording as before; their replays can no longer drift apart, because neither has a rule of its own.

### M3: every new recording carries its time

- Changes:
  - `persistence-middleware.ts` stamps a copy (`withRecordedTime`) with the new `now` option; sidecar rules and examples updated.
  - `match-picked-zips.ts` `isBareEndSessionMarker` accepts envelope keys through `isRecordedActionEnvelopeKey`.
  - The round-trip property test and the end-to-end case of section 2.
  - Test expectations that compare a whole written action to the dispatched one take the stamp (injected clock in middleware tests; elsewhere an expectation without the key). Today 20 test files touch `writeAction`, and 26 assertions in 6 of them check its calls (`persistence-middleware.test.ts`, `recorder-store.test.ts`, `create-slam-app-store.test.ts`, `wire-revisit-correction.test.ts` and two backend tests that may not go through the middleware). The first step of the milestone counts exactly which compare a whole action.
  - `RecorderApp/src/state/action-schema.test.ts` asserts the key on every written action.
  - Framework README "Recording format" and the Recorder README bullet; CHANGELOG ("Added: every persisted action carries `recordedAtMs`").
- Test first:
  - Fails before: "a persisted action's file holds `recordedAtMs` equal to the clock at its dispatch, not at its write" (a slow backend delays the write; the stamp must not move).
  - Fails before, once the writer stamps: "a zip whose only missing file is a stamped end marker still matches its session". The bare-marker case stays as a test, for folders recorded before.
  - Guard, green before and after: "dispatching an action leaves the dispatched object unchanged", including on a replay store where the gate is open.
- Risk: high, because a recording is permanent. Every recording made after the release holds the key, so its name, unit, clock and integer form are final: changing them later means a second key and a reader for both, forever. Readers outside this repository (the core's `replayActionsFromJson`, other framework consumers) are not visible from here (open question 3). Cost: about 30 bytes per action file.
- Compatibility:
  - Old readers ignore the key: `parseActionText` keeps any object with a string `type`, the depth pack spreads it through, reducers ignore it.
  - Byte checks still hold: `complete-zip.ts` compares the first action file of a browser copy with the zip's copy of the same bytes; signed tours hash what is in the zip.
  - Old recordings: unchanged, read by the frozen rule.

### M4 (decision first): pace from the last timed action

- Changes: the engine waits, before each timed action, the recorded time since the last timed action, less the time already spent since it was dispatched (open question 2). An untimed action no longer erases a gap, and timer overshoot stops adding up over a dense stream.
- Test first: "a stream of timed actions with untimed ones between them replays at speed 1 in its recorded length, within 2 %" fails today. The check is swept over action rates from 1 to 60 per second and timer overshoots from 0 to 4 ms per wait (a fake clock with injected overshoot), so the verdict does not rest on one rate.
- Risk: medium and visible. Old recordings then replay at their real length; a walk that replayed in a fraction of its length at 1x now takes its full length. The size of that change is M1's measured gap loss.
- Compatibility: no file changes; order of dispatch is unchanged; only waiting changes.

## 4. What consumers see

- Recorder and PhysicsDemo users: after M1 and M2, nothing changes for old recordings. After M3, new recordings wait between all actions as recorded, frames and depth samples included, so they no longer skip stretches of the walk. After M4 (if taken), old recordings do too.
- Tour Viewer recordings replayed in the Recorder: new ones are paced through their `tourAuthoring/*` and QR detection stretches, which no rule paces today.
- Framework consumers:
  - `startReplaySession` and `new ReplayEngine()` pace every recording with no option.
  - New: `storage/recorded-action` (`RecordedAction.recordedAtMs`, `withRecordedTime`, `recordedTimeOf`, `isRecordedActionEnvelopeKey`, `RECORDED_AT_KEY`); the middleware's `now` option.
  - Gone before release: `timestampOf`, `ActionTimestampReader`, `ReplayEngineOptions`, `payloadEpochTimestamp`. Deprecated: `extractActionTimestamp`.
  - Unchanged: `StorageBackend`, the zip layout, `loadActionsFromZip`, `loadActionsFromEntries`.
  - A custom backend that writes only `type` and `payload` drops the time; replay then falls back to the frozen rule, which is today's behaviour.
- Anyone reading zips by hand: one more numeric key in each action file.

## 5. Alternatives considered

- **Only remove the PhysicsDemo copy by importing the Recorder's rule.**
  - For: one file, no format change, no risk to recordings.
  - Against: the PhysicsDemo would depend on an app; the RecorderApp is not a library and is not published, and the package boundaries are why the copy exists. The class stays open: every new timed action still needs a case in some reader, every new consumer still needs to know which reader to pass, and the gap loss of untimed actions stays.
  - Decides: the scenarios in section 1 are about the class, not the copy; this fixes only the copy.
- **Put the Recorder's rule back into the framework's switch.**
  - For: smallest change that removes the duplicate, and every consumer gets it with no option.
  - Against: the switch stays an open list that grows with every app's actions, and the framework keeps learning app names. M1 does take this step for old recordings, but as a closed table that M3 makes final.
- **A shared fixture list that both apps' readers run over.**
  - For: no production change.
  - Against: two copies stay; it catches drift only where both apps use the list, and a third consumer is not covered.
- **A wrapper object as the envelope.** Rejected: every existing reader drops every action of a new recording (section 2, "The shape").
- **The time in `meta` or inside `payload`.** Rejected for the reasons in section 2.
- **Fill the field at load (a migration in the zip reader).**
  - For: every reader sees one shape and reads a plain field.
  - Against: a guessed time looks recorded; it must run in every load path, old framework versions included; it copies every action. The read-side rule gives the same pacing with none of that. The framework also documents that it does not migrate old recordings (`composition/replay-session.ts:15-19`).
- **Stamp in the storage backend, or add a time parameter to `writeAction`.**
  - Against the first: the backend sees the write time, which the queue delays, and there are several implementations. Against the second: it breaks every `StorageBackend` implementer for no gain over a stamped copy.
- **A new package for the recording format.**
  - For: explicit ownership.
  - Against: the framework already owns the reader, the writer, the depth pack and the file names, and would depend on the new package anyway; a package adds build and publish work for one small module.
- **Keep depth samples and QR detections unpaced in new recordings.** See open question 2.

## 6. Open questions for the reviewer

1. **The key and its clock are permanent.** Recommended: `recordedAtMs`, `Math.round(performance.timeOrigin + performance.now())`.
   - For: monotonic inside a page, so no step from a clock correction; the same clock the depth and QR payloads use.
   - Against: it may stand still while the device sleeps, and `vi.setSystemTime` does not control it, so store-level tests need the injected clock or an expectation without the key. `Date.now()` follows the wall clock and is easy to fake, but can step. The 30 s clamp bounds the damage of either.
2. **Pace every stamped action, or keep depth samples and QR detections order-only?** Recommended: pace all of them, which is what happened live; and decide M4 (pace from the last timed action) together with it, since together they decide how long a replay takes. Answered: pace all of them, so a replay of a new recording takes as long as the walk did; a recording is replayed to reproduce what happened live, timing included.
3. **The core library's reader.** Does `replayActionsFromJson()` accept an unknown top-level key, and does it pace by rules of its own that should use `recordedTimeOf`? Answered outside this repository: the core reader converts each known action into a fresh one and ignores other top-level keys, and it dispatches without pacing, so a new key breaks nothing there and it needs no time rule.
4. **Release timing.** M1 and M2 should land before the next framework release, so that `timestampOf`, `payloadEpochTimestamp` and the Unreleased breaking entry never ship. If a release comes first, M2 deprecates them instead.
5. **The era migration.** The PhysicsDemo and `startReplaySession` replay era 1-3 recordings (old `gpsPoint` payloads, era 2 positions in another axis order) without the Recorder's migration, and nothing refuses such a file. Move the migration into the framework in a later plan, or make the framework refuse an old era?
6. **`extractActionTimestamp`.** A deprecated alias of `recordedTimeOf` for one release, then removal (recommended), or removal now as part of the Unreleased breaking changes?
7. **The corpus test's cost.** All eight example recordings in the default run (about 214 MB on disk, read by range), or the two smallest by default and all eight opt-in? Decided by M1's measured time; the default run should stay under about 5 s.

## 7. Size

- M1: about 10 to 12 files (module, sidecar, three test files, engine and its sidecar and test, barrels, README, CHANGELOG); about 350 lines of code and tests.
- M2: about 15 files, net negative (three files deleted, one function and one option removed in two packages).
- M3: about 25 to 30 files, most of them test expectations; about 250 lines.
- M4: about 4 files; about 120 lines.
- Total: about 55 to 60 files across three packages, roughly two to four working days, with M3's review the longest part because it is the one change that cannot be undone.

## Related plans

Four plans that each remove one coupling between packages or folders, written together:

- [AppFramework runtime core: one direction between `ar/`, `state/`, `visualization/` and `composition/`](2026-12-05-2107-framework-runtime-core-layering-plan.md)
- [Site origin and the printed-QR launch route: refactoring plan](2026-12-05-2107-site-origin-and-qr-route-plan.md)
- [Design system labs: import other packages by name, and check every lab import](../../GpsPlusSlamJs_DesignSystem/docs/2026-12-05-2107-design-system-labs-public-imports-plan.md)
- [Recorder review step, and the editor blocks it needs: the plan that builds on these four](../../GpsPlusSlamJs_EditorKit/docs/2026-12-06-0752-recorder-review-editor-blocks-plan.md)

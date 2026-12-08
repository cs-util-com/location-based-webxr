# replay-notes-slice.ts

## Purpose

What a replay changed in the recording it plays, for the views that say why
they show what they show. Today one note: how many recorded revisit
corrections the "Ignore loop closures" replay option dropped, which the
stats overlay's revisit row shows instead of dashes.

## Public API

- `replayNotesReducer`: mounted as `replayNotes` in
  [recorder-store.ts](recorder-store.ts.md); state
  `{ loopClosuresIgnored }`, starting at 0.
- `loopClosuresIgnored(count)`: sets the count; a value that is not a whole
  number >= 0 leaves the state as it was.
- `selectLoopClosuresIgnored(state)`: the count, 0 for a state without the
  slice.
- `ReplayNotesState`: the state type.

## Invariants

- Only a replay dispatches into it (`replay/replay-mode.ts`, at start, when
  the option is on); a live store keeps the defaults.
- Kept across `resetSlamAppState` (`RECORDER_KEEP_ON_RESET`): the note
  describes the whole replay.
- Not persisted: its prefix is not among the store's persisted prefixes, and
  a replay store records nothing anyway.

## Tests

- [replay-notes-slice.test.ts](replay-notes-slice.test.ts): the count and
  its default, kept across a reset, a bad count ignored.
- `replay/replay-revisit-correction.test.ts`: a replay with the option on
  notes the count and the stats row shows it.

# One store for every recording: leftovers - followup

Status: open. Filed 2026-12-04.

The Recorder keeps one live store and resets it per recording
([plan](2026-12-04-1144-one-store-plan.md)). These loose ends stay open.

## Test comments still describe the store swap

These test files speak of a store built per recording, or of a store swap,
in their comments or test names. The tests still pass; only the words are
out of date:

- `src/qr/qr-fused-votes.test.ts`
- `src/qr/qr-sighting-feeder.test.ts`
- `src/storage/folder-manager.test.ts`
- `src/storage/pending-exports.test.ts`
- `src/ui/navigation.test.ts`
- `src/state/recording-options.test.ts`

Suggested fix: reword them to "a new recording" or "the reset".

## Replay reading the live store is untested

During a replay, navigation, the HUD menu and the debug wheel read the live
store; before, the store swap pointed them at the replay store. Nothing can
swap it now (`store` is a `const` in `main.ts`, and the replay handlers take
no store setter), but no test drives a replay through `main.ts` and checks
what those views read. Suggested fix: a main wiring test with a mocked
replay controller and a replay entry point, asserting that the navigation
getter and the HUD menu's recording check read the live store.

## A load started before a reset can answer after it

The reset clears the unfinished sheet's `loaded`, so Start waits for the
next load. A load started before the reset can still answer after it and
set `loaded` from a read made before the reset (`refresh` in
`src/recording/unfinished-sheet-actions.ts`). One way: browser Back on the
summary dispatches `navigateTo('setup')` before the start-over, so the
sheet starts a load, then the reset starts a second; if the first answers
first, the list counts as known.

Harmless in every path traced so far: the list is the same after Stop and
packaging, and the Start tap checks the block again. Suggested fix: read
`selectRecordingCounter` before `deps.load()` and drop the answer if the
counter moved. Test: a pending load, a reset, then the load resolves; the
block stays `checking`.

## A failed start leaves Start refused with the wrong hint

`handleStartRecording` resets the store before it opens the recording
folder. A start that returns false or throws after the reset leaves the AR
session with the unfinished list unknown, and the retry is refused with
"Decide about the incomplete zips first" although nothing is undecided.
A store built at the same point behaved the same way before. Suggested fix:
when the block is `checking`, show the checking hint
(`UNFINISHED_CHECKING_HINT`) or start a reload.

## arSpaceCorrection is not covered by the keep-list check

The equivalence test checks that every slice off the designed keep-list
equals a new store's after the reset, but its script never fills
`arSpaceCorrection`, so a mistaken keep of that slice passes. Suggested fix:
dispatch one `relocalizationObserved` in the script's `record()`.

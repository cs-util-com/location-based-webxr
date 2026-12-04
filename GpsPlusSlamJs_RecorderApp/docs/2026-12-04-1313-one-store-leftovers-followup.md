# One store for every recording: leftovers - followup

Status: open. Filed 2026-12-04.

The Recorder keeps one live store and resets it per recording
([plan](2026-12-04-1144-one-store-plan.md)). Two loose ends stay open.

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

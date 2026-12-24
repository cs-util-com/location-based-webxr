# scene-keeper.ts

## Purpose

The scene of the page on its way to and from the disk: which one is open, the takes a page left behind, keeping a take, what is handed over, and a new scene.

## Public API

- `createSceneKeeper(options) -> SceneKeeper`
  - `open()` - the last scene of this phone. Never rejects: the page's state says `open`, `busy` (another tab has it) or `failed` with the reason.
  - `scene()` - throws while no scene is open.
  - `offerNext()` - offers the next take that was left behind, unless one waits already; says whether it did.
  - `saveScene()`, `saveLog()` - write in order and return at once. A write that fails is told as `trouble`.
  - `keep()`, `exportInAr()`, `saveFile(kind)`, `newScene()`, `writeAgain()` - none rejects; each says what came of it in the page's state.

## Invariants & assumptions

- **A take counts as kept only when all of its files and the scene that names it are on the disk.** Until then it waits, and a failure puts it back to waiting.
- A take without any voice is refused by `keep`, whatever the page showed.
- Folders in which nobody ever spoke are deleted when a scene opens. What cannot be read but holds something stays, and the page says how many there are.
- `newScene` is refused while any take waits for a decision: the old scene would hide it. The log is written before the new scene opens. The old scene stays on the phone; no page lists it yet.
- The log can be saved also when no scene opens.
- After `open()` the scene can name a take whose files are gone. That is no reason not to open it: `scene().read()` gives `null`, and the take is shown as missing.

## Example

```ts
await keeper.open();
await keeper.keep();
await keeper.saveFile("zip");
```

## Tests

- `theater-director.test.ts` - on the scene's real files over a disk in memory: opening, takes that were left behind, keeping and its failures, the zip's content, the log alone, a new scene and when it is refused.

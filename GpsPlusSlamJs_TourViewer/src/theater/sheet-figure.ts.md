# sheet-figure.ts

**Purpose:** a figure of the play from a picture that is a whole sheet of poses. Somebody who has such a sheet from an image AI can choose it as it is, without the character maker.

## Public API

- `figureOfSheet(file, { spawn, signal, onFound }) -> Promise<{ made, poses } | null>`
  - `spawn` starts the Worker of the cut (`spawn-cut-worker.ts`).
  - `made` is what `makePicture` gives, `poses` is 4 or 8.
  - `null`: it is not surely a sheet of one character, or `signal` called it off.
  - Rejects when the cut broke down: no Worker, a crash, an error in it, or no result in 30 seconds.

## Invariants

- **Without a sure yes the picture stays whole.** The cut must find exactly four figures, or four above four, and `isOneCharacter` (`pose-sheet.ts`) must know them for one.
- What is made is the same as from that sheet saved in the character maker: the steady body, the three mouths, and the back where there is a lower row, also when what it holds may be in the wrong hand. It is not saved among the characters.
- A picture higher than wide, of a kind that is not known, or with more dots than the device can take is not cut at all: no Worker is started.
- A picture of more than 2048 x 2048 dots is made smaller first. The cut of a phone's photo of twelve million would take many seconds. Eight poses as large as a figure is kept are no more than that.
- Real transparency and an even background both work, as in the cut. The figure has nothing behind it then.
- The Worker ends with the call, however it ends. One that has no result after 30 seconds is ended, too: a phone may have stopped it, and the page would read the picture for good. How long the cut takes on a slow phone was not measured; one that needs longer leaves the picture whole.

## Example

```ts
const cut = await figureOfSheet(file, { spawn: spawnCutWorker, signal });
const made = cut?.made ?? (await makePicture({ picture: file }));
```

## Tests

`sheet-figure.test.ts`, with the real cut and without its thread: sheets of one and two rows, on white and cut out; four people, somebody with a cape, three and eight in a row; calling off; a cut that breaks down, and one that does not answer. `playwright-tests/theater-cast.spec.js` - a drawn sheet of two rows in a browser.

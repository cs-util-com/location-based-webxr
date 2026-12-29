# ar-bring-file.ts

## Purpose

A file chosen on the phone for a new item in AR: the picker, the check and the reading, the tour and its draft, and the place at the ring.

## Public API

- `createArBringFile(host, { pick, smaller?, videoLookOf? }): ArBringFile`
  - `choose(kind)`: opens the picker and carries the file through. Settles once the outcome is said, and never rejects.
- `PHONE_FILE_MAX_BYTES`: 64 MB.
- `NOTHING_CHOSEN`: what a cancelled choice says.

## Invariants & assumptions

- **The camera view may end behind the file picker.** The visit is noted before the picker opens. When it still runs once the file is there, the item stands at the ring as the ring is then. When it is over, or is another one, the file stays in the tour and in the draft, and the page says how to place it ("Start creating again" only while no visit runs). A ring that takes no item does the same, with the page's own reason: the file is not lost for it.
- **The file goes the desktop editor's way** (`editor/tour-files.ts`): its kind, its limits, a picture's metadata taken out, a model's safety and size, a video's poster.
- **What is made smaller here.** A picture, by the editor's own step (`picture-step.ts`), at once and on the page: it is small and needs no more than a canvas. A sound and a model keep their file: their optimizers bring a Worker with its encoders and hold several copies of the file, on a phone that draws the camera at the same time.
- **The limit.** 64 MB for each file. It is held in memory, copied when the tour is saved, and every visitor loads it on a mobile connection: at 20 Mbit/s that is half a minute. 64 MB are about 30 s of film at 17 Mbit/s (Full HD) and about 10 s at 50 Mbit/s (4K), so a creator who films in 4K meets it first. It is an estimate, not measured on a phone; a phone that runs out of memory while saving would lower it.
- **A refused or cancelled choice leaves nothing behind**, in the tour or in the draft, and is said.
- No file is asked for or taken while the question about earlier unsaved work is open: "Delete it" would take the file away with the rest.
- A file the tour holds already is used, not added again: files are told apart by their bytes. A video keeps its poster then, since another browser makes another one; one that has none gets the new one, with its own record said again so that the poster is known to be the video's.
- The tour is asked again after the reading: a save that landed meanwhile leaves out a file nothing used, and such a file is added like a new one. A save still running then leaves it out too when it lands, so a file that waits in the tour is looked at once more when no save runs, and added again when it is gone; no room for it then is said. A placed one needs no second look: the save keeps what an item came to use (`tour-document-save.ts` `leftOut`).
- A copy that found no room on the phone is said here for a file that waits; for a placed one the placement says it.
- A model is loaded once to be measured and freed at once.
- Of two pickers opened one after the other only the newer one's end counts.

## Example

```ts
const files = createArBringFile(host, { pick: createFilePicker(root).pick });
void files.choose("video");
```

## Tests

`ar-bring-file.test.ts`: each kind with the visit still running, over, and another one; a cancel, each refusal, the limit before the file is read, a smaller picture, a file the tour has, no surface, no room, the open question, another tour, two pickers, a save that began before the choice and lands, fails, or lands after another tour was opened. `playwright-tests/ar-add.spec.js` runs each kind's reader in a browser.

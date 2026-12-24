# scene-writes.ts

## Purpose

How a scene writes: a file that is written again and again keeps the newest text, and a disk that refuses is told once.

## Public API

- `newestFile(write) -> NewestFile`
  - `save(text)` - resolves when this text or a newer one is written. Rejects when the write it waits for fails.
  - `flush()` - the same for the last text given; nothing to do when that is written.
- `watchWrites(files, log, onTrouble) -> { write, forget }`
  - `write(path, data)` - one whole file. Rejects with an `Error` when it fails.
  - `forget(path)` - nobody will write this file, or those in this folder, again.
  - `onTrouble(error)` at the first failure, `onTrouble(null)` when nothing that failed is missing any more.

## Invariants & assumptions

- A `NewestFile` writes one at a time. An older text never lands over a newer one, however long its write takes, and texts that are out of date before their turn are left out.
- Nothing is tried again by itself. A failed text is written by the next `save` or `flush`.
- A failure is logged once for each file (`write failed`), and once that all are there (`writes work again`). A full disk refuses a file every second.

## Example

```ts
const { write } = watchWrites(files, log, showTrouble);
const scene = newestFile((text) => write("scene/scene.json", text));
await scene.save(JSON.stringify(document.scene));
```

## Tests

- `scene-writes.test.ts` - with a disk that ends its writes when the test says so: order, the answer, a failure made up for; one word for many failures, and none left over for a folder that was given up.

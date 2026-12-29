# `recording/walk-pieces.ts`

## Purpose

What the calculation of the exact photo positions needs of a finished recording, read from its zip on the disk: the pieces of the walk, how each photo was recorded, and the projection the photos were taken with.

## Public API

- `readWalkPieces(zip, signal, onFault) -> Promise<WalkPieces>`
  - `{ kind: 'pieces', pieces, projection }`: for each piece its photos' entries in the zip (`files`) and their recorded poses and parts (`shots`), in walk order.
  - `{ kind: 'none', why }`: nothing to calculate, with a reason for the log: no depth and so no lens, no usable photo, a lens that changed or does not fit the photos' shape, or coordinates that changed on the way (a tracking restart, a loop closure or a relocalization). The splat page refuses such a recording too.
  - `onFault(what)`: the first thing that was not read as it was recorded, told once and at once, while the rest is still read: the page can die or be left meanwhile. An action whose text does not have the checksum of the zip's list, an action its reader skips, or a photo that a capture names and the zip lacks. It puts the zip in doubt; that a walk has no pieces does not. A read that ended early (coordinates or a lens that changed) tells only what it met until then.
  - Rejects when the zip cannot be read, and on a stop.
- `readPiecePhotos(zip, files, signal) -> Promise<Blob[]>`: the photos of one piece, in that order. Rejects when one is missing, and on a stop.

## Invariants & assumptions

- **The same pieces as the splat page's:** which photos count (`selectWalkCaptures`), where the walk is cut and which photos are held out (`planWindows` with `WALK_WINDOW_DEFAULTS`), which depth sample gives the lens and whether it fits the photos (`ar/walk-lens`) are the framework's. A stored piece fits only a piece of the same photos and the same held-out ones.
- **Never the whole zip in memory:** the actions are read one after the other and only the captures and the first lens are kept, since the depth points of a long walk take hundreds of megabytes as objects. Photos are read one piece at a time.
- The recording lies at the top of the zip, as the recorder writes it, so an entry's name is also the name its capture gave the photo.
- Reads are bounded by the framework's archive caps for recordings.

- **The checksum of each action is looked at here,** since zip.js does not do it when it reads: one wrong letter can leave an action that is still JSON and only says something else. The photos' bytes are not checked, as nothing here reads them.

## Example

```ts
const walk = await readWalkPieces(file, signal, (what) => noteDoubt(what));
if (walk.kind === 'pieces') {
  const photos = await readPiecePhotos(file, walk.pieces[0].files, signal);
}
```

## Tests

`walk-pieces.test.ts`: every photo with its pose and part, a long walk cut with shared photos at the seam, a missing photo, each reason for none, no fault in a whole walk with or without pieces, a damaged action that is no JSON or another action, a missing photo named, the first fault alone told, a file that is no zip, a stop, and the photos of one piece.

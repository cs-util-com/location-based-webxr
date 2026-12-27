# own-looks.ts

## Purpose

How those look whom this page does not paint itself: as their own picture, or, when that is missing or broken, as an outline with their name.

## Public API

- `readLook(source, name, figure | undefined) -> Promise<Character>` - one of them, once. Never rejects. For a card of the start page.
- `createOwnLooks({ read, decode, log, onRead }) -> OwnLooks` - those of the play that is open, for AR. None of it throws.
  - `of(figures, actor)` - its look, the same object as long as nothing of it changes; `"reading"` until its picture is there or is known not to be; `undefined` for one that this page paints itself.
  - `hold(cast)` - reads the pictures of all in `cast` and lets go of the others.
  - `onRead` is called when a picture is there, or known not to be, and somebody still wants it.
- `PictureSource` - `{ read(figureId), decode(file, figure), log }`; `read` gives `null` where there is no file.

## Invariants & assumptions

- **A picture that cannot be drawn never takes the figure away**, and never makes it somebody else: it is an outline as tall as the figure, with the crown and the neck where the figure has them, so its takes play as they were acted. The log says why.
- An actor whose figure the play does not even describe is an outline as tall as a person.
- A picture is read once as long as it is held, for it never changes. Another height or neck makes another look of the same pictures.
- The pictures are held outside of the store: they are a resource, not state. A figure with three pictures of 512 x 1024 dots takes 6 MB here, and 8 MB more as textures.

## Example

```ts
const looks = createOwnLooks({ read, decode: device.readFigure, log, onRead });
looks.hold(scene);
const look = looks.of(scene.figures, actor);
if (look !== "reading") device.createFigure(actor.libraryId, look);
```

## Tests

- `own-looks.test.ts` - who is painted, read, missing, broken and unknown; reading once; the same object until something changes; letting go while it is read.
- `scene-player.test.ts`, `scene-cards.test.ts` - where they are used.

# ar-new-item.ts

## Purpose

What an item added in AR starts as. It asks the desktop editor's own makers (`editor/new-pin.ts`, `editor/new-file-item.ts`), so that an item starts alike on both pages, and takes the place they give it away again: in AR the ring gives it one.

## Public API

- `arLongText(stations)`: a new long text (`UnplacedItem`) with the editor's starting title and body.
- `arFileItem(stations, source)`: an item made from a file of the tour, `{ item, liftM }`. `liftM` is how far its pose stands over the ground: a picture's and a video's pose is their middle, a sound's and a model's their foot. It is worked out from the picture's own size, for a video from its poster's (`VIDEO_DEFAULT_ASPECT` without one) plus what the screen has under it (`SCREEN_FOOT`, `kinds/video/video-look.ts`).

## Invariants & assumptions

- The number in a new item's name counts the items of the whole tour: the station it will join is not known before it stands.
- No result has a `geo` or a `station`.

## Example

```ts
host.place(arLongText(tour.manifest()?.stations ?? []));
```

## Tests

`ar-new-item.test.ts`: a video's height with and without a poster, none for a sound and a model, and no item has a place. `ar-add-list.test.ts` presses each row and reads what is placed; `ar-bring-file.test.ts` reads a picture's height over the ground.

# ar-late-pictures.ts

## Purpose

The small pictures in the list of the tour's files. A tour can hold many large ones, and the list shows a few at a time.

## Public API

- `latePictures(scroller, read): LatePictures`:
  - `show(box, path)`: puts the picture at `path` into `box` once `box` is in sight of `scroller`. Until then, and when it cannot be read, `box` keeps what it holds.
  - `letGo()`: nothing more is read, and the object URLs are revoked.

## Invariants & assumptions

- One is read at a time.
- Without an `IntersectionObserver` each is asked for at once, still one after the other.

## Example

```ts
const pictures = latePictures(body, host.readFile);
pictures.show(thumb, asset.path);
pictures.letGo();
```

## Tests

`ar-late-pictures.test.ts`; `ar-add-list.test.ts` through the list.

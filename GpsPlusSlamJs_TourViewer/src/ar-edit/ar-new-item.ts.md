# ar-new-item.ts

## Purpose

What an item added in AR starts as. It asks the desktop editor's own makers (`editor/new-pin.ts`), so that an item starts alike on both pages, and takes the place they give it away again: in AR the ring gives it one.

## Public API

- `arLongText(stations)`: a new long text (`UnplacedItem`) with the editor's starting title and body.

## Invariants & assumptions

- The number in a new item's name counts the items of the whole tour: the station it will join is not known before it stands.
- No result has a `geo` or a `station`.

## Example

```ts
host.place(arLongText(tour.manifest()?.stations ?? []));
```

## Tests

`ar-add-list.test.ts` presses each row and reads what is placed.

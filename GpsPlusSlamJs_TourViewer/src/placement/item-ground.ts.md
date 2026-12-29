# item-ground.ts

## Purpose

Keeps where the ground meets an item (the record's `groundM`: how high over the item's pose the ground stands) true when the item is edited. Used by the edits in AR and on the desktop.

## Public API

- `withGround(item, groundM)`: the item with that ground; `null`: it stands in none, and the field is absent.
- `posedInGround(item, geo)`: the item at a new pose. Where only its height changed, the ground stays and the item rises out of it or sinks further. Moved elsewhere, it takes its depth along.

## Invariants & assumptions

- An item without the field never gets one here, so an untouched item stays equal to its file.
- A ground under the item's lower edge hides nothing, so nobody has to take the field away once an item is lifted out.
- Heights are the world's metres. In a folder drawn larger, where `groundM` counts in the item's own metres, a height changed on the desktop shifts the cut by the folder's scale too much; the edits in AR allow for it.

## Tests

`item-ground.test.ts`; through the document: `../tour-document-stations.test.ts` ("itemsGrounded").

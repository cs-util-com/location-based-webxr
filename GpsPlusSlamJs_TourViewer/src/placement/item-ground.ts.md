# item-ground.ts

## Purpose

Keeps where the ground meets an item (the record's `groundM`: how high over the item's pose the ground stands) true when the item is edited. Used by the edits in AR and on the desktop.

## Public API

- `withGround(item, groundM)`: the item with that ground; `null`: it stands in none, and the field is absent.
- `posedInGround(item, geo, scale)`: the item at a new pose, given by a hand that sees no ground (the desktop editor's). Raised where it stands, it comes out of the ground. Lowered, or moved elsewhere, it takes its depth along. `scale`: how many of the world's metres one of the item's own is (`itemScale`).
- `HeightEdit`, `keepsHeight(item, edit)`: a height given to an item, the ground's or one typed `byHand`, and whether it leaves the item as it is. On the ground's height an item still in the ground is not as it should be.
- `resizedInGround(item, by)`: the item drawn `by` times as large by such a hand. Made smaller, no less of it shows than before: a ground over its pose comes down with its size.
- `onItsGround(item, scale)`: the item out of the ground, for a view that lies on it: a cut there would hide all of it. A pose under the ground is raised onto it, one over it stays.
- `deepestM(heightM)`: how deep an item of this height may be pushed into the ground; `LEAST_OVER` (a tenth of it) and `LEAST_OVER_M` (5 cm) stay over it.
- `seenOverGround(item, topM, scale)`: the item for a view that reaches only `topM` over its pose, raised where the ground would leave less of it than `deepestM` does. The ground stays where it is.
- `itemScale(stations, item)`: how much larger than its own size the folders of an item draw it; 1 where it is in none of `stations`.

## Invariants & assumptions

- An item without the field never gets one here, so an untouched item stays equal to its file.
- A ground under the item's lower edge hides nothing, so nobody has to take the field away once an item is lifted out.
- Heights are the world's metres, `groundM` counts in the item's own.
- A height is put right on the desktop by metres, for GPS is that far off, and the item is drawn whole there. A ground that stayed would lie over all of it: no visitor would see the item, and its author nothing wrong. The price: raised and lowered again by hand, an item is out of the ground; an undo brings its depth back.
- A place less than 1 mm off is the same: a pose read back from its station's frame is off by about a micrometre.
- A station or a folder raised as a whole by hand raises each of its items by this rule. One that a visit's settle raises does not: the ground's height is corrected with it.
- An item that its raised folder brings out of the ground gets an entry in the document, and so a record in the draft: the folder's own record holds no depth. The folder's other items get no entry; their records, which hold their place, are written as at every move of a folder. A folder that is resized leaves the depths as they are.
- Known gap: an item in a story, raised with its station or alone, keeps its depth.
- Known gap: how high a picture reaches depends on its look and its shape. A cut-out stands on its pose and a plain or framed picture hangs around it, so one pushed in deeper than half its height is hidden once it is switched to those.
- The format takes no ground more than 500 m from the pose. One that would lie farther below is left out.

## Tests

`item-ground.test.ts`; through the document: `../tour-document-stations.test.ts` ("itemsGrounded"), `../editor/editor-session-stations.test.ts` ("a folder raised with items that stand in the ground").

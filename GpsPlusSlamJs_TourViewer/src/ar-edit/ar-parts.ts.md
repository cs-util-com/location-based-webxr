# ar-parts.ts

## Purpose

Where the controls of a selected item lie in AR (the 3D editor's ring with knob and dots, and the height handle), and which of them a finger meets. The layout and the hit order are the editor's (`src/editor3d/gizmo-maths.ts`); this file only chooses their sizes for a view from eye height.

## Public API

- `arParts({ view, groundY, pose, shape, turns, sizes, lifts, held, keepHandle, side })` -> `ArParts`, or null for an item behind the viewer. `turns`, `sizes` and `lifts` say whether the item has the knob, the dots and the height handle (`ar-item.ts`; the last two hold unless told otherwise). `held` is the gesture that is on, `keepHandle` the handle's place to keep meanwhile, `side` the side it stood on last.
- `handleSpot(view, parts)`: the handle in the world, facing the viewer; null while the item is off the screen.
- `touchTargetAt(view, parts, pointer, itemAt)`: what a finger comes down on.
- `AR_PARTS`: the sizes.

## Why these sizes (412x915 px, 62 degree lens, eye at 1.6 m)

- **Ring radius: 0.625 times the size as in the editor, held between 90 and 150 px.** The editor's least radius of 1.25 m puts every dot off the screen 2.5 m away. Ten metres away a ring of 90 px is a flat ellipse of about 90 by 15 px; smaller, its dots cannot be told apart.
- **A dot within 48 px of the knob is not shown.** The knob passes a dot at 10 px ten metres away. All dots do the same, so none is missed; at least two stay.
- **A ring that is seen flatter than a tenth of its distance has no knob and no dots** (about 6 degrees: an item on the ground beyond 16 m, or one in the air about as high as the eye). A few pixels there would turn the item halfway round. A twist and a pinch do the same anywhere on the screen.
- **Grip 48 px** for the knob, the dots and the handle, in place of the drawn 42 and 30 px.
- **The handle stands above the highest place the knob can take**, whichever way the item faces, so the two never cover each other. Its height over the item's base stays the same while it is lifted, so it goes with the finger.
- Ten metres away a knob that points at the viewer or away from them reaches over the ring's middle: a finger there turns the item. A finger anywhere else on the screen still moves it.
- Ten metres away one px at the ring's side is about 3 degrees for the knob; a twist is the better way to turn there.

## Invariants and assumptions

- While a value changes only the part that sets it is shown. While a dot is dragged the ring grows with the size from where it was, so the dot stays under the finger; on release the ring takes its usual size.
- The handle is there only while some of the item is on the screen, and is then moved in from the screen's edge. Else a finger at the edge would lift an item nobody sees. A lift that is on keeps its handle.
- The parts lie on the ground, not on the lifted item. Which ground: `ar-ground.ts`.
- A part the item does not have is not there for a finger either: a finger on its place is on the item.

## Tests

`ar-parts.test.ts`: knob, dots and handle at 2.5, 6 and 10 m for every direction the item can face; the handle against the knob over random places, sizes, heights and tilts; the side it stands on; no handle for an item off the screen; what is shown while a value changes; an item without dots or without a handle; a ring as high as the eye.

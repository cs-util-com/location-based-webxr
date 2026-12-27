# picture-background.ts

## Purpose

Notices that a picture has something behind its figure, and takes an even colour away. Works on plain pixels.

## Public API

- `behindOf(picture) -> "none" | "plain" | "busy"` - never throws. `none`: the figure is cut out. `plain`: one even colour. `busy`: anything else.
- `withoutBehind(picture) -> Pixels` - a new picture without that colour. Throws with words to show where there is none (`behindOf` is not `plain`) and, as a `CutError` of `../characters/sheet-cut.ts`, where no figure is left or nearly all of the picture is one.

## Invariants & assumptions

- **Only the picture's edge is asked**, and not the lower one: many figures stand on it. A picture whose edge is covered by less than 60 % is cut out; a hand or a hat may touch it.
- The colour is even when 90 % of the edge is within 28 steps of its median in every channel.
- **The cut is the character maker's** (`cutBackground`): it fills from the edge, so the same colour inside the figure stays, and the edge is soft. Its rule for a grey shadow on the ground is used only where the ground is light grey itself: before a green wall it would take a white coat away.

## Example

```ts
if (behindOf(pixels) === "plain") show(withoutBehind(pixels));
```

## Tests

- `picture-background.test.ts` - a cut-out figure, white, green and dark walls, a garden, a white coat before a wall.

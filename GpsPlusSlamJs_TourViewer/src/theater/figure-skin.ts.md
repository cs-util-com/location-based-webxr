# figure-skin.ts

## Purpose

One connected mesh over a figure's picture, and how much of each bone's movement every point of it takes.

## Public API

- `createSkin(ground, skeleton, seam = SEAM) -> FigureSkin`: places, triangles, up to four bones with their shares for each point, what slides in a turn, and `soles`, the lowest places of the figure.
- `FigureSkin.seams`: triangles that may fold but not tear, since a limb that passes lies over them. Only `step-skin.ts` sets them.
- `FigureSkin.legLayers`: how far before or behind the body each point of the legs and of the clothes over them lies. Only `step-skin.ts` sets it.
- `BONE`, `BONES`, `MOST_BONES`: the numbers of the bones. Nothing throws.

## Invariants & assumptions

- Nothing is cut out and nothing is painted: the picture stays one texture. An arm that lies on the body is one surface with it.
- Each cell belongs to the bone it is nearest to inside of the outline, so a hand beside the hip does not pull the hip. Those shares are then made soft over the mesh, which never leads across a gap.
- A square of the mesh is 4 cells wide. Where it would reach over a gap it is cut into squares of 2: a slit of 3 cells (1.3 % of the height) and more is always open, one of 2 sometimes, one of 1 never.
- Where a square of 4 lies beside squares of 2, the point in the middle of its side is tied (`ties`): it stays half way between the two ends, or the bent mesh opens there and the background is seen as a thin crack. Its shares are the mean of theirs too, so that the small squares beside it are not pulled more than the rest.
- A small square with nothing but the soft edge of the picture in it hangs on the squares it lies beside. In a slit it is there twice, once for each side, so the two stay apart and neither is cut off like stairs. Those squares come last in `index`, from `firm` on, and no movement is held back because of them.
- A seam is as long over small squares as over large ones: what a point keeps of its own share goes by how wide its squares are. When it went by steps of the mesh, a seam was half as long beside a gap, where an arm pulls most.
- Three corners of a triangle: its right angle, the one beside it, the one over or under it. `strainOf` relies on it.
- What follows from the picture alone is measured once for each `ground`.
- Seams of 0.02, 0.035, 0.05, 0.06, 0.07, 0.1 and 0.12 of the height were tried on the king, a robot, arms far from the body and a spear across it. Up to 0.035 an arm goes only half as far before it folds, so everything looks stiff; from 0.1 on a spear across the body turns wavy and the king's sleeves swell. 0.06 is the middle of what looks right.

- The head is one piece down to where it ends: its share is stretched so that all of its seam lies below, in the neck and the top of the chest, with the beard. That seam is 0.12 long. With 0.06 and 0.09 a head that turned folded the neck beside it. The share from which on all is head was tried from 0.2 to 1: from 0.5 on the soft part reaches up into the face again.
- `held` has for each thing in a hand how much of its stiff movement a point takes. Every triangle that has any of the thing or of the hand in it takes all of it. From there it goes down to nothing over 0.16 of the height along the mesh, which is where the picture stretches. `beside` marks those triangles.
- That way was tried from 0.06 to 0.25 with a spear over a body and with an axe and a knife over two legs. Up to 0.12 the arm with the spear turns by 10 degrees and less, and the free arm hardly at all. From 0.2 on a leg that does not touch the thing is pulled along. Where a thing hangs free beside the figure it makes no difference.
- Two things beside each other share what is between them.
- What stands on the ground is never a held thing, nor what goes with an arm past the tip of it: a staff neither lifts the figure nor lets it sink. An arm whose own hand is free does stand where it reaches the ground, whatever the other one holds.
- What slides in a head is measured by the widest of it, for all of its rows alike: a brim that slides by its own width twists the hat on it.

## Example

```ts
const skin = createSkin(groundOf(pixels), skeleton);
```

## Tests

`figure-skin.test.ts`; how stiff a head stays and what stands on the ground in `figure-stiff.test.ts`; bent in `figure-player.property.test.ts`.

# sheet-align.ts

**Purpose:** turns the four or eight found poses into frames of one size (`cellW` x `cellH`), standing on one baseline, and lays frames out as one sheet.

## Public API

- `alignFrames(cut, w, h, runs, s, owner?): { frames, scale, bottom? }`.
  - With `owner` (poses whose columns overlap; 1-based pose per pixel) a frame and its leg anchor read only the pose's own pixels; without it, everything in the pose's columns.
  - Each pose is centred on its leg anchor: the median figure column in its bottom quarter, so a raised arm does not shift the body.
  - One common scale for the first four: the largest that fits the tallest pose in 92 % of the cell height and the widest half-extent in 47 % of the cell width. A lower row has no say in it, so the first four are what they are without one.
  - `bottom` (`BottomRow`), for eight poses: the frames of back, step, raised and hurt, each at the scale at which its **body** is as tall as that of the first pose. The body is measured from the feet to the crown (`findHead` of `../theater/head-finder.ts`), so a weapon above the head does not count.
    - A weapon that touches a large head is taken for its crown. Then crown and neck disagree by more than 3 %, and the height of the neck decides, or that of the shoulders where the head sits on them. Where the two are not seen by the same thing, as with an arm before the neck, or neither is seen and the drawing is more than 3 % taller than the back, it is taken to be as large as the back beside it, which stands as the first pose does.
    - A factor beyond 1.35 either way is a crown that was not found, not a size: the drawing gets the scale of the first four.
    - What sticks out may use the cell up to 1 % below its top. A drawing that does not fit is made smaller alone, and `sizes` says by how much: 1 for as tall as the first pose, 0.8 for four fifths of that. Who draws it larger by 1 / size has the same figure again. The other drawings do not get smaller. A size says nothing of how large the drawing was in the sheet: the figure's height in its cell divided by it is that of the first pose where the body was seen, and the sheet's own ratio (0.91 of the first, say) where it was taken to be as large as the back. `sizes` never goes below 0.1 (`SMALLEST_SIZE` of `character-record.ts`), the least that a record takes: what sticks out farther makes the figure smaller than the first pose.
  - The feet stand at 96 % of the cell height.
- `composeSheet(frames)`: the frames side by side as one image; throws on no frames or frames of different sizes.

## Invariants

- The first four frames share one scale, so they keep their relative sizes (a smaller pose stays smaller and is warned about by the check).
- Uses `drawScaled` from `rgba-image.ts`; pure.

## Tests

`sheet-align.test.ts` (four frames of the cell size, a common baseline, the fit limit reached in height or width, `composeSheet` layout and refusals). `sheet-two-rows.test.ts`: a lower row (as tall, with a tall weapon, a weapon at the head, also of broad figures without a neck, drawn smaller or larger, and what a size says and what not). `sheet-crowded.test.ts`: no pixel of a neighbour in any frame, and the same bytes with and without an owner map that says the same.

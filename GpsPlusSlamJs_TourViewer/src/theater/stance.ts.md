# stance.ts

## Purpose

Whether another drawing of a figure stands as the first one does, so that the skeleton of the first can bend it.

## Public API

- `stanceOf(first, other, layout) -> { share, fit }`: what both outlines cover of what either covers, 0 to 1, without the head, and how `other` was laid over `first`. `layout` says where the head of the first is, in parts of its picture.
- `SAME_STANCE`: from this share on it is the same stance. `AS_IT_IS`: the fit that changes nothing.
- `CellDrawing`: a picture as the cut keeps it (legs in its middle), the row of its feet, and how many pixels of the first drawing one of its own is. Nothing throws.

## Invariants & assumptions

- A shift and a difference in size of up to 5 % are undone first, by steps from 2 % down to 0.25 % of the height.
- The head of the first drawing and 3 % around it do not count: another face has other hair and another mouth. Of each row only the piece nearest to the neck is head, so a staff beside it counts.
- What one drawing covers counts as shared when the other covers something within 1.5 % of the height. Without that a thin staff that is 5 degrees off counts as a missing staff and another one: 0.85.

## How the threshold was chosen

Drawn sheets went through the maker's cut. The first number is a figure of plain boxes with a staff (`grid-sheet.ts`), the others are the strike and the cast of a guard with a sword (`drawGuardSheet` of `character-sheet.js`).

- Another face: 1.00; with small lines at the weapon: 0.98; 0.98.
- 3 % aside or higher, 3 % larger or smaller, with lines: 0.97; 0.98 and 1.00.
- Free arm turned by 5 degrees: 0.99; 0.97 and 0.99. By 10: 0.96; 0.94 and 0.96. By 20: 0.93; 0.89 and 0.90. By 40: 0.91; 0.84 and 0.86.
- Arm with the weapon turned by 5 degrees: 0.92; 0.95 and 0.96. By 10: 0.89; 0.86 and 0.86. By 20: 0.84; 0.84 and 0.80. By 40: 0.77.
- A lunge: 0.78; 0.56. Older casts with an arm up: 0.82; 0.63. Older guards: 0.81; 0.73.

By eye, with everything bent: up to 10 degrees nothing is seen. A free arm that is 40 degrees off is still whole and only hangs elsewhere. With the weapon 20 degrees off the figure is whole too, but the strike ends beside the body and no longer across it, and the arm jumps when the drawing changes. A lunge that is bent stays a lunge that sways. So the line is between 0.855 (10 degrees) and 0.82: 0.84.

What would reverse it:

- 0.83 to 0.85 change only the cases at the line (the weapon 20 degrees off, the free arm 40). At 0.87 a weapon 10 degrees off is no longer bent, at 0.82 the older cast of the figure of boxes is.
- The 1.5 %: with 1 % the same cases are 0.857 (weapon 10) and 0.82 (older cast), with 2 % 0.91 and 0.83. The threshold holds for both. With 3 % a lunge has 0.83, which leaves no room.
- Two painted sheets were measured: strike, cast and guard with another face alone gave 0.995 to 1.00, so any threshold up to 0.99 bends them. A guard that also had its free hand closed and lower, its feet wider and its body a little turned gave 0.91. By eye it is whole when bent, and only its feet and its hand jump when it takes over, so it is on the right side. A threshold above 0.90 would show it as it is, and with it the drawn weapon that is 10 degrees off.
- A coat or a cape that is painted anew in each drawing lowers the share without another stance.

## Tests

`stance.test.ts`: one table of these cases.

# pose-sheet.ts

**Purpose:** whether what was cut from a picture is one character in several poses. A page that cuts a sheet without asking has to know it: a group photo with four people in a row is cut just as well.

## Public API

- `isOneCharacter(cut) -> boolean` - `cut` is what `analyzeSheet` gives (`frames`, `check` and, where there is one, the lower row).

## Invariants

- **Only a sure yes is one.** What it does not know is "no", and the picture stays whole.
- Four pictures of one character are nearly the same. Head and body of those that talk, and all of the one that points, differ from the first in at most 0.3 of the figure.
  - Measured: two real sheets differ in 0.00 to 0.03 (body), 0.02 to 0.06 (head) and 0.08 to 0.16 (pointing); `cut-settings.ts` says that painted ones reach 0.18 in the body. Four different people: 0.59 and more in the body, or 0.3 and more in the head where the heads have other shapes. The same person with other trousers in the last picture: 0.36 there.
- **In one uniform only the head says who is who.** The crown with the hair (the upper tenth of the figure) and the face (the tenth under it) of those that talk keep at least 0.7 of the colours that the first has there, each for itself. The tenths begin at the top of each picture: whoever nods has the head lower.
  - Measured, the lower of both: two real sheets 0.95 and more; drawn ones 0.91 and more, 0.78 with a mouth that is open over 0.3 of the head, 0.71 with one over 0.4, 0.82 with a nod by 0.02 of the height. Four who differ only in the skin: 0.27 to 0.42, or 0.62 where the skins are near to one another; only in the hair: 0.21 to 0.62, or 0.68 for black beside dark brown.
  - The tests hold for any limit from 0.63 to 0.77.
- The lower row has the colours of the upper one, in at least 0.75 of the figure. Measured: 0.96 to 1.00 for one character, 0.57 for a knight under an orc. The back is not asked: hair or a cape can hide all that is seen from the front.
- In one row nothing may divide a figure across its middle half. `sheet-rows.ts` takes some sheets of two rows for one, and then each picture has two figures, one above the other. A figure in white shorts on white is a "no" with them.
- Pure, works on any size of the frames. About 0.1 s for eight frames of 512 x 1024 on a desktop.

## Not told apart

- Two characters of the same clothes, one in each row, also with another skin or hair: the figure gets the back of the other.
- Four in one uniform where only the last has another skin or hair. The one that points keeps no more than 0.77 of the colours of the head in a real sheet, as its arm comes in there; such a stranger has up to 0.80.
- Four in one uniform with heads so large (0.45 of the height), or so small (0.13), that skins near to one another are too little of what is compared.
- Four copies of one figure count as a sheet of it.
- Two rows that touch in all four columns.

## Example

```ts
if (isOneCharacter(await client.cut(file, {}))) useAsCharacter();
```

## Tests

`pose-sheet.test.ts`: sheets of one and two rows, on white, on grey and cut out; wide open mouths and a nod; a family, a team, one outline in other clothes, one stranger beside three alike; four in one uniform with other skin or other hair, in one row and in two; a second character in the lower row; two rows that were taken for one.

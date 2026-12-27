# pose-sheet.ts

**Purpose:** whether what was cut from a picture is one character in several poses. A page that cuts a sheet without asking has to know it: a group photo with four people in a row is cut just as well.

## Public API

- `isOneCharacter(cut) -> boolean` - `cut` is what `analyzeSheet` gives (`frames`, `check` and, where there is one, the lower row).

## Invariants

- **Only a sure yes is one.** What it does not know is "no", and the picture stays whole.
- Four pictures of one character are nearly the same. Head and body of those that talk differ from the first in at most 0.3 of the figure, the one that points in 0.4.
  - Measured: two real sheets differ in 0.00 to 0.03 (body), 0.02 to 0.06 (head) and 0.08 to 0.16 (pointing); `cut-settings.ts` says that painted ones reach 0.18 in the body. Four different people: 0.59 and more in the body, or 0.29 and more in the head where only the heads differ.
- The lower row has the colours of the upper one, in at least 0.75 of the figure. Measured: 0.96 to 1.00 for one character, 0.57 for a knight under an orc. The back is not asked: hair or a cape can hide all that is seen from the front.
- In one row nothing may divide a figure across its middle half. `sheet-rows.ts` takes some sheets of two rows for one, and then each picture has two figures, one above the other. A figure in white shorts on white is a "no" with them.
- Pure, works on any size of the frames. About 0.1 s for eight frames of 512 x 1024 on a desktop.

## Not told apart

- Two characters of the same colours, one in each row: the figure gets the back of the other.
- Four copies of one figure count as a sheet of it.
- Two rows that touch in all four columns.

## Example

```ts
if (isOneCharacter(await client.cut(file, {}))) useAsCharacter();
```

## Tests

`pose-sheet.test.ts`: sheets of one and two rows, on white, on grey and cut out; a family, a team, one outline in other clothes, one stranger beside three alike; a second character in the lower row; two rows that were taken for one.

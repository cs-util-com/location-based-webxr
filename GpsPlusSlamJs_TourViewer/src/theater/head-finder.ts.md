# head-finder.ts

## Purpose

Finds crown and neck of a cut-out figure from its outline, since a saved character does not say them and the figure bends at the neck.

## Public API

- `findHead(picture) -> { layout, sure } | null` - `layout` in parts of the picture's height, as `figure-warp.ts` takes it, with the neck's place aside of the middle where a neck was seen. `sure`: `neck` (a narrow place was seen), `shoulders` (none, but it widens there), `guess` (a third of the figure, or a narrow place that can as well be the waist). `null` for an empty picture.

## Invariants & assumptions

- The neck is the uppermost place that is narrow against the piece above it and against what comes below, and that has enough area above it to be a head: a hand has less.
- It is looked for only on the way from the legs up. Where the figure parts, the way goes to the larger piece, and what stands at the end of the shoulders counts six times less than in their middle: a torch can be larger than a small head, and is narrow above the hand. Good from 1.5 to 50 times; at 1 the torch wins over a head of 12 %.
- Otherwise the same rules and numbers as the draft in `public/prototypes/theater-new-play/outline.js`, which was tried on 32 drawn outlines; its `NOTES.md` has the misses, such as hair over the neck. That draft is a page without a build and cannot be imported here.
- A narrow place is not trusted when the figure looks like a chin over shoulders above it (`chinAbove`): it widens at least 1.5 times within 3.5 % of the height and stays so for 12 %. A broad fighter's only narrow place is the waist.
  - Is the narrow place over 1.3 times as wide as the head, it is the waist: the neck is where the shoulders begin, `shoulders`.
  - Otherwise it can be a neck under a tall narrow hat too: it stays, as a `guess`, so that a person is asked. What is under 9 % of the height tall or wide is taken for a crown or an ear, and the neck stays sure.
  - Tried on 32 drawn figures (also smaller, mirrored, with a thick line), the three built-in ones and made-up broad ones. No drawn figure but the one with shoulders at a very small head changes for, one value moved at a time: 1.4 to 2 times wider, within 2.5 to 8 %, for 12 to 20 %, a head from 5.7 to 9 %, a waist from 1.2 to 1.5 times, a crown from 8.5 to 14 %. Broad figures are found best with 1.4 to 1.6 times, 3 to 6 %, 12 to 14 %, 5.7 to 6.4 %, 1.2 to 1.3 times, 8.5 to 9 %.
  - Still a sure neck at the waist: shoulders under 1.5 times the head's width, and a head of 9 % with a waist as slim as the head.
- `crownTop` is the top of the piece above the neck, so a hand that is raised higher does not count.

## Tests

`head-finder.test.ts` - a plain neck, a raised hand, a torch, no neck, nothing, heads of 14 to 50 % of the figure, broad shoulders at the chin over a waist (with and without a torch), a waist as slim as the head, a small crown.

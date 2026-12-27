# head-finder.ts

## Purpose

Finds crown and neck of a cut-out figure from its outline, since a saved character does not say them and the figure bends at the neck.

## Public API

- `findHead(picture) -> { layout, sure } | null` - `layout` in parts of the picture's height, as `figure-warp.ts` takes it, with the neck's place aside of the middle where a neck was seen. `sure`: `neck` (a narrow place was seen), `shoulders` (none, but it widens there), `guess` (a third of the figure). `null` for an empty picture.

## Invariants & assumptions

- The neck is the uppermost place that is narrow against the piece above it and against what comes below, and that has enough area above it to be a head: a hand has less.
- It is looked for only on the way from the legs up. Where the figure parts, the way goes to the larger piece, and what stands at the end of the shoulders counts six times less than in their middle: a torch can be larger than a small head, and is narrow above the hand. Good from 1.5 to 50 times; at 1 the torch wins over a head of 12 %.
- Otherwise the same rules and numbers as the draft in `public/prototypes/theater-new-play/outline.js`, which was tried on 32 drawn outlines; its `NOTES.md` has the misses, such as hair over the neck. That draft is a page without a build and cannot be imported here.
- `crownTop` is the top of the piece above the neck, so a hand that is raised higher does not count.

## Tests

`head-finder.test.ts` - a plain neck, a raised hand, a torch, no neck, nothing, heads of 14 to 50 % of the figure.

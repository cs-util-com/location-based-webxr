# walk-verdict.ts

## Purpose

One verdict for a walk that is trained in pieces, the piece that stands for it
in the one picture, and the parts that are weaker than the verdict says.

## Public API

- `WalkPiece` - what is read of a piece: `TwoVersions` (`sharper-version.ts`),
  its metres and `holdouts`, how many of its photos were held out.
- `walkResult(pieces)` - metrics, judgement and seconds of the finished pieces
  together, in the versions that are kept; null without one. A single piece
  speaks for itself, word for word. Of several, `heldOutDb` is the mean over
  all held-out photos, the verdict goes by the bars of one piece
  (`goodHeldOutDb`, `weakHeldOutDb`) but is never better than the best piece's
  own (one that ran out of time is weak at any sharpness), and the reasons are those of the pieces
  that are not good.
- `weakerSpans(pieces)` - the parts whose own verdict is a class below the
  walk's, those that touch joined.
- `spansOf(pieces)` - pieces as parts of the walk, those that touch joined.
- `bestPiece(pieces)` - the finished one with the highest held-out sharpness
  (at the camera where none was held out, behind every one that was); the
  earlier on a tie.

## Invariants & assumptions

- A piece that failed counts nowhere: it is missing, not poor.
- The library gives one mean per piece, so weighting it by the piece's number
  of held-out photos gives the mean over all of them. Photos the card had no
  room for (`gpu-trainer.ts`) leave the weight a little too large.
- Without any held-out photo the walk is weak, or poor when every piece is.

## Example

```ts
walkResult(state.windows)?.judgement?.verdict; // "good"
```

## Tests

`walk-verdict.test.ts`, `walk-verdict.property.test.ts` (the walk lies between
its worst and its best piece).

# viewer-slice.ts

## Purpose

The state of a walk through splats and its rules: its stretches, where
on the walk the person is, whether they walk by themselves, the leap under way, and
where they are once they left the line.

## Public API

- `ViewerState`, `initialViewerState(keep)`, `viewerReducer`, `viewerActions`.
  - `view` is the state of `src/splat-view/splat-view-slice.ts`. Its stretch
    actions (`splatViewActions`) go to this reducer; opening and stopping a
    file goes through `opening`, `opened` and `stopped` here.
- Read with: `phaseOf` (`empty`, `opening`, `trouble`, `view`), `hereOf` (the
  stretch stood in), `runsOf` (where one can stand), `reachOf` (how far one can
  walk now), `isAtEnd`, `scaleOf` (the
  metres the line at the bottom spans),
  `shownStretches`, `lookAt`, `goesByItself` (walks, or will after the leap),
  `heldAt` (the stretches to hold now), `hasLines` (there are measured lines to show or hide).
- Actions of a person: `playPressed` (plays, stops, and at the end begins
  again), `slidTo` (any place; one that is 8 m off or more, or not loaded, behind the cover). Both lead back to
  the walk first. Off the walk `freed`, `wayChosen`, `movedFreely`, `wentBack`. `opening` can set `keep`, `opened` a metre to begin at, walking or not (`from`).
- `linesSwitched` hides the measured lines and shows them again (`linesHidden`, false at
  first). It stays so for whatever opens next.
- Actions of the page: `linesFound` (the splat that is being made, which has no stretches, has
  measured lines or none; forgotten by `opening`), `walkedBy` and `steppedOn` (a walk by itself, gliding or
  view by view), `seen` (a frame held the stretch), `leapCovered`, `leapEnded`,
  `resumed` (the picture is made anew), `strayedTo` (the metre nearest to
  somebody off the walk).

## Invariants & assumptions

- **A person stands only where somebody walked and something can be shown**,
  whatever order the actions come in. No gap is walked: the only way across is
  a leap (`leap`), which the page plays behind a cover. A walk leaps over a jump of
  the tracking and over a missing stretch, and goes on.
- `atM` is where the person wants to be. The camera eases after it and is not
  state (`camera-ease.ts`).
- **Without a line nobody walks** (`pieces: null`): `atM` is the middle of a
  stretch, which is looked at from outside. A line that passes none of the
  file's stretches counts as damaged, also when the last one it passes is
  refused later: a walk by itself then ends.
- **Off the walk** (`free`) no step on it counts until `wentBack`. `atM` then follows by `strayedTo` alone and stays where
  somebody can stand. Who comes back where nothing is loaded waits behind the
  cover. It begins in `glide` each time.
- A leap takes no other action until it ends, except a stop: a walk by itself
  then ends where the leap goes.
- **A seam is waited at only while the next stretch is on its way**
  (by the same `heldAt` the loader follows). Else it is leapt over: there is no room for
  that stretch until the person is there. So it is at every seam with room for one.
- **A metre belongs to one piece.** Where two meet at the same metre (the file
  rounds to a centimetre) it is the later one's, as for the camera, and the
  earlier one ends a centimetre before it.
- Actions carry the id of the opening where they are about a file; those of a
  replaced one change nothing.
- `atM` changes with every frame of a walk. The reducer goes through a handful
  of stretches and pieces each time.

## Example

```ts
store.dispatch(viewerActions.playPressed());
store.dispatch(viewerActions.walkedBy(pace * dt)); // every frame
```

## Tests

`viewer-slice.test.ts`: opening, walking, seams with room for one and two,
each kind of gap, pieces that touch, a stop during a leap, the button and the slider,
off the walk and back, the measured lines, reduced motion, a file without a line, a lost picture.
`viewer-slice.property.test.ts`: for steps in any order, off the walk and back
included, the person stays on the walk, crosses gaps by leaps only, and walks on wherever the walk goes
on; the stretch stood in is the first to be loaded, whatever the lengths.

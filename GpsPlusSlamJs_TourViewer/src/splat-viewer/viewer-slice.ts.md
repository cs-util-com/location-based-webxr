# viewer-slice.ts

## Purpose

The splat viewer's state and its rules: the open file and its stretches, where
on the walk the person is, whether they walk by themselves, where they look
aside, and the leap under way.

## Public API

- `ViewerState`, `initialViewerState(keep)`, `viewerReducer`, `viewerActions`.
  - `view` is the state of `src/splat-view/splat-view-slice.ts`. Its stretch
    actions (`splatViewActions`) go to this reducer; opening and stopping a
    file goes through `opening`, `opened` and `stopped` here.
- Read with: `phaseOf` (`empty`, `opening`, `trouble`, `view`), `hereOf` (the
  stretch stood in), `runsOf` (where one can stand), `reachOf` (how far one can
  walk now), `beyond` (what lies past the end of the piece, and how much
  of it was refused here), `isAtEnd`,
  `mainActionOf`, `stripOf` (the walk in parts, holes included), `scaleOf` (the
  metres the line at the bottom spans, for its marks, its dot and taps),
  `shownStretches`, `lookAt`, `goesByItself` (walks, or will after the leap),
  `heldAt` (the stretches to hold now), `isComing` (whether the next one that
  is not loaded will be while the person stays).
- Actions of a person: `movedBy`, `wentTo`, `draggedTo`, `turnedBy`,
  `steppedAside`, `rose`, `cameNearer`, `walkStarted`, `walkStopped`,
  `mainActionTaken`, `cameBack`, `cardShown`; off the walk `freed`,
  `wayChosen`, `movedFreely`, `wentBack`.
- Of a page with one button and a slider: `playPressed` (plays, stops, and at the end begins
  again), `slidTo` (any place; one that is 8 m off or more, or not loaded, behind the cover). Both lead back to
  the walk first. `opening` can set `keep`, `opened` a metre to begin at, walking or not (`from`).
- Actions of the page: `walkedBy` and `steppedOn` (a walk by itself, gliding or
  view by view), `seen` (a frame held the stretch), `leapCovered`, `leapEnded`,
  `resumed` (the picture is made anew), `strayedTo` (the metre nearest to
  somebody off the walk), `wayLearnt`.

## Invariants & assumptions

- **A person stands only where somebody walked and something can be shown**,
  whatever order the actions come in. No gap is walked: the only way across is
  a leap (`leap`), which the page plays behind a cover.
  - A jump of the tracking is leapt over when a hand pushes on past the end of
    the piece by 0.8 m.
  - A missing stretch is crossed by the main action only, so that nobody
    passes 30 missing metres without a word.
  - A walk by itself leaps over both and goes on.
- `atM` is where the person wants to be. The camera eases after it and is not
  state (`camera-ease.ts`).
- **Without a line nobody walks** (`pieces: null`): `atM` is the middle of a
  stretch, which is looked at from outside. A line that passes none of the
  file's stretches counts as damaged, also when the last one it passes is
  refused later: a walk by itself then ends.
- A risen view and a step aside last only while a hand holds them, so both are
  gone when a lost picture is made anew: a hand that let go meanwhile was not
  heard. Where the person stands and looks stays.
- **Off the walk** (`free`) no step on it counts until `wentBack`, which the main
  action does too. `atM` then follows by `strayedTo` alone and stays where
  somebody can stand. Who comes back where nothing is loaded waits behind the
  cover. The way chosen last is kept, also for the next file.
- A leap takes no other action until it ends, except a stop: a walk by itself
  then ends where the leap goes.
- **A seam is waited at only while the next stretch is on its way**
  (`isComing`, by the same `heldAt` the loader follows). Else it is leapt over,
  pushed on by hand or by a walk by itself: there is no room for that stretch
  until the person is there. So it is at every seam with room for one, and at
  the start of a stretch with room for two, where the next one ahead is held
  instead of the one behind.
- **A metre belongs to one piece.** Where two meet at the same metre (the file
  rounds to a centimetre) it is the later one's, as for the camera, and the
  earlier one ends a centimetre before it.
- Actions carry the id of the opening where they are about a file; those of a
  replaced one change nothing.
- `atM` changes with every frame of a walk. The reducer goes through a handful
  of stretches and pieces each time.

## Example

```ts
store.dispatch(viewerActions.walkStarted());
store.dispatch(viewerActions.walkedBy(pace * dt)); // every frame
```

## Tests

`viewer-slice.test.ts`: opening, walking, seams with room for one and two,
each kind of gap, pieces that touch, a stop during a leap, going to a place,
looking aside, off the walk and back, reduced motion, a file without a line, a lost picture.
`viewer-slice.property.test.ts`: for steps in any order, off the walk and back
included, the person stays on the walk, crosses gaps by leaps only, and can be pushed on wherever the walk goes
on; the stretch stood in is the first to be loaded, whatever the lengths.

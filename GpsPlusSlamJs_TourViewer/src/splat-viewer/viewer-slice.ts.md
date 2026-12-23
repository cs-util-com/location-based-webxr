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
  walk now), `beyond` (what lies past the end of the piece), `isAtEnd`,
  `mainActionOf`, `stripOf` (the walk in parts, holes included), `shownStretches`, `canShow`, `lookAt`.
- Actions of a person: `movedBy`, `wentTo`, `draggedTo`, `turnedBy`,
  `steppedAside`, `rose`, `cameNearer`, `walkStarted`, `walkStopped`,
  `mainActionTaken`, `cameBack`, `cardShown`.
- Actions of the page: `walkedBy` and `steppedOn` (a walk by itself, gliding or
  view by view), `seen` (a frame held the stretch), `leapCovered`, `leapEnded`,
  `resumed` (the picture is made anew).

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
  file's stretches counts as damaged.
- A leap takes no other action until it ends.
- With room for one stretch only (`keep: 1`) the next one is loaded when the
  person is there, so a seam is leapt over instead of waited at.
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

`viewer-slice.test.ts`: opening, walking, each kind of gap, going to a place,
looking aside, reduced motion, a file without a line, a lost picture.
`viewer-slice.property.test.ts`: for steps in any order the person stays on the
walk and crosses gaps by leaps only.

# cut-notes.ts

**Purpose:** what the checks of a cut say to a person, once for the maker and the page of the skeletons.

## Public API

- `WRONG_HAND`: `isBackTheWrongWay` of a cut. It goes on after a colon.
- `NO_BACK`: the sheet has one row only.
- What the talking drawings say is in `talk-choice.ts` (`talkWords`), beside the choice that mends it.

## Tests

`character-maker.spec.js` and `src/checks/theater-skeleton/drawing-checks.test.ts` read these words.

# talk-choice.ts

**Purpose:** "How it talks": "As drawn" and "Steady body" beside each other, for the maker and the page of the skeletons.

## Public API

- `createTalkChoice(box, check, chosen) -> { canvases, show }` fills `box`, anew each time. The page draws the talking figure on `canvases.drawn` and `canvases.steady`. `chosen(choice)` is called when a person takes the other one, `show(choice)` marks one without calling it.
- `talkWords(check)`: how much of the body moves between the talking drawings, or that nothing does.

## Invariants & assumptions

- The ids and the name of the radio buttons are fixed, so a page has this choice once.

## Tests

`talk-choice.test.ts` (both ways, the mark, a tap, the words); in use in `character-maker.spec.js` and `theater-skeleton.spec.js`.

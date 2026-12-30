# cut-words.ts

**Purpose:** what an author is told whose picture could not be cut, the same on every page that cuts.

## Public API

- `whyNotCut(error, picture): Promise<string>`: the words for a `CutFailed`, what to do about it included; for the file of a finished character that it is one; for any other error that something unexpected went wrong. Never rejects.
- `isBrokenSheet(error): boolean`: the cut saw several figures beside each other but no whole sheet. False for one figure alone, and for a picture that could not be read or freed from its background: such a one says nothing of how many figures it has.

## Invariants & assumptions

- A shape with less than 0.3 of the heaviest one's pixels is no figure. Two drawings that touch are twice as heavy as one, three are three times as heavy.
- Two shapes above one another are one figure whose belt went with the background.

## Tests

`cut-words.test.ts`; the words on the maker's page in `playwright-tests/character-maker.spec.js`.

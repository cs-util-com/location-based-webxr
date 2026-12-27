# maker-prompt.ts

**Purpose:** the prompt the author copies into an image AI: a fixed layout around their own description. The page sends it nowhere.

## Public API

- `PROMPT_HEAD`, `PROMPT_EMPTY` (the placeholder for an empty description), `PROMPT_BODY`, `IDEAS` (four example descriptions), `promptText(desc)`.

## Invariants

- The layout part asks for what the cut expects: two rows of four poses in a 3:2 picture as large as the image AI can make it, the feet of a row on one line, space between the rows, a transparent or flat white background, no ground shadow, no text.

## Tests

`maker-prompt.test.ts`.

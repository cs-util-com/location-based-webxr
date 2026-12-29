# live-refusals.ts

## Purpose

The live page's words for a device or a recording it cannot use, the same as the
trainer page's (`src/splat-trainer/refusal-words.ts`).

## Public API

- `deviceRefusal(probe) -> Refusal | null` - null for a device that can train.
- `recordingRefusal(reason, code?) -> Refusal` - another recording may be opened.

## Invariants & assumptions

- Built-in graphics is no refusal: the page says that it will take a while.

## Tests

The words are checked with the trainer page (`trainer-page.test.ts`).

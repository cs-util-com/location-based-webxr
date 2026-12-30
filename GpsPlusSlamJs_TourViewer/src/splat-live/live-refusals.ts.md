# live-refusals.ts

## Purpose

The live page's words for a device or a recording it cannot use, the same as the
trainer page's (`src/splat-trainer/refusal-words.ts`).

## Public API

- `deviceRefusal(probe) -> Refusal | null` - null for a device that can train. It is said only
  once a recording was chosen, and adds that a saved splat opens all the same.
- `recordingRefusal(reason, code?) -> Refusal`.
- `fileRefusal(kind) -> Refusal` - a file of neither kind (`sort-file.ts`).

## Invariants & assumptions

- Built-in graphics is no refusal: the page says that it will take a while.

## Tests

The words are checked with the trainer page (`trainer-page.test.ts`), which file gets which in
`live-opening.test.ts`.

# `scan-words.ts`

**Purpose:** what the first scene says about a throw.

## Public API

- `bounceWords(solid)`, `throughWords(solid, demo)`: HTML with one `<b>`.

## Invariants & assumptions

- The HTML holds only text from this file and names from `room.ts`.

## Example

```ts
say.innerHTML = throughWords(solid, false);
```

## Tests

`scan-words.test.ts`: a sentence for everything in the room.

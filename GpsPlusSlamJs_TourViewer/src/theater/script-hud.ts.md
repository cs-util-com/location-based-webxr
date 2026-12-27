# script-hud.ts

## Purpose

What is asked of a person who acts with the text of the play at this moment: what the place under the thumb does, and how far the words of the others are.

## Public API

- `hudOf(run, now, nameOf) -> ScriptHud`
  - `thumb` - `is` says what a tap does: `said` ends the own line, `cut` begins it while the voice before it still speaks, `wait` does nothing. `words` and `hint` say so.
  - `canSayAgain` - whether "Say it again" would change anything.
  - `spoken` - the line at hand, for a screen reader.
- `litOf(run, now)` - how many words of the line at hand (`script-pace.ts`) have been said.
- `nameOf` gives "" for an actor nobody knows. Neither throws.

## Invariants & assumptions

- The place offers what the rules of the text would do (`script-turns.ts`) and nothing else.
- No word of an own line lights up. That would be a pace to keep, and nobody is hurried.
- The words of a recorded voice go by its length, all others by estimate. Within a line both are only estimated: a voice that rests is not followed.
- The own turn is announced 2 s before it comes.

## Example

```ts
const { thumb } = hudOf(run, ranS, (actorId) => nameOf(scene, actorId));
if (thumb.is !== "wait") maker.tap(thumb.is);
```

## Tests

- `script-hud.test.ts` - each thing the place can do, the last own line, when a line can be said again, and the words that light up.

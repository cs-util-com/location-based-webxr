# ar-add-host.ts

## Purpose

The types through which the creator's page (`creator-setup.ts`, `creator-ar-add.ts`) and the list behind "Add" in AR (`ar-edit/ar-add-list.ts`) meet. No code. They have a file of their own for the reason `ar-gesture-host.ts` has: a page that takes only its types from here cannot pull the late part in.

## Public API

- `UnplacedItem`: an item without its `geo` and its `station`. The ring gives it the one, the station rule the other.
- `ArAddHost`: what the list needs of the page: its session, the overlay to stand in, and
  - `startText(view)` (the form for a short text's words) and `place(item, liftM?)`, whether the tour took it. `CreatorSetup.adds` holds these two;
  - for a file: `say`, `inAr`, `refusesFiles` (no tour, or a question about earlier work that is still open), `tourBytes`, `readFile` (`readTourFileBytes`) and `loadModel`.
- `ArAddList`: the list as the page drives it, `follow()` after each change of the store.

## Example

```ts
const list = part.createArAddList({ ...setup.adds, ctx, root });
```

## Tests

What the page does with the calls: `creator-placement.test.ts`. What the list calls: `ar-edit/ar-add-list.test.ts`.

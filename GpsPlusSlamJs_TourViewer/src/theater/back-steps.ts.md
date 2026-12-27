# back-steps.ts

## Purpose

The back gesture of a phone closes the layer on top, and leaves the page only when none is open. Each layer is an entry in the browser's history.

## Public API

- `createBackSteps(window, back, signal) -> { follow(open) }`
  - `follow(open)` - so many layers are open now, whoever opened or closed them.
  - `back()` - called for each layer that a gesture closes. It may refuse by doing nothing: the layer keeps its entry.
  - `signal` ends what it hears of the window.

## Invariants & assumptions

- **The number of layers is said by the page, never by the history.** After every step of the browser the history is brought in line with it.
- **While a gesture closes layers the history is left alone**, and brought in line once at the end: an entry that is pushed and gone back over again takes the browser a moment, in which it hears no second gesture.
- The browser goes back only later. Until it says where it is nothing is asked of it, so a layer that closes while another opens ends in the right place.
- A gesture that comes while the browser is on its way may arrive together with it, as one longer step: what lies below the place it was sent to closes layers.
- Going forward opens nothing. One that overtakes the page on its way back is not that way's end: the page waits for its own step, or it would go back once too often and leave the play. Where a browser drops the page's step for it, the next gesture brings both in line.
- After a reload the page begins with no layer: the entries of the page before are gone back over.
- One of these for a page: an entry of anything else counts as "no layer".

## Example

```ts
const closed = new AbortController();
const steps = createBackSteps(window, () => editor.back(), closed.signal);
store.subscribe(() => steps.follow(layersOf(store.getState().cast)));
```

## Tests

- `back-steps.test.ts` - with a history that answers later: one after the other, two at once, a button in between, a gesture that joins the page on its way back, a page that tells of one step twice, a layer that stays, forward, also while the page is on its way back, alone and among made-up rows of steps, a reload.

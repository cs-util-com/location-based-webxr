# pin-bubble.ts

## Purpose

The bubble above the play head with the few things to do at a pin. It draws a `BubbleView` (`pin-view.ts`) and says what was tapped.

## Public API

- `createBubble(root, asks) -> { render, place }`
  - `asks` - the part of the director's `hand` that it needs (`pin-editor.ts`).
  - `render(view | null)` - draws it, `null` hides it.
  - `place(headX)` - every frame while it is seen: `headX` is the play head, px from the left edge of the page.
- None throws.

## Invariants & assumptions

- What is the same as before is not made anew: a knob or a chip under a finger stays.
- It stays 8 px from both edges of the page. Its tail points to the play head as far as the round corners allow.
- **While nobody holds the knob it follows the head as it is seen**: who walks around a figure sees left and right change places.
- The knob goes to the finger, at most to the edge of its circle. The change is made when the finger is lifted. A finger that the browser takes changes nothing, and the knob goes back.
- `At <name>` is a switch that is on: a tap ends the look.

## Example

```ts
const bubble = createBubble(document.querySelector(".bubble")!, director.hand);
bubble.render(bubbleView(state, headS, isPlaying));
bubble.place(strip.headX());
```

## Tests

- `pin-bubble.test.ts` - what is offered in each case, its place, the knob under a finger.

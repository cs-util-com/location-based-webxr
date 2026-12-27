# soft-cut-page.ts

## Purpose

Runs `soft-cut.html`: a figure of the theater acts a made-up take with three cuts, and one tries to find them.

## Public API

- `startSoftCutPage(document)` - throws when an element of the page is missing or the browser has no WebGL.

## Invariants & assumptions

- What is chosen lies in a small store; a change of figure, way or difference plays from the start, "Show the cuts" does not.
- Hard and soft cuts leave out the same seconds. Only the soft one goes through `softCuts`.
- At a hard cut the figure is not told of a jump (`jump()`): its body swings after the head as it would in the theater.
- A finger that moves by more than 8 px, or a second one, turns or enlarges the view and does not play again.
- A frame counts for at most 0.1 s: after the page was away it goes on from where it was.
- The figure says nothing aloud, only its mouth moves.

## Example

```html
<script type="module">
  import { startSoftCutPage } from "./src/checks/soft-cut/soft-cut-page.ts";
  startSoftCutPage(document);
</script>
```

## Tests

- `soft-cut-page.test.ts` - this page's markup in jsdom without WebGL: the step at a hard cut and none at the others, the mark, a tap and a drag.

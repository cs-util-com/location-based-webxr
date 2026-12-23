# `slider-scroll-guard.ts`

## Purpose

Keeps a finger that scrolls past an `<input type="range">` from changing it.
Used by blog pages with a slider.

## Public API

- `guardSlidersIn(root, tuning?): () => void`: guards every range input under
  `root`, also those added later, and returns a disposer. A page calls
  `guardSlidersIn(document)` once in its `main.ts`. Never throws. Installing
  twice on one root shares the first install and its `tuning`.
- `SliderGuardTuning`: the type of `tuning`. The default is 12 px, 45 degrees and
  300 ms; pages do not change it.

## Invariants & assumptions

- **Deliberate copy (shared-helper rule)** of
  `GpsPlusSlamJs_AppFramework/src/utils/slider-scroll-guard.ts`: this package does
  not depend on the framework. That file's sidecar holds the behaviour, the
  measurements and the reasons. Change it there first, then here.
- Left out: the deprecated install for a single slider, and the export of the
  default rule, which nothing here needs.
- Mouse and keyboard are never guarded.

## Example

```ts
import { guardSlidersIn } from "../../src/slider-scroll-guard";

guardSlidersIn(document);
```

## Tests

- The behaviour is tested on the framework's file.
- `tests/repo-config/slider-pages-load-the-guard.test.js` holds the code of this
  copy to it, and every page with a slider to the call.

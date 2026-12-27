# `undo-all.ts`

## Purpose

The one clean-up loop for what is made step by step: whoever makes something
pushes the step that frees it, and one call undoes everything. A loop that
stops at the first throw leaks what was made before that step (textures, tiles,
a WebGL context); one that swallows the throw hides why.

## Public API

- `undoAll(undo: (() => void)[], what: string): void`
  - Runs the steps last first, as what was made last may rest on what was made
    before it.
  - A step that throws is logged as a warning with its error (the framework's
    logger, tag `Cleanup`, so it reaches the console), naming `what`; the
    steps after it still run. Never throws itself.
  - Empties `undo` before the first step runs, so a second call, also one made
    from a step, runs nothing twice.

## Invariants & assumptions

- **The caller goes on.** Where it has to learn of the failure, use
  [`runAllThenThrow`](run-all-then-throw.ts.md), which runs the steps in the
  order given and rethrows the first error.
- Steps are synchronous. An async step's rejection is not awaited.

## Examples

```ts
import { undoAll } from 'gps-plus-slam-app-framework/utils/undo-all';

const undo: (() => void)[] = [];
const texture = new THREE.Texture();
undo.push(() => texture.dispose());
// ...
undoAll(undo, 'the globe');
```

## Tests

- [undo-all.test.ts](undo-all.test.ts): the order, the emptied list, the steps
  past a throw with one warning each, and a call from within a step.
- Used by OsmDemo's globe (`world-globe.ts`) and the Tour Viewer's globe editor
  (`editor3d-globe.ts`).

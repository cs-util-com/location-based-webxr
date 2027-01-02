# Follow-up: models that cast no shadow are still drawn into the shadow maps

`three/near-model-layer.ts` puts models of like size into one draw, whatever their kind. The
page sets `castShadow` for a whole draw, so each time the shadow maps are drawn, every copy
goes through the shadow's vertex shader. A copy of a kind without `castsShadow` is folded into
its foot there (`copyTint.a`): it leaves no shadow, but its corners are still worked out, for
each of the two maps.

- **What it costs:** unmeasured. It grows with the copies in reach that cast nothing, and is
  paid only when the maps are drawn: about every 24 m of a walk, and when the sun moves.
- **When to do it:** once kinds that cast nothing make up a good part of the copies in reach,
  or a measurement on a phone shows it in the frames that draw the maps.

Two ways:

1. **Casters first in each draw.** `fill` writes the copies that cast before the others, and
   the shadow pass draws only as many as cast (`instanceCount` in `onBeforeShadow`, put back in
   `onAfterShadow`). No draw more.
2. **A draw of its own for what casts nothing,** with `castShadow` off. Simpler, but up to
   twice as many draws in the picture, and the page's layer table sets `castShadow` by layer,
   so it would need a second tag.

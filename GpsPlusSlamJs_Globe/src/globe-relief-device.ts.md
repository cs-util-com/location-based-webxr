# globe-relief-device.ts

- Purpose: the one rule by which an app picks the relief's memory budget
  for the screen it runs on (`globe-relief-cache.ts`: with Mapterhorn 151 MiB
  for a phone, 604 MiB for a desktop).
- Public API: `reliefDeviceClass(screen, coarsePointer)` -> `ReliefDeviceClass`;
  `screen` is `window.screen`, or any `{ width, height }` in CSS px;
  `coarsePointer` is whether the primary pointer is coarse
  (`matchMedia("(pointer: coarse)")`), which the app has read for the globe's
  quality already. Never throws.
- Invariants & assumptions:
  - A phone has a coarse pointer AND a smaller side below 768 px; everything
    else is a desktop. A phone held sideways is wider than a small tablet, so a
    width alone would give it the desktop's budget.
  - A fine pointer is a desktop whatever its size: display scaling shrinks a
    computer's screen in CSS px (1920 x 1080 at 150 % is 1280 x 720), not its
    memory, and the phone's budget is below what Mapterhorn needs on a desktop
    window (`globe-relief-cache.ts.md`).
  - The screen, not the window: a tablet held sideways leaves less than 768 px
    under the browser's bars and keeps the desktop's budget, and a narrow
    window on a desktop keeps it too.
  - A side that is not finite and > 0 (no size to read) is a phone's: the
    smaller budget is the safe one, with either pointer.
  - A tablet whose smaller side is under 768 px reads as a phone. A phone whose
    primary pointer is fine (a mouse or a stylus, as its browser reports it)
    reads as a desktop.
  - The globe lab does not use it: it takes `reliefDevice` from its hash, else
    the pointer.
- Example:

  ```ts
  reliefTerrainOptions(source, reliefDeviceClass(window.screen, coarsePointer));
  ```

- Tests: `globe-relief-device.test.ts` (phones and tablets both ways round, 767
  and 768, scaled computer screens, sides that are no size). That each app asks
  it with the screen and the pointer: OsmDemo's `world-globe.test.ts` and the
  Tour Viewer's `editor3d-globe.test.ts`.

# globe-relief-device.ts

- Purpose: the one rule by which an app picks the relief's memory budget
  for the screen it runs on (`globe-relief-cache.ts`: with Mapterhorn 151 MiB
  for a phone, 604 MiB for a desktop).
- Public API: `reliefDeviceClass(screen)` -> `ReliefDeviceClass`; `screen` is
  `window.screen`, or any `{ width, height }` in CSS px. Never throws.
- Invariants & assumptions:
  - The SMALLER side decides: below 768 px is a phone, 768 and up a desktop.
    A phone held sideways is wider than a small tablet, so a width alone gave
    it the desktop's budget.
  - The screen, not the window: a tablet held sideways leaves less than 768 px
    under the browser's bars and keeps the desktop's budget, and a narrow
    window on a desktop keeps it too.
  - A side that is not finite and > 0 (no size to read) is a phone's: the
    smaller budget is the safe one.
  - The rule knows nothing of the pointer. A tablet whose smaller side is
    under 768 px reads as a phone, and so does a computer's screen scaled that
    far down (1280 x 720 CSS px); the phone's budget is below what Mapterhorn
    needs on a desktop window (`globe-relief-cache.ts.md`).
  - The globe lab does not use it: it takes `reliefDevice` from its hash, else
    the pointer.
- Example:

  ```ts
  reliefTerrainOptions(source, reliefDeviceClass(window.screen));
  ```

- Tests: `globe-relief-device.test.ts` (phones, tablets and desktops both ways
  round, 767 and 768, sides that are no size). That each app asks it with the
  screen: OsmDemo's `world-globe.test.ts` and the Tour Viewer's
  `editor3d-globe.test.ts`.

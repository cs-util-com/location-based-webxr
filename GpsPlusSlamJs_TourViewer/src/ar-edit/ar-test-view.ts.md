# ar-test-view.ts

## Purpose

Test-only: `phoneView(stand)` gives the `ArView` of a phone at a place, a height, a tilt and a direction (default: 412x915 px, a 62 degree lens, 1.6 m high, 20 degrees down, looking north), so that the tests of this folder share one camera.

## Tests

Used by every test in `src/ar-edit/`; `ar-view.test.ts` checks what it draws.

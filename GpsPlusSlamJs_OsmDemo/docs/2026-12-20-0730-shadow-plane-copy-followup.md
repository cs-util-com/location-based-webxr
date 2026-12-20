# The shadow plane exists twice: follow-up

**Status:** filed, not acted on. Nothing is broken.

## What is there

- `GpsPlusSlamJs_OsmDemo/src/ar-sun-shadow.ts` has its own `createShadowPlane`.
- `GpsPlusSlamJs_AppFramework/src/visualization/shadow-receiver.ts` has the
  same function, moved from there. It is now built as a file of its own, so it
  can be imported as `gps-plus-slam-app-framework/visualization/shadow-receiver`.

## What to do

- Import the framework's function in OsmDemo and delete the copy there.
- Compare the two materials first (name, `transparent`, polygon offset), and
  move any test that only the copy has.

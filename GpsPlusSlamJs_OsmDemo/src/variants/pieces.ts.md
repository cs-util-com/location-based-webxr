# `pieces.ts` and `piece-objects.ts`

**Purpose:** small things put together from a few shared models. The worker
places them (`statues.ts`, `signs.ts`), the page draws them.

**Public API**

- `Piece`: a model's name, metres east, north and up from its owner, a yaw as
  a marker's `rotationY`, three size factors, a colour.
- `Assembly`: a place with its pieces. `LookMarker` is a map marker that may
  have pieces: with them it is drawn by them, with an empty list not at all,
  without them as ever. `cutM` is how far from the camera it is drawn.
- `standing(model, yaw, size?, colour?)`: one upright piece at its owner's
  place.
- `pieceObjects(owners, again?)`: one instanced mesh per model and reach. A
  model nobody knows is left out.

**Invariants**

- `userData.poiInstances` names the owner of every drawn instance, also after
  the near ones were picked anew, so a click opens the right place.
- Geometry and materials are shared and never disposed (`sharedResources`).
- With a reach, the near ones are picked again after 8 m of camera movement;
  that frame's buffers are already on their way, so `again` asks for one more.

**Tests:** `statues.test.ts` and `signs.test.ts` for what is placed. The drawing
is judged in pictures.

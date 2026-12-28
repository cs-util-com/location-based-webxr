# `near-instances.ts`

**Purpose:** keeps an instanced mesh to what is near the camera.

**Public API:** `drawNearOnly(mesh, everyM, pack, again?)`. `pack(eye)` writes
the near instances to the front of the mesh's buffers, marks them for upload and
gives their number. It is called before the first draw and whenever the camera
has moved `everyM` metres; `again` then asks for one more frame.

**Invariants**

- three uploads the buffers before the hook runs, so a new count is taken only
  at the next draw. Taken at once it would show old places under a new count for
  one frame.
- `pack` must not set `mesh.count` itself.

**Tests:** `near-instances.test.ts`.

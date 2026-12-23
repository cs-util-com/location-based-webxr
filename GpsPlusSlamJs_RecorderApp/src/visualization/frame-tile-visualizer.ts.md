# `frame-tile-visualizer.ts`

## Purpose

3D-scene visualizer for captured camera frames. Each entry surfaced
by the framework's `selectFrameTilesInWebXR` selector (one per
accepted `gpsData/add2dImage` action) becomes a textured plane in
the WebXR scene, anchored at the WebXR pose recorded at capture
time and sized to the frame's true aspect ratio. (Step 5.7a-2 deleted
the legacy `framesInScene` mirror — the selector is now the sole
source.)

## Public API

```ts
class FrameTileVisualizer {
  // `arSpaceNode` is the AR-odometry-NUE node that receives the alignment
  // matrix (`arWorldGroup` live / `replaySceneState.arWorldGroup` replay) —
  // NOT the scene root. The visualizer creates a child `WEBXR_TO_NUE` basis
  // node and parents tiles under it.
  constructor(
    arSpaceNode: THREE.Object3D,
    options?: { sizeMeters?: number; maxTiles?: number }
  );
  // `FrameTile` is a local alias for the framework's `ArImageCapture`
  // (the shape `selectFrameTilesInWebXR` produces).
  // Takes the texture over: disposes it when the frame has a tile already or
  // the visualizer is disposed.
  addTile(frame: FrameTile, texture: THREE.Texture): void;
  clear(): void; // remove all tiles, keep the basis node (reused for the next recording)
  dispose(): void; // clear() + detach the basis node from arSpaceNode
  // Placed, not drawn, no picture; becomes the current position.
  placeFrame(frame: FrameTile): void;
  // The nearest frame inside the cap that lacks its picture, or null.
  nextToLoad(skip: ReadonlySet<string>): FrameTile | null;
  // Takes the texture over: disposes it when the frame is unknown or has one.
  showTile(imageFile: string, texture: THREE.Texture): void;
  getCount(): number; // tiles that hold a picture
}
```

- Option `onPlaced?(tile, capturedAt)`: called once per added or placed tile, after its raw capture pose was written and the tile was parented and registered. `tile` carries the pose at unit scale; the image's shape is on the picture below it, so a hook that keeps the transform it saw and writes it back leaves the shape alone. `capturedAt` is the tile's own capture time (epoch-ms XR clock) or `undefined`. The RecorderApp passes the AR-space correction hook here (`ar/wire-ar-space-correction.ts`), so a tile placed after a relocalization from an image captured before it takes that jump.

## Design notes

- **A tile is two objects:** the placed one (named `frame-tile-<imageFile>`,
  raw capture pose, unit scale) and, while it is shown, the picture mesh below
  it, scaled to the image. The framework's revisit correction registry stores
  the scale of the object it was given and writes it back with every
  correction, while a frame without stored dimensions gets its shape only with
  its picture, after that. On one object the picture would become square.
- **AR-space node is injected** (no `getArWorldGroup()` call). Same P3
  rule as `syncGpsAnchoredMeshes`, `ref-point-visualizer`, and
  `OccupancyCubesVisualizer`.
- **`maxTiles` bounds the tiles that hold a picture**, and with them the draw
  calls and the GPU texture memory. `0`, omitted, or a non-finite/negative
  value = unlimited. Live and replay pass the same setting
  (`frameTileDisplay.maxTiles`) and differ in which tiles stay:
  - `addTile` (live) removes the OLDEST tile for good. One decode per capture,
    and the live image cache may no longer hold an old image.
  - `placeFrame` + `nextToLoad` + `showTile` (replay) keep the tiles NEAREST
    the frame placed last, the newer first at equal distance. A dropped tile
    loses its picture mesh, texture and material; its placed object stays, so
    the content corrections go on moving it and it comes back in the right
    place. That object holds nothing on the graphics card.
- **One geometry per visualizer**, reused by its tiles and freed by
  `dispose()`. Per-tile size comes from the picture mesh's scale. A geometry
  shared by the module would stay on the graphics card after a replay is left.
- **Default plane size `DEFAULT_SIZE = 0.1` m.**
  A larger tile spawning at the current pose can look like the camera is
  "zooming in"; 10 cm keeps the floating tiles unobtrusive. **Plane size only:
  this does NOT reduce per-tile GPU texture memory.** The separate
  display-resolution divisor downscales the texture and cuts memory.
- **Aspect-correct sizing.**
  The geometry is square, so a non-square JPEG would be **stretched**
  if scaled uniformly. The picture is instead scaled **non-uniformly** from the
  frame's dimensions: the **longer** edge = `sizeMeters`, the shorter edge =
  `sizeMeters × shorter/longer` (`tileScaleXY`). Z scale is cosmetic (the plane
  lies in XY) and left at `sizeMeters`. A `THREE.Texture` maps its `[0,1]` UVs
  across the whole plane, so the geometry footprint must carry the aspect ratio.
- **Dimension precedence: persisted -> bitmap -> square.**
  Each axis is resolved as `frame.width ?? bitmapDim(texture, 'width')`
  (likewise height). Persisted `width`/`height` capture metadata win when
  present. **Legacy recordings predate those fields**, so the visualizer falls
  back to the decoded texture's `.image` dimensions - in production an
  `ImageBitmap` carrying the authoritative rendered pixel size - via the
  defensive `bitmapDim` helper. `bitmapDim` makes **no** `instanceof ImageBitmap`
  assumption (the `.image` may be `ImageBitmap` | `HTMLImageElement` |
  `HTMLCanvasElement` | a bare jsdom stub | `null`): it accepts only a finite,
  positive number per axis and otherwise returns `undefined`. When **neither**
  source yields usable dims, `tileScaleXY`'s final square fallback
  (`sizeMeters × sizeMeters`) catches it, so a tile can never collapse or
  distort. This fallback makes the _visualizer_ self-sufficient for legacy
  data without replacing persisted dimensions for non-visualizer consumers.
- **Per-tile material + texture** — captured frames cannot share a
  texture, so each tile owns its `MeshBasicMaterial({ map: texture })`.
  Materials and textures are disposed when a tile is dropped and by
  `clear()` / `dispose()`.
- **Texture decoding lives outside this class.** `addTile` accepts a
  pre-built `THREE.Texture` so the class is jsdom-testable.
  `wireFrameTileSubscribers` owns the `Blob → Texture` decode plus
  any broken-frame filtering.
- **Append-only by `imageFile` key.** A second `addTile` call with
  the same `imageFile` changes nothing in the scene, mirroring the slice's append-only
  semantics; frames are never re-published.
- **Coordinate space.** `selectFrameTilesInWebXR` emits **raw WebXR**
  poses (it runs `nueToWebXR` over the NUE-stored `odometryPath`). Those
  poses are applied as each placed object's _local_ transform under an internal
  `WEBXR_TO_NUE` **basis node** (named `frame-tile-basis`,
  `matrixAutoUpdate = false`), which is itself a child of the injected
  AR-space node (`arWorldGroup`). So a tile's world pose =
  `alignment × WEBXR_TO_NUE × pose` — the camera's chain. This mirrors
  `webxr-session`'s `basisChangeNode` and `OccupancyCubesVisualizer`.
  - Parenting at the **scene root** instead (the pre-2026-06-13 bug)
    leaves tiles East/North axis-swapped (missing `WEBXR_TO_NUE`) and
    detached from the alignment matrix. The decisive regression guard is
    the world-pose test under a _non-trivial_ alignment in
    `frame-tile-visualizer.test.ts` - an identity fixture passes even
    with the bug present. See the hit-test-reticle / occupancy-cube
    entries in lessons-learned.

## Picture memory, measured

**How:** a synthetic walk with one image per second, replayed by the real
replay mode into the real store and tile stack. three.js counts what it holds
(`renderer.info.memory`) and the bytes are the texture storage it allocates,
mip levels included, on a context that draws nothing
(`test-utils/counting-webgl.ts`), after every object was drawn once. No
frame time: there was no graphics card, so it would say nothing about a phone.

**What it rests on:** the default image size and display divisor for an
823 x 1920 camera: a 411 x 960 JPEG, shown as a 206 x 480 texture of 526,784
bytes with mipmaps. The less common 1199 x 1080 camera gives 300 x 270, about a
fifth less. While a tile is shown, its decoded bitmap (about 0.4 MB) is held as
well, outside this count.

- **Without a cap** ("Max frame tiles" at 0), the most held at once is every
  image, on a line and on a loop, for a replay from start to end, a jump to the
  end and a live session alike:
  - 1800 images: 1800 textures, 948 MB
  - 3600 images: 1896 MB
  - 7200 images: 3793 MB
  - A jump to the end also decodes all of them at once.
- **With the default cap of 100:** 100 textures, 53 MB at every length, plus
  one picture being decoded. A jump to the end of 3600 images decodes 101 of
  them.
- One geometry in all cases, and nothing of the tiles is left after `dispose()`.

**Why a cap by count,** at 3600 images:

- **By count, the nearest stay (chosen):** 53 MB at 100, whatever the walk. The
  user stops seeing the tiles farther away than the nearest 100. Price: on a
  600-image loop walked six times, a replay decodes about 3.5 pictures per
  image instead of one, because the rounds share the cap.
- **By distance:** no bound. Within 50 m: 21 MB on a line at 1.3 m/s, 243 MB on
  that loop, 1280 MB at 0.3 m/s, and all 1896 MB for a recording that stands
  still.
- **Smaller textures:** 473 MB at divisor 4, 117 MB at 8. Every tile stays, at
  51 x 120 pixels at 8, and both memory and draw calls still grow with the length.
- **The value,** swept: 26 MB at 50, 53 at 100, 132 at 250, 263 at 500, 527 at
  1000, 1054 at 2000 (the slider's end). The cap is needed for an hour as long
  as less than about 1.9 GB is available. Divisor 8 without a cap would do for
  recordings of up to an hour where about 120 MB and 3600 draw calls are
  acceptable.

## Tests

- `frame-tile-visualizer.test.ts`: pose chain, scale (also
  through a revisit correction), eviction, disposal.
- `frame-tile-visualizer.property.test.ts`: the cap holds for any order of
  calls. A new way to create a tile belongs in it.
- `replay/replay-frame-tile-memory.test.ts`: the cap in a real replay (start
  to end, jump, loop, back to the start, pause, leaving, a second replay).

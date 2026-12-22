# splat-layer.ts

## Purpose

Draws the stretches of a splat package with Spark
(`@sparkjsdev/spark` 2.4.0): a three.js group a page adds to its own scene.
The only module that names Spark.

## Public API

`createSplatLayer({ renderer, onChange }) -> SplatLayer`:

- `renderer` - the `WebGLRenderer` that draws the scene the group is in.
- `onChange()` - the picture is out of date: render once, soon, never
  inside the call. A page that renders on demand must follow it: Spark sorts
  the splats in a worker after a frame, then asks for another.
- `loadSpark` - tests only.

`SplatLayer`:

- `group` - add it to the scene. Its frame is the package's: metres, y up.
- `add(number, stretch) -> Promise<StretchLoad>` - loads what the reader's
  `readStretch` read: `loaded`; `removed` when it was removed, or the layer
  disposed, meanwhile; `failed` with a reason for a log when Spark or its
  script could not load (the number is free again, and a script that did not
  arrive is fetched anew). Rejects with a RangeError for a number that is
  there already.
- `setShown(number, shown)` - also while it loads.
- `remove(number)` - frees it; a stretch still loading is dropped when it
  arrives.
- `drawn(number) -> Promise<boolean>` - true once a rendered frame held the
  stretch, false when it is removed first. It waits for as long as the
  stretch is hidden or the page does not render. "Held" is not "visible": a
  stretch behind the camera counts.
- `stats()` - per loaded stretch its splats, whether it is shown and its
  box; the splats shown; the box round the shown stretches
  (`splat-bounds.ts`), or null.
- `dispose()` - frees everything and takes the group out of the scene.
- `setShown`, `remove` and `drawn` throw a RangeError for a number that is
  not there.

## Invariants & assumptions

- **Loaded only when needed.** Spark is a script of 3 MB (1 MB gzipped).
  It is imported with `import()` at the first `add`. Rules in
  `config/.dependency-cruiser.cjs` and `src/app-bundle.test.ts` hold that.
- **Nothing is turned or scaled.** The positions reach the picture as the
  PLY has them; the browser test fails when an axis is negated.
- **Full precision** (`extSplats`): Spark's smaller form stores a position
  as three 16-bit floats, whose step grows with the distance from the
  origin. Measured on a drawn stretch of 99,000 splats: at the origin up to
  4 mm off, 50 m away up to 16 mm, 200 m away up to 63 mm (31 mm on
  average). At 200 m the picture is visibly different from the one at the
  origin (surfaces shift and grow gaps, about 2 % mean colour difference);
  with full precision the two are the same. It costs 16 bytes more per
  splat, in the page and again on the graphics card.
- **One stretch loads at a time.** Each load running beside another would
  start a worker of its own, which Spark keeps with its memory.
- **Under a content security policy** the page needs `'wasm-unsafe-eval'`
  in `script-src` and `worker-src blob:` (tried in Chromium on
  `splat-view-check.html`: without either one a stretch stays loading for
  ever and nothing is reported to the page).
- One layer per scene: each brings a renderer of Spark's, which draws every
  splat in the scene.
- The app state (which stretch is loading, loaded, refused, shown) is in
  `splat-view-slice.ts`; this module holds only the three.js objects and
  what it needs to end a load correctly.

## Memory

Measured in headless Chromium, one stretch of 396,000 splats, after a
garbage collection:

- In the page 12.7 MB of arrays (32 bytes per splat), and as much again in
  textures on the graphics card. `remove` gives both back.
- Shared by all stretches, sized by the most splats ever shown together:
  about 8 MB in the page, and on the graphics card two sets of 16 bytes per
  splat (one while the camera has not moved) and 4 for their order (14 MB for this one). They are kept until
  `dispose`.
- Two workers with about 9 MB each. `dispose` ends the sorting one; the
  loading one is Spark's own and stays until the page closes.
- The PLY itself (22 MB) is not kept: Spark's mesh holds on to the options
  it was made with, so the PLY is taken out of them after loading.

The array sizes follow from the splat count; 400,000 splats take 12.8 MB. A
trained splat with view-dependent colour (`f_rest_*` in its PLY) takes more:
not measured.

## What a viewer will want, and how Spark does it (not built)

- **Several stretches at once:** add them; Spark sorts all of them together.
  Six of 400,000 splats are 2.4 million splats in one sort and one draw.
- **Fewer splats on a phone:** make the mesh with `lod: true`, which builds
  a tree of merged splats while loading, and the renderer with `enableLod`
  on (off here, it would start one more worker) and a `lodSplatCount`: Spark
  then draws at most that many. Tried with full precision on: 396,000
  splats and a limit of 50,000 drew 49,996; building the tree took 1 s here
  and holds 467,000 splats beside the full set.
- **Fading a weak stretch:** `mesh.opacity`, 0 to 1, per stretch, and
  `mesh.recolor` for a tint. Tried: 0.3 dimmed the picture and cost one
  new sort, as a camera move does, so a slow fade is as dear as a moving
  camera.

## Example

```ts
const layer = createSplatLayer({ renderer, onChange: requestRender });
scene.add(layer.group);
const stretch = await read.readStretch(1);
if (stretch.kind === "read") {
  const load = await layer.add(1, stretch);
  if (load.kind === "loaded" && (await layer.drawn(1))) hideSpinner();
}
```

## Tests

- `splat-layer.test.ts` with a stand-in for Spark: the fetch at the first
  stretch and again after a failed one, one load at a time, hiding and
  removing while loading, stats, drawn, a stretch that fails, dispose.
- `playwright-tests/splat-view-check.spec.js` with the real Spark: where the
  splats appear, hiding, a refused file, the policy.
- `src/app-bundle.test.ts`: which pages reach Spark.

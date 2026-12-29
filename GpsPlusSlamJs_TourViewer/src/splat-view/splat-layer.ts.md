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

`splatDecoder() -> Promise<DecodeSplat>` - Spark's reader of SPZ files, for
`read-splat-package.ts`: gives the splats ready to draw (a stretch's `decoded`), and
where and how solid each is. Rejects where WebAssembly is refused or Spark does not
arrive; the reader itself for a file it cannot read.

`SplatLayer`:

- `group` - add it to the scene. Its frame is the package's: metres, y up.
- `add(number, stretch) -> Promise<StretchLoad>` - loads what the reader's
  `readStretch` read: `loaded`; `removed` when it was removed, or the layer
  disposed, meanwhile; `failed` with a reason for a log when the browser
  refuses WebAssembly, or Spark or its script could not load (the number is free again, and a script that did not
  arrive is fetched anew). Rejects with a RangeError for a number that is
  there already.
- `setShown(number, shown)` - also while it loads.
- `setOpacity(number, opacity)` - 0 to 1, also while it loads; 1 until it is
  set. A stretch below 0.01 is not drawn. A new value costs one new sort, as
  a camera move does, so a slow fade is as dear as a moving camera.
- `settled(number)` - whether the last frame held the stretch and Spark has
  nothing left to sort, nor a turn to sort for: after a leap to another place, `drawn` is true long
  before the picture is right. False for a number that is not there.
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
- `setShown`, `setOpacity`, `remove` and `drawn` throw a RangeError for a number that is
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
- **Sorted as the trainer sorts** (`sortRadial: false`): by depth along the
  view. Spark's default sorts by the distance from the eye, and the two
  disagree most for large splats near the edge of a wide picture: what
  stands behind a wall then shines through it, differently from every place.
  - Measured on 14 trained splats of 5 recordings, 191 views the training
    had no photo of: in a small room the picture came 3.7 dB nearer to the
    photos (17.8 to 21.5) and 8.5 dB nearer to the trainer's own, in a dense
    walk 0.2 to 0.5 dB, outdoors nothing (0.03 or less). No photo lost more
    than 0.1 dB.
  - The price is that this order changes when the camera turns, which the
    other one's does not, and not when it only moves a little. Spark sorts
    anew after a turn of 2.6 degrees; the layer asks for it after half a
    degree. A picture 2.5 degrees late had 1.9 % of its pixels visibly wrong
    (more than 10 of 255 off), one a degree late 0.6 %.
- **Tried and left at Spark's default,** because no picture and no mean
  flicker moved by more than 0.1 dB or 2 %: full precision for the drawn
  copy too (`accumExtSplats`, twice its graphics memory) and the trainer's
  smallest splat width (`preBlurAmount` 0.1 and 0.3).
- **One stretch loads at a time, per layer.** Each load running beside
  another would start a worker of its own, which Spark keeps with its
  memory. The queue is not shared by the page's layers: a load of Spark's
  may never end (next point), and one queue would then keep every later
  layer waiting. So the first load of a new layer can run beside what a
  disposed one was still loading, at the cost of a second worker. Spark
  itself runs at most four loads at once; four that never end leave none for
  the rest of the page's life.
- **Under a content security policy** the page needs `'wasm-unsafe-eval'`
  in `script-src` and `worker-src blob:`.
  - Without the first, `add` ends as `failed`: before Spark is fetched, an
    empty WebAssembly module is compiled, which the browser refuses in the
    same way. Spark's own compile fails without a word to the page. The same
    goes for a browser without WebAssembly. The empty module needs no
    memory to speak of, so it does not find a device with too little left
    for Spark's own.
  - Without the second a stretch stays loading for ever and nothing is
    reported to the page (tried in Chromium on `splat-view-check.html`).
- **After a lost WebGL context, make a new layer.** Spark does not listen for
  the loss. A sort waiting for its numbers from the graphics card at that
  moment fails, and Spark still counts it as running, so it may never sort
  again: the order stays that of the old camera, and a stretch added later
  never appears. On the canvas's `webglcontextrestored` the page disposes
  the layer, makes a new one and adds the stretches again, read anew from
  the package (their PLYs are not kept). Read in the source of Spark and
  three.js, not tried.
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

The array sizes follow from the splat count; 400,000 splats take 12.8 MB.

**View-dependent colour** (`f_rest_*` in the PLY) takes more. Computed from
Spark's source, not measured:

- Per splat, in the page and again on the graphics card: 32 bytes without
  it, 48 at degree 1, 64 at degree 2, 96 at degree 3.
- At degree 3, 400,000 splats take about 38 MB on each side, and five such
  stretches about 190 MB on each side.
- Saved stretches of 52 to 73 MB carry it: 400,000 splats without it are a
  PLY of 22 MB.

## What a viewer will want, and how Spark does it (not built)

- **Several stretches at once:** add them; Spark sorts all of them together.
  Six of 400,000 splats are 2.4 million splats in one sort and one draw.
- **Fewer splats on a phone:** make the mesh with `lod: true`, which builds
  a tree of merged splats while loading, and the renderer with `enableLod`
  on (off here, it would start one more worker) and a `lodSplatCount`: Spark
  then draws at most that many. Tried with full precision on: 396,000
  splats and a limit of 50,000 drew 49,996; building the tree took 1 s here
  and holds 467,000 splats beside the full set.
- **Tinting a stretch:** `mesh.recolor`.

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

- `read-spz-package.test.ts`: the decoder, with the real Spark.
- `splat-layer.test.ts` with a stand-in for Spark: a stretch that was read already, the fetch at the first
  stretch and again after a failed one, the order and when a turn asks for a
  new one, one load at a time, hiding and
  removing while loading, fading, stats, drawn and settled, a stretch that fails, a browser
  that refuses WebAssembly, a disposed layer's load that never ends, dispose.
- `playwright-tests/splat-view-check.spec.js` with the real Spark: where the
  splats appear, how a long thin one lies, hiding, a refused file, the
  policy and one without WebAssembly.
- `src/app-bundle.test.ts`: which pages reach Spark.

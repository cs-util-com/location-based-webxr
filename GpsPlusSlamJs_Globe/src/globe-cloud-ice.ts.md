# globe-cloud-ice.ts

## Purpose

The high ice clouds of the globe: drawn-out streaks on one curved sheet about
9 km up, two reads of a texture and the cloud map a pixel. A ray march there
read up to 111 texels a pixel and drew soft blobs, where real ice clouds are
streaks. `globe-cloud-shell-volume-pass.ts` draws the sheet.

The idea of one sheet of drawn-out streaks was seen in the open-source renderer
[Cloud Atlas](https://github.com/Michalogene/cloud-atlas) (MIT). No code of it
is used here.

## Public API

- `CLOUD_ICE`: the constants: the tile's side (512 texels), its period on the
  layer (16 of the field's cells, 6 km each) and the wider read's (64), the 40
  steps along the wind, the densest streak's optical depth (0.9), the fade-in
  (1.5 s) and the longest frame it counts (50 ms). Chosen by eye.
- `iceBakeStrips()`: the tile's drawing, one entry a frame: the pass, the rows
  and the texture reads.
- `createIceStreaks(renderer, lattice)` returns `IceStreaks`:
  - `step(nowMs)`: once a frame that draws the sheet. Draws the next strip, or
    fades in once the tile is whole; returns the sheet's share, 0 to 1. The
    render target is put back.
  - `texture`: the tile, to be read only once `step` has returned more than 0.
  - `redraw()`: the drawing and the fade again from the start.
  - `dispose()`: both targets, both programs and the context listener.
- `CLOUD_ICE_GLSL`: `iceSheet`, a chunk of the shell's fragment. It uses the
  shell's uniforms and map read and `atmSoftPhase` of the framework's soft
  light. `CLOUD_ICE_TUFTS_GLSL`, `CLOUD_ICE_SMEAR_GLSL`: the tile's two passes
  (exported for the tests that count their reads).

## Invariants and assumptions

- **No frame carries the drawing.** The noise is read once a texel into a first
  picture (tufts, veil, the wind's turn: 16 reads, 4 strips), then drawn out
  along the wind with one read a step (40 reads, 8 strips). That is 14.7
  million reads in 12 frames, at most 1.31 million in one; with the noise read
  at every step in one frame it was 168 million.
- **It never pops.** Nothing is drawn before the tile is whole; then the sheet
  fades in by the time passed, at most 50 ms a frame, so a slow frame or a page
  that slept does not jump it in.
- The mipmaps are made with the last strip only.
- **A strip counts only when it was drawn** (the mesh's `onAfterRender`). An app
  that compiles programs ahead turns draws into compiles; such a strip is drawn
  in the next real frame, so the tile never keeps an empty band. An app that
  runs a compile-only frame before each shown one can draw two strips in a
  shown frame once their programs are ready: up to 2.62 million reads.
- `redraw()` (through `GlobeViewAir.redrawTables`) is for the end of a phase
  nobody saw: the sheet then fades in before the user's eyes.
- A restored graphics context starts the drawing and the fade again: three gives
  the targets back empty.
- The streaks repeat after 16 of the lattice's cells and the wider read after
  64; both divide the lattice's 1,024, so nothing tears where its offset wraps.
- The cover is the cloud map's times the layer's `cover`. Where it is 0 there is no ice, however dense the veil (`cloudIceRegion`, the shader's rule in TypeScript).

## Known limits

- The ice casts no shadow on the ground. Real ice clouds take little light; the
  march it replaced cast a faint one.
- From above the veil is wider and fainter than the march's blobs.
- No frame time was measured on a phone.

## Tests

`globe-cloud-ice.test.ts`: the reads of a frame and in all, counted from the
shaders' own text; every row of both passes once and in order; the period; one
strip a frame and mipmaps with the last; no strip counted that was only
compiled; the fade-in without a jump; a lost
context and a redraw; dispose. What the sheet is drawn with is in
`globe-cloud-shell-volume-pass.test.ts`.

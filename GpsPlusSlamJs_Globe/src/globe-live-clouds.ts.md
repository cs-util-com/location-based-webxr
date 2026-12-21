# globe-live-clouds.ts - today's clouds from a satellite picture

- Purpose: with the link switch `clouds=live` (OsmDemo's `url-state.ts`, the
  globe lab's hash), the globe shows today's cloud cover instead of the
  fixed NASA map: NOAA's Global Mosaic of Geostationary Satellite Imagery
  (GMGSI), the hourly longwave infrared (about 12 um) mosaic, fetched once
  per page load from nowCOAST's WMS (the `live-clouds` registry entry in
  `globe-sources.ts`), turned into cover by a brightness ramp and composed
  with the fixed map into ONE one-channel texture, which replaces the fixed
  map in `surfaceUniforms.uClouds` for every cloud reader (the surface, its
  shadow, the shell, the volumes) in the same step (`globe-surface.ts`'s
  `updateClouds`). Without the switch nothing is created and nothing is
  requested.
- Public API:
  - `LIVE_CLOUDS` - the layer, the picture's size (2048 x 1024), the ramp
    (`rampLow` 110, `rampHigh` 180, grey levels 0-255), the polar blend
    (`fullLatDeg` 67, `noneLatDeg` 71), the fetch timeout (20 s), the byte
    budget (`maxBytes`, 4 MB; the picture is about 0.3 MB) and the composed
    map's width (4096, capped by the device's largest texture).
  - `liveCloudsUrl()` - the GetMap request: the whole Earth, WMS 1.3.0,
    `crs=EPSG:4326` with `bbox=-90,-180,90,180` (latitude first, as 1.3.0
    orders EPSG:4326), `format=image/jpeg`.
  - `liveCloudCover(grey)` - `smoothstep(rampLow, rampHigh, grey)`, through
    the package's one `smoothstep` in `globe-ease.ts` (on the
    ramp-normalised grey).
  - `livePolarWeight(latDeg)` - the live picture's share: 1 to 67 degrees,
    a smooth step to 0 at 71, 0 beyond, both hemispheres.
  - `LIVE_CLOUDS_GLSL` - the GLSL twins of both, built from the same
    numbers (the cover there takes the grey level as 0-1).
  - `fetchLiveClouds(io?)` - fetches and decodes the picture off the main
    thread (`createImageBitmap` with no colour conversion and no
    premultiplying, and no `imageOrientation`: browsers that ignore the
    options would hand the picture back unturned, so the compose pass turns
    it); resolves null with ONE `console.warn` on a network error, a
    refusal, a fetch slower than the timeout (aborted), a body over the
    byte budget (declared or real; not decoded), a failed decode or a
    picture not 2048 x 1024 (closed). `io` injects `fetch`, `decode`,
    `warn`, `timeoutMs` (tests).
  - `createLiveClouds(options?)` returns `{ texture(fixed), update(renderer,
fixed, fixedReady), state(), dispose() }`. The fetch starts at once
    (`options.fetchPicture`; the default is the page's one source, which
    fetches the file on its first call and keeps it, and decodes it afresh
    for each globe, so a globe made again, as OsmDemo's after an AR
    session, asks the service no second time). `update` waits
    for the fixed map (`fixedReady`: the cloud map's preview has settled),
    uploads the picture on one frame and composes on a later one
    (`LiveCloudBuilder`, a seam; the real one is module-private), and
    composes again whenever the fixed map changes (the full 8,192 map
    after the preview). `texture(fixed)` is the composed map once in, else
    `fixed`. `state()`: `status` (`fetching`, `decoded`, `uploaded`, `in`,
    `failed`, `lost`), `swapAtMs` (page ms of the first swap) and `error`.
  - Types `LiveCloudBuilder`, `LiveCloudsOptions`, `LiveClouds`.
- Invariants & assumptions:
  - The ramp was chosen on a real picture (2026-12-21 07:00Z), grey
    levels by region (median): clear subtropical sea 71-72, Australia 35,
    the Sahara 96, a North Atlantic storm's tops 187, snowy Siberia 186,
    Canada 161, Europe 123. Three ramps swept, mean cover within 60
    degrees: 95/165 gives 0.30, 110/180 0.21, 125/195 0.14; the fixed map
    has 0.23. 110/180 keeps clear sea at 0, the storm at 0.88 and the
    desert at 0.16, and matches the fixed map's density, so the look of the
    clouds (volume, shadows) stays tuned. A `rampLow` at or under about 95
    would change that verdict: the Sahara's cool morning ground and half of
    Europe would turn to haze. A `rampHigh` at or over about 195 would thin
    the storm to 0.81 and drop thin cirrus.
  - The polar blend: the picture's data ends between 71.5 and 73 degrees
    (71.5 at its lowest, near 42-48 degrees east) and is pure WHITE beyond,
    which would read as overcast; so the live share is whole to 67 and gone
    at 71, under the lowest edge. A `noneLatDeg` of 72 or more would show
    a white rim over the Barents Sea; the fixed map's clouds take the poles.
  - Limits, from the thermal picture: low fog and stratus are about as
    warm as the ground and show as clear (the subtropical stratocumulus
    decks off Peru, Namibia and California among them); cold snow and ice
    can show as cloud (winter Siberia, Canada); the picture is two to three
    hours old (the service's own latency).
  - The composed map wraps in longitude and has mipmaps, as the fixed full
    map does; its rows run from the south, as the cloud map's do, and the
    compose pass reads the picture's rows from the north
    (`1.0 - vUv.y`; WebGL never flips an ImageBitmap). With the
    live clouds the view holds the clouds still (`globe-view.ts`: no
    drift, or the real bands would slide off their places).
  - Once per page load, no polling: a failed fetch keeps the fixed map for
    the session. A lost WebGL context shows the fixed map until it is
    restored; the decoded picture is kept, so it is composed again without
    a second fetch. A GPU step that throws ends in the fixed map with one
    warning, never into the render loop, and frees what it made (the
    uploaded texture, the render target). A compose program that fails to
    link counts as a throw (three.js only logs it; the builder reads the
    program's `diagnostics.runnable`).
  - The upload and the compose run on separate frames, so the swap costs
    no long frame (the branch preview's `perf=1` measures it).
- Tests: `globe-live-clouds.test.ts` (the URL, the ramp below, inside and
  above, the polar weight at 60, 72 and 80 degrees in both hemispheres and
  the GLSL twin's numbers, the fetch's fallback on a network error, a
  refusal, a failed decode and a timeout with one warning each, the decode
  options with no orientation, the byte budget (declared and real) and the
  wrong picture size, one request per page for two globes, the staged
  swap and its recompose on a new fixed map, the fallback when the GPU step
  throws, the reason kept when the source rejects, the context loss and
  restore without a second fetch, a late picture freed after dispose, and
  the real GPU builder on a fake renderer: the picture's rows turned in the
  compose shader, the renderer's state put back, and its work freed when
  the program does not link, the compose throws or the upload throws); `globe-surface.test.ts` (no request
  without the switch, one with it, the credits, the composed map in
  `uClouds`); `globe-view.test.ts` (the clouds hold still with the live
  clouds).

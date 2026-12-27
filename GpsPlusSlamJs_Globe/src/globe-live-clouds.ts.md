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
  - `LIVE_CLOUDS` - the layer; the picture's size, 4096 x 2048 (about 10 km
    a pixel; the service's own is about 3 km, and it refuses 8192 wide) and
    `saverWidth` 2048 (about 20 km, with the browser's data saver); the ramp
    (`rampLow` 110, `rampHigh` 180, grey levels 0-255); the polar blend
    (`fullLatDeg` 67, `noneLatDeg` 71); `noDataGrey` 240; the fetch timeout
    (20 s); the byte budget (`maxBytes`, 1.5 MB; the real file measured
    about 545 kB at 4096 and 160 kB at 2048); the composed map's width
    (`composeWidth` 4096, capped by the device's largest texture); and
    `strips` 8, the strips the picture goes to the GPU in.
  - `liveCloudsUrl(width?)` - the GetMap request: the whole Earth, `width`
    wide (default 4096) and half as high, WMS 1.3.0, `crs=EPSG:4326` with
    `bbox=-90,-180,90,180` (latitude first, as 1.3.0 orders EPSG:4326),
    `format=image/jpeg`.
  - `liveCloudCover(grey)` - `smoothstep(rampLow, rampHigh, grey)`, through
    the package's one `smoothstep` in `globe-ease.ts` (on the
    ramp-normalised grey).
  - `livePolarWeight(latDeg)` - the live picture's share: 1 to 67 degrees,
    a smooth step to 0 at 71, 0 beyond, both hemispheres.
  - `liveComposedCover(fixedCover, grey, nearMax, latDeg)` - one place's
    composed cover: the live cover blended by `livePolarWeight` with the
    fixed map's, or the fixed map's alone where the pixel or one of its
    four neighbours (`nearMax`, the brightest) is at or over `noDataGrey`.
  - `LIVE_CLOUDS_GLSL` - the GLSL twins of the three, built from the same
    numbers (grey levels 0-1 there).
  - `fetchLiveClouds(io?)` - fetches the picture with no Referer
    (`referrerPolicy: "no-referrer"`: the map demo's address holds the
    place and the camera, and the privacy page says the service receives
    no position, whatever the page's own policy), hands the decoder the
    file with its declared `content-type` (also when the body was read as
    it streamed), and decodes it off the main
    thread (`createImageBitmap` with no colour conversion and no
    premultiplying, and no `imageOrientation`: browsers that ignore the
    options would hand the picture back unturned, so the compose pass turns
    it); resolves null with ONE `console.warn` on a network error, a
    refusal, a fetch slower than the timeout (aborted, the timer cleared), a
    body over the byte budget (declared, or counted while it streams: the
    download is aborted at the first chunk past it; not decoded), a failed
    decode or a picture not of the size asked for (closed). `io` injects
    `fetch`, `decode`, `warn`, `timeoutMs` and `width` (tests, data saver).
  - `createLiveClouds(options?)` returns `{ texture(fixed), update(renderer,
fixed, fixedReady), state(), dispose() }`. The fetch starts at once
    (`options.fetchPicture`; the default is the page's one source per
    width, which fetches the file on its first call and keeps it, and
    decodes it afresh for each globe, so a globe made again, as OsmDemo's
    after an AR session, asks the service no second time). `saveData`
    asks for the 2048 picture; `composeWidth` sets the composed map's
    width. The decoded picture is cut into strips of whole rows off the
    main thread (`createImageBitmap` crops, the same options) and freed.
    `update` waits for the fixed map (`fixedReady`: the cloud map's preview
    has settled), uploads one strip a frame (the first starts the compile),
    composes on a frame after the last once the program linked
    (`LiveCloudBuilder`, a seam; the real one is module-private), and
    composes again whenever the fixed map changes (the full 8,192 map after
    the preview). `texture(fixed)` is the composed map once in, else
    `fixed`. `state()`: `status` (`fetching`, `decoded`, `uploading`,
    `uploaded`, `in`, `failed`, `lost`), `swapAtMs` (page ms of the first
    swap) and `error`.
  - Types `LiveCloudBuilder`, `LiveCloudsOptions`, `LiveClouds`.
- Invariants & assumptions:
  - The ramp was chosen on a real 2048 picture (07:00Z), grey levels by
    region (median): clear subtropical sea 71-72, Australia 35, the Sahara
    96, a North Atlantic storm's tops 187, snowy Siberia 186, Canada 161,
    Europe 123. Three ramps swept, mean cover within 60 degrees: 95/165
    gives 0.30, 110/180 0.21, 125/195 0.14; the fixed map has 0.23. 110/180
    keeps clear sea at 0, the storm at 0.88 and the desert at 0.16, and
    matches the fixed map's density, so the look of the clouds (volume,
    shadows) stays tuned. A `rampLow` at or under about 95 would change
    that verdict: the Sahara's cool morning ground and half of Europe would
    turn to haze. A `rampHigh` at or over about 195 would thin the storm to
    0.81 and drop thin cirrus.
  - Narrower ramps for harder edges, swept on four 4096 pictures (04Z,
    08Z, 11Z and a fresh JPEG), mean cover within 60 degrees (plain, by
    area in brackets): 110/180 gives 0.189 to 0.245 (0.165 to 0.214),
    120/170 0.004 less, 130/165 about 0.017 less. 120/170 keeps the cover
    but looked no crisper over Europe at about 3,000 km; 130/165 thins it
    and looked only slightly crisper. The edges' softness comes mostly from
    the filtering and the shading, so 110/180 stays. The 4096 picture
    itself is what makes the edges sharper (twice the detail of 2048).
  - The polar blend: the picture's data ends between 71.5 and 73 degrees
    (71.5 at its lowest, near 42-48 degrees east) and is pure WHITE beyond,
    which would read as overcast; so the live share is whole to 67 and gone
    at 71, under the lowest edge. A `noneLatDeg` of 72 or more would show
    a white rim over the Barents Sea; the fixed map's clouds take the poles.
    The white comes lower at times (about 70 N east of 30 E, 68 S): there
    `noDataGrey` keeps the fixed map.
  - `noDataGrey` 240: every picture has a white no-data column at the
    antimeridian (it read as an overcast line from pole to pole), and the
    edges of the polar white. The brightest real cloud top more than 4
    pixels from white was 239 in seven hourly 2048 pictures, 234 and 230 in
    the 4096 ones; grey of 240 or more came only within about 8 pixels of
    the white at 4096 (the JPEG's fringe, the same ground width as 4 pixels
    at 2048). The pixel's four neighbours, one texel away, are tested too,
    so the filtered fringe next to the white counts as no data.
  - Limits, from the thermal picture: low fog and stratus are about as
    warm as the ground and show as clear (the subtropical stratocumulus
    decks off Peru, Namibia and California among them); cold snow and ice
    can show as cloud (winter Siberia, Canada); the picture is two to three
    hours old (the service's own latency).
  - The composed map wraps in longitude and has mipmaps, as the fixed full
    map does; its rows run from the south, as the cloud map's do, and the
    compose pass reads each strip's rows from the north (`1.0 - vUv.y`;
    WebGL never flips an ImageBitmap). Each strip fills its band of the
    map (viewport and scissor; `uBand` gives the band's place, so the
    latitude and the fixed map's place come from the whole map); the render
    of the last band makes the mipmaps, once. The target is made with
    mipmaps on, since three sizes its storage's levels when it is first
    bound. With the live clouds the view holds the clouds still
    (`globe-view.ts`: no drift, or the real bands would slide off their
    places).
  - The compose program is compiled ahead, with the first strip's upload
    (`compileAndCheckPrograms`, with a render target bound: the program's
    key depends on one; three only logs a failed link, and only while
    shader errors are checked, and `ownsFailure`, as only this pass draws the
    material and the fixed map stays when it fails). Its material lives as long as the builder,
    so neither the first compose nor a recompose compiles.
  - The wait for that compile is the module's own (`compileWatchingContext`),
    not three's `compileAsync`: `renderer.compile`, then each material's
    program asked every 10 ms whether it is ready, as three 0.185.1 does,
    but the wait stops and rejects once the canvas fired
    `webglcontextlost` since the compile began, or when a material has no
    program. three's own poll reads
    `properties.get(material).currentProgram.isReady()` unguarded: a lost
    and restored context replaces three's properties table (its
    `initGLContext`), so that poll would throw a `TypeError` in a timer,
    outside any catch, and its promise would never settle; while the
    context stays lost no program reports ready, so it would poll for good.
    The rejection reaches `compileAndCheckPrograms` as a failed compile,
    which `createLiveClouds` ignores, since the loss already counted
    (`contexts`): after the restore the strips go up again and the program
    is compiled again in the new context.
  - Once per page load, no polling: a failed fetch keeps the fixed map for
    the session. A lost WebGL context shows the fixed map until it is
    restored; the strips are kept, so they go up and are composed again
    (and the program compiled again) without a second fetch. A GPU step
    that throws ends in the fixed map with one warning, never into the
    render loop, and frees what it made (the uploaded strips, the render
    target). A compose program that fails to link counts as a throw. A cut
    that fails frees the strips already cut and the picture; any failure
    frees the cut strips at once (the fixed map stays for the session).
  - The compose pass (its material and triangle) is freed only after the
    compile of it and the check after it have ended: the wait asks the
    material's program every 10 ms until it is ready, and a material freed
    under it has no program (a globe disposed during the compile: leaving
    the world view, starting AR). A lost context ends the wait, so a globe
    disposed while the context is lost frees the pass then, at the next
    10 ms step (three's own poll would never have ended while the context
    stayed lost, and after a restore would have thrown once and never
    settled, so the pass was kept for the page's life). The probe target
    is freed when the check resolves (at the latest after its 15 s
    timeout); the wait does not read it.
  - The memory held once the live map is in, at 4096 (from the code's
    sizes; a phone not measured): the cut strips as ImageBitmaps, 4096 x
    2048 RGBA, about 32 MiB (kept for a lost context); the 8 strip textures,
    the same 32 MiB on the GPU (kept for a recompose); the composed map,
    4096 x 2048 one channel with its mipmaps, about 11 MiB (8 MiB and a
    third). With data saver (2048) the first two are a quarter, about 8 MiB
    each.
  - The frame cost, measured on a desktop GPU (Chromium, D3D11) with the
    real module, a fixed map of 8192 x 4096 and the globe drawn each frame,
    two runs each, per frame CPU ms: the whole 4096 picture in one upload
    was a frame of 88 to 140 ms (so it goes in strips); a 4096 x 256 strip
    3 to 9 ms (one of 25 and one of 28 in sixteen); the compose of all
    bands 3 to 7 ms at `composeWidth` 4096 and 2048 alike; a recompose 1 to
    3 ms. At most one frame was dropped while the strips went up. The 2048
    picture's strips cost 1 to 4 ms (one of 14). So `composeWidth` stays
    4096 on every device class; a phone was not measured.
- Tests: `globe-live-clouds.test.ts` (the URL at both widths, the ramp below,
  inside and above, the polar weight at 60, 72 and 80 degrees in both
  hemispheres, the composed cover with and without no-data, the GLSL twins'
  exact lines, the fetch's fallback on a network error, a refusal, a failed
  decode and a timeout with one warning each, the abort and the cleared
  timer, no referrer sent, the declared type handed to the decoder (a
  streamed body and a whole one), the decode options with no orientation,
  the byte budget (declared,
  and an undeclared body stopped and aborted as it streams past it) and the
  wrong picture size, a width asked for and the half-size
  picture with data saver, one request per page for two globes, the staged
  swap and its recompose on a new fixed map, one strip a frame, a program
  that did not link, the fallback when the GPU step throws, the cut strips
  freed at once when it does, the reason kept
  when the source rejects, the context loss and restore without a second
  fetch, a late picture freed after dispose, and the real GPU builder on a
  fake renderer: the strips cut with their options and the picture freed,
  a failed cut freeing what was cut, one band per strip with the mipmaps
  made once, the compile ahead with a target and errors checked, the
  picture's rows turned, the four neighbour reads and the band's latitude
  in the compose shader, the compose pass freed only after a compile still
  running at dispose has ended, a context lost and restored during the
  compile (swept over the loss at 0, 10 and 25 ms and the restore 0 and
  15 ms later) with no throw and the map in after, and the pass freed when
  disposed while the context is lost (on a fake renderer with three
  0.185.1's compile, its own poll copied and a properties table a restore
  replaces), the
  program kept for a recompose, the renderer's state put back, the texel
  size, the composed width and its device cap, and its work freed when the
  program does not link, the compose throws or the upload throws);
  `globe-live-clouds.property.test.ts` (fast-check: the cover stays within 0-1
  and never falls as the grey rises; the polar weight stays within 0-1, is
  the same north and south and never grows toward a pole; the composed
  cover lies between the fixed and the live cover and is the fixed one
  where there is no data);
  `globe-surface.test.ts` (no request without the switch, one with it, the
  credits, the composed map in `uClouds`); `globe-view.test.ts` (the clouds
  hold still with the live clouds).

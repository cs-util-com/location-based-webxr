# globe-terrain.ts - the globe's relief carrier, prepared

- Purpose: the tile library's own terrain tiles carry the relief; this
  makes the carrier usable before it enters the flight. It fixes the three
  defects a first spike measured:
  1. heights as 32-bit float with linear filtering read 0 m on a device
     without `OES_texture_float_linear` (flat relief): uploaded as R16F;
  2. the tiles drew with the library's material: they get the globe's lit
     copy (night lights, clouds, the water glint), keeping the library's
     displacement, bump maps and bump chunk;
  3. the imagery came from the wrong latitude (at 46.5 N from about
     26.3 N: the library hands the overlay a range normalised in its Web
     Mercator tiling, the imagery is plate carree): ranges are converted
     and the imagery UV is computed per vertex from the geodetic normal. It
     looks like a colour-space step, but the range conversion is the cause (a
     20-degree shift, Sahara for Alps).
- Public API:
  - `GLOBE_TERRAIN`: `maxZoom` 12 (the finest Terrarium zoom the relief
    loads, its default; the globe's city samples its heights at it from the
    same source), `tileDimension` 256 (the height tiles' size by default, AWS Terrarium's;
    Mapterhorn passes 512) and `maxTileDimension` 4096, `programKey` (shared by every terrain
    tile's lit material), `halfFloatStepM(h)` (the step R16F stores at `h` metres: 0.5 m at
    1,000 m, 2 m at 4,000 m, 8 m at 8,848 m), `errorTarget` (2, set on the tiles after the
    plugin registers, since the library's terrain plugin sets 1 in its init; picked by the
    look on real heights over the Alps: 2 draws what 1 draws, mean 0.12 levels and 95th
    percentile 0 at 30 km, for 9.9 MiB of heights a phone descent against 11.5; 4, at 7.7
    MiB, differs by 42 levels). The relief's own tile cache, budgeted per tile format and
    device class (`reliefCacheBudget`, `globe-relief-cache.ts`; 64/48 MB for 256 px heights
    on a phone, the first budget; the constants `cacheBytes` and `cacheFloorBytes` were
    removed, so there is one home for the number): `createGlobeTerrain` gives its renderer a
    new `LRUCache` with the library's unload order. The library shares one cache between
    renderers by default and the globe caps it at 64 MB; in the altitude band both carriers
    loaded into it, it filled and refused every request (at 1,900 km the relief never
    settled, the globe's loaded tiles fell from 178 to 70). In the band both caches are
    resident: the globe's 64 MB plus the relief's budget (128 MB together for AWS on a
    phone). Its own download, parse and node queues too, with the library's limits and order:
    with the shared ones a relief not updated outside the band kept jobs in the parse queue
    ahead of the globe's tiles (at 1,900 km the globe drew 2 tiles with 370 pending; with its
    own queues, 157 loaded). `settled` in the globe lab's state then means the relief's own
    loading.
  - `mercatorToGeographicRange([w, s, e, n])`: a range normalised in Web
    Mercator (0 south, 1 north) as the same box normalised in plate
    carree; RangeError unless four finite numbers in order.
  - `geographicOverlay(imagery)`: the plate-carree overlay as the
    library's terrain plugin calls it: every range converted, the level
    the imagery picks for it (`calculateLevel`; the plugin passes its own
    tile level, up to 14); `tiling` passed through. `init` rejects with a
    RangeError for imagery that is not plate carree (its tiling's
    projection not EPSG:4326 or CRS:84), checked once the imagery has
    initialised, since the library reports "none" before.
  - `useHalfFloatHeights(texture)`: `internalFormat = "R16F"` on a 32-bit
    float texture, once; other textures untouched. Heights stay metres
    (not h - 4,000 m, which would halve the step at the summits): the
    library refills each grid's border from its neighbours in place, and
    an offset copy would miss those refills.
  - `tileGeographicBounds(geometry)`: a tile's box in radians from its
    geodetic normals, its latitude held to the Web Mercator limit (85.0511
    degrees): the library snaps its pole rows to 90 degrees while the
    imagery it asked for ends there. RangeError without normals.
  - `litTerrainMaterial(template, own, bounds, detail?)`: the globe's lit copy for
    one tile: `own`'s map, displacement and bump maps and scales, both
    compile hooks (the library's first, then the globe's), the imagery UV
    from the normal over `bounds` (uniform `uTerrainGeoBounds`, clamped to
    the texture), program key `GLOBE_TERRAIN.programKey`. Heights below 0
    are displaced and bump-shaded as 0: exaggerated sea floors would sink
    10-15 km under the water's imagery at E 3, so the sea keeps the globe's
    surface and colour. The clone and its hooks are `litCopy` from
    `globe-tile-meshes.ts`. The fragment starts with
    `#define GLOBE_FADE_SIDE 1`: the relief's side of the altitude band's
    dither (`globe-surface-material.ts`). With `detail` (`globe-detail.ts`'s
    uniforms, one object for every tile) the detail factor multiplies the
    imagery right after `map_fragment`. A missing or doubled anchor, of the
    detail or of the vertex patches, throws at compile, naming it. The clamp
    of the bump shading rewrites the tile library's own GLSL by pattern: with
    a bump map set, an Error naming `3d-tiles-renderer` when no height read
    matches or one is left unclamped. The detail reads the geodetic normal `vGeoNormal`,
    which the globe's surface hook declares; under a template without that
    hook (an app's own plain ground) the copy declares it in both shaders and
    sets it from the object normal after `beginnormal_vertex`, as the surface
    hook does, so the varying is declared once either way. The copy carries
    `own`'s defines in a fresh object next to the standard material's: a second overlay
    through the library's `ImageOverlayPlugin` declares its layers under the
    `LAYER_COUNT` define, and without it the shader failed to compile and the relief
    vanished; the plugin writes later layer changes to the mesh's material, which is
    this copy.
  - `finestElevationAt(plugin, lat, lon)` (radians): the drawn height at a
    place from the relief's FINEST source level only (z12, the landing's own
    read), null where that tile's heights are not loaded; the plugin's own
    sampler falls back to coarser levels, hundreds of metres off in the Alps,
    which would revise a landing for nothing. Reads the plugin's private
    `_maxSourceLevel`, `_tiling` and `_gridCache` (as `globe-height-keeper.ts`
    does); null, never a throw, if they change (`globe-terrain.finest.test.ts`
    checks the real plugin has them).
  - A height tile whose request failed is asked for again when its tile is
    (`forgetFailedGrids`, `globe-relief-retry.ts`); the library's cache would
    keep the failure for good.
  - `createGlobeTerrain({ url, imagery, template, heightScale, device, maxZoom?, tileDimension?, lazyHeightScale?, keepHeightsBytes?, cache?, ancestorFallback?, meshMaxLevel? })`
    -> `{ tiles, plugin, detail, setDetail(grid, centre), litTiles(), heightScaleStats(), heightKeeperStats(), reliefCache(), reliefFallback(), dispose() }`
    (`ancestorFallback` true draws a tile `url` answers 404 for from the same source's nearest
    ancestor, cropped and upsampled to `tileDimension` (`installReliefFallback`,
    `globe-relief-fallback.ts`, which also says what a failed tile draws without it; Mapterhorn's
    z13-14 exist only under national models, and over the ocean nothing finer than about z5), and
    `reliefFallback()` its counts, null without it; `meshMaxLevel` the relief tree's deepest level,
    at most `GLOBE_TERRAIN.maxMeshLevel` 24: the library builds its tree to the overlay tiling's
    `maxLevel` when that is deeper than its own source levels, so the overlay the plugin reads
    carries it, and the tree refines that deep only near the camera; measurements put z14 at
    level 17, about 6.5 m between vertices, against the default level 15, 25.5 m;
    `reliefTerrainOptions(source, device)` from `globe-relief-source.ts` gives `url`, `maxZoom`,
    `tileDimension`, `ancestorFallback`, `device` and `cache` together; RangeError for a mesh level
    that is not an integer 0-24) (`device` the device class, REQUIRED: the cache defaults to
    `reliefCacheBudget(tileDimension, device)`, so a 512 px source is never squeezed into the 256 px
    budget (with the old 64 MB default Mapterhorn stalled again however it was set up); `cache` the
    app's own `{ maxBytes, minBytes }` in its place; `reliefCache()` the cache's state from
    `watchReliefCache`: bytes used and allowed, its refusals and whether it is `stalled`, full and
    turning tiles away, which measurements found happening silently with 512 px heights, and which
    an app must act on, not only show (`globe-relief-cache.ts.md`); RangeError for an impossible
    budget or a missing or unknown device class, even with `cache` given) (the decoded heights its tiles
    release are kept within `keepHeightsBytes`, `GLOBE_TERRAIN.keepHeightsBytes` 16 MiB by default
    and 0 for none, so a return into the band finds them; `globe-height-keeper.ts`, decided
    2026-10-04; `heightKeeperStats()` gives its counters, and `dispose` gives the grids back) (a
    change of `plugin.heightScale` refreshes only the bounding volumes that are read,
    `globe-lazy-height-scale.ts`, and `heightScaleStats()` gives its counters; the library walked
    its whole never-pruned tree on every E step; `lazyHeightScale: false` keeps the library's
    whole-tree step, for a before/after measurement) (`detail` the tiles' shared detail uniforms,
    off until `setDetail`; `plugin.sampleCartographicElevation(lat, lon)` the library's drawn height
    at a place from the finest loaded tile, null where none is, which the globe lab's per-frame
    clearance reads): the library's `TerrariumMeshPlugin` on `url` (Terrarium encoded; `maxZoom`
    `GLOBE_TERRAIN.maxZoom` by default), the imagery through `geographicOverlay`, and on every
    `load-model` the half-float heights and the lit copy; on `dispose-model` the copy is retired
    (`globe-warm-material.ts`: the last one stays alive, so the relief's program outlives a
    release). The caller adds `tiles.group` to its scene, sets the camera and resolution and calls
    `tiles.update()`. RangeError for an empty url, a height scale that is not finite and at least 0,
    or a `tileDimension` that is not a power of two from 1 to 4096 (measured 2026-10-17: a 512
    px Mapterhorn tile read as 256 px is a quarter of it per level); Error if the library stops
    exporting the plugin (0.5.3 ships it without typings, so it is read off the plugins entry at
    runtime). The tile meshes are found by `tileMeshes` from `globe-tile-meshes.ts` (one
    implementation).
- Invariants & assumptions:
  - The template is the globe's own (`createGlobeSurface().template`), so
    the relief reads the same uniforms and sun as the globe.
  - The imagery's composed texture covers the tile's box with north at
    its top (`CanvasTexture`, `flipY`), so v runs south to north; the
    texture's own offset and repeat (set by the plugin for its linear
    map) are not used.
  - Tiles never cross the antimeridian (XYZ tiles are aligned to it).
  - Levels: the library's tile `depth` counts its root, so a tile's level
    is `depth - 1`.
  - Around an app's city the lit tiles draw their water's shore from the bump
    map's heights ([`globe-relief-water.ts`](./globe-relief-water.ts.md)).
  - A guard test reads the library's plugin source: if a bump makes it
    convert the overlay range itself, the adapter would convert twice.
- Example:

  ```ts
  const globe = createGlobeSurface();
  const terrain = createGlobeTerrain({
    url: TERRARIUM_URL_TEMPLATE,
    imagery: globe.overlay,
    template: globe.template,
    heightScale: 1,
    device: "phone",
  });
  scene.add(terrain.tiles.group);
  terrain.tiles.setCamera(camera);
  terrain.tiles.setResolutionFromRenderer(camera, renderer);
  // per frame: terrain.tiles.update();
  ```

- Tests: `globe-terrain.test.ts` (the range conversion and its size at
  46.5 N; the overlay adapter's calls; the half-float upload and its
  steps; the box from normals; the lit material's maps, hooks, UV patch
  and key on three's real shader, and the error for each missing vertex
  chunk; the heights clamped in the installed library's own bump code, taken
  from a tile its plugin builds, and the error when that code changes; the overlay plugin's defines carried; the tile size passed
  through and refused; the tree deepened by `meshMaxLevel`; a 404 walked
  up the source's own pyramid through the real plugin and image source;
  the cache budgeted by tile size and device, the app's own taken, a
  missing device refused, and a full cache seen stalling; the fade side; the detail patch's place, shared uniforms and
  refused anchor, its geodetic normal declared once with and without the
  globe's hook on three's real shader; the factory on a simulated tile load and dispose, its
  detail on and off; refusals; the library guard). The GPU side (heights read back with the extension
  hidden, the look against the globe at noon, dusk and night, the data
  budget, the seam scan, the sea at height scale 3 on a coast) has no
  browser test now: those checks were the globe-terrain carrier lab's
  smokes, removed with that lab and kept in git history. Restore them
  before an upgrade of the carrier, three.js or 3d-tiles-renderer: a
  changed displacement upload would draw the relief flat on a phone
  without float-linear filtering, and no remaining test would see it. The
  globe lab's smokes draw the relief but read its heights on the CPU.

# city-shadows.ts

## Purpose

OsmDemo's wiring of the city view's building shadows: the framework's cached
two-map sun shadow (`gps-plus-slam-app-framework/visualization/two-map-sun-shadow`)
on the view's sun, fed with the view's sun direction, orbit and city box. It
holds data and calls only: OsmDemo's layer table and the held inputs the
caster mode is derived from. Every rule (the caster mode, the caster
generation, when a map renders, the fit, the tiers) is the framework's, so
the globe city can wire the same pieces with its own table.

## Public API

- `CITY_SHADOW_LAYERS: ShadowLayerTable`: per layer and caster mode, the
  mesh's `castShadow` and `receiveShadow`.
  - `city`: `buildings` (barriers are part of their mesh) cast and receive;
    `ground`, `roads`, `trees`, the forests (`FORESTS_SHADOW_LAYER`, the tag `view-forests.ts` puts on the forest renderer), `furniture` and ground pins receive; plates, areas,
    cells, symbols on roofs and untagged meshes neither. Trees, woods, furniture and ground pins
    cast as small shadows (below), not by these flags.
  - `ar` and `off`: the AR prototype's flags from before, unchanged: the
    tagged AR casters (`AR_CASTER_LAYER`) cast in `ar` only, the AR shadow
    plane (`AR_SHADOW_PLANE_LAYER`) receives in every mode, everything else
    neither.
- (module-internal) `cityShadowLayerOf(object)`, the table's `layerOf`: the layer of a mesh: the AR caster tag first
  (a ground POI pin is an AR caster whatever layer built it), then the
  nearest `userData.cityLayer` up the parents (`drawMeshLayers` tags every
  layer object; the ground is tagged by `createCityShadows`).
- `parseCityShadows(search, warn = console.warn)`:
  `?cityShadows=` as a `ShadowChoice`: a tier (`off`, `low`, `phone`,
  `high`), `auto`, or `1` / `on` / `true` for `auto`; absent, `auto`
  (the device class's tier); unknown, the same with one warning.
- `followCityShadows(store, deviceClass, view) -> unsubscribe`: tells
  `view.setCityShadows` the store's tier in effect
  (`selectEffectiveShadowTier`) at once and then only when it changes. A
  timelapse dispatches a sun step every frame, and while the light
  dialog's switch compiles the store still holds the old choice; calling
  on every dispatch would undo the switch mid-compile. The last tier told
  is a cache of what the view was given, not app state.
- `groundReliefOf(field | undefined) -> GroundRelief`: `{ lowM, highM }`,
  the ground plane's lowest and highest point about its own y, from one
  scan of the height field's posts, datum-relative as the
  ground draws them; a post that is not finite counts as 0 m (drawn at the
  datum); no field, no data or a datum that is not finite
  is flat (`0, 0`): the field crosses a worker boundary, and a non-finite
  datum would make the relief infinite and the city box's fit throw in
  the render loop.
- `cityBoxOf(casters, groundAt, relief, halfExtentM) -> CityBox`: the box
  `shadow-fit.ts` takes: the square around `groundAt`, its floor
  (`centre[1]`) the lowest of the casters' foot and the terrain's lowest
  ground, `maxHeightM` up to the highest of a caster top and the terrain's
  highest ground.
- `createCityShadows(config) -> CityShadows`, with `config` `{ renderer,
sun, scene, content, ground, groundHalfExtentM, smallShadows? }`. `RangeError` for a sun
  that is not a child of `scene` or a ground half extent that is not > 0.
- `CityShadows`:
  - `setTier(tier)`: the tier IN EFFECT (the store's
    `selectEffectiveShadowTier`). The first tier other than `off` installs
    the two-map chunk rewrite (once per page), turns the renderer's shadow
    maps on and creates the controller; `off` disposes it (the sun as it
    was, aimed along the newest sun).
  - `setArCasting(on)`, `suspend()`, `resume()`: the held inputs. Each
    change re-derives the mode (`castingMode`) and re-writes both flags on
    the content and the ground (`applyShadowCasting`). `suspend` releases
    the maps (and draws no shadow); `resume` restores them, which renders
    both once.
  - `setShadowCheck(on)`: the `?shadowCheck=1` compile check keeps the sun
    casting while no city tier is on; with a tier on, the controller owns
    the shadow's configuration, and the call changes nothing (no map is
    rebuilt), whatever order the page calls it in.
  - `groundChanged(relief, halfExtentM)`: the view's `setTerrain` hands over
    the new field's relief (`groundReliefOf`) and reach; the city box is
    measured again, unless both are the ones it holds. The far map spans the
    ground, so on ground that reaches 5568 m its texels are 2.3 times as wide
    as on 2400 m. `RangeError` for a reach that is not > 0.
  - `castersChanged()`: a build, AR props or beacons: bumps the build
    generation and re-writes the flags.
  - `smallCastersChanged()`: trees came, went, were hidden or thinned. The next frame draws the
    near map again, and it alone, unless the sun is down.
  - `sunChanged(dir)`: the unit direction the view placed the sun along.
  - `frame({ target, cameraDistanceM })`: before each render: the
    controller's `update` with the city box (measured once per caster
    change, ground move or new terrain); returns the `MapRenderPlan` (`again` asks for
    one more frame).
  - `mode`, `tier`, `renders` (every tier together), `casterCount`,
    `castingGeneration` (bumped with every flag write), `dispose()`.

## Invariants and defensive measures

- **The mode is derived, never stored**: every held input change and every
  rebuild re-derives it and writes both flags on every mesh, so the order of
  AR start, stop, suspend, resume and rebuild cannot leave a stale flag.
- **The city box** is the ground's square (`groundHalfExtentM`, then the
  field's reach, around the ground's position), from the lowest of the terrain's lowest ground and the
  visible casters' bounding boxes to the highest of a caster top and the
  terrain's highest ground (`cityBoxOf`), as `shadow-fit.ts` requires: a
  bare hill above the tallest building fell in front of the far map's near
  plane, and a valley below the floor past its far plane. The ground plane
  sits at y 0; its relief is the height field's (`groundReliefOf`), the
  same posts the ground draws.
- **Nothing happens with the tier off and no AR casting**: the sun, the
  renderer and the lights stay as they were.
- **Small shadows** (`osm-h3/three` `createSmallShadows`; config `smallShadows`, default true) are
  packed whenever the near map is to be drawn and hidden once it was. None with one map
  (`low`), whose texels are wider than a bench, and none in AR, which draws the same sun's map.
  `smallShadows` says what the last map was given.
- **Suspended or before the first sun**: `frame` does nothing.

## Example

```ts
const shadows = createCityShadows({
  renderer,
  sun,
  scene,
  content: contentRoot,
  ground,
  groundHalfExtentM: TERRAIN_EXTENT_M,
});
shadows.setTier(selectEffectiveShadowTier(state, deviceClass));
shadows.sunChanged(direction); // per sun step
const plan = shadows.frame({ target, cameraDistanceM }); // per frame
if (plan.again) requestFrame();
```

## Tests

`city-shadows.test.ts` (real three, no renderer): the table in the `city`
mode, and the AR prototype's flags in `ar` and `off`; a build re-renders
both maps and a ground move the far map only;
suspend releases (intensity 0, no map) and resume renders both once; the
order "resume, then AR dispose" keeps the city casting; random event orders
match `applyShadowCasting(castingMode(held))`; the tier off leaves the sun
alone; small casters packed for the near map only, kept until it was drawn, none in AR, with one map, at night or switched off;
the shadow check together with a tier, and toggled with a tier on
rebuilding no map; the relief of a synthetic field (both signs, a missing
post, no data, a datum that is not finite), the box holding the lowest ground and the highest top
(buildings or hills, no casters), and a new terrain rendering the far map
again, as does ground that reaches farther, and the same ground neither
measuring nor rendering; the refusals;
`parseCityShadows`; `followCityShadows` reaches the view once per change of
the tier in effect, never on a sun step. `building-view-city-shadows.test.ts`:
`setTerrain` hands the shadows each field's relief.

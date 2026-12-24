# `url-state.ts`

**Purpose.** Writes where the user is back into the URL, so a reload returns there, a pasted link says where a finding was made, and Playwright can navigate to the same scene. `startPlace` here is the place reader that `start-position.ts` and the camera readers share; the writers are the other half, so that a jump to another city survives a reload instead of returning to the default place.

## Public API

- `placeQuery(search: string, place: PlaceInUrl): string`
  - Pure. Takes the CURRENT query string and returns what it should become — with a leading `?`, or `""` when nothing is left.
  - Writes `?site=<id>` when `place.siteId` is set, `?lat=&lng=` otherwise, and deletes whichever of the two forms it did not write.
  - Every other parameter is carried through untouched.
- `PlaceInUrl` — `{ position: LatLng; siteId?: string | undefined }`. The id is present only when the user chose a NAMED place; a map click or a GPS fix has none.
- `writePlace(url: PlaceUrl, place: PlaceInUrl): void` — writes through `url`, and does nothing when the query is already right.
- `PlaceUrl` — `{ search: string; replace(search: string): void }`. The seam that keeps `window` out of the pure part.
- `browserPlaceUrl(win: PlaceUrlWindow): PlaceUrl` — `PlaceUrl` over `window.location` / `window.history`, using **`replaceState`**.
- `cameraQuery(search: string, camera: CameraInUrl): string` — the same shape for
  the camera, owning `clat`, `clng`, `cdist` (DEC-R13-7).
- `CameraInUrl` — `{ target: LatLng; distanceM: number }`.
- `writeCamera(url: PlaceUrl, camera: CameraInUrl): void` — with the same no-op
  guard.
- `startPlace(params, search, warn?): LatLng` names where the page loads the
  city: the usable place in the address; else, when it names a place that is
  not usable or the globe is on (no `world=off`), the target of a usable
  camera; else `DEFAULT_START`.
  `parseStartPosition` returns it, and the ground limit below measures from
  it, so the two cannot disagree about the city. Two module-internal helpers
  do the reading: `parsePlace` takes a finite, in-range coordinate pair or a
  recognised picker or corpus site, and calls `warn` once with the missing key
  when exactly one coordinate parses as a finite number; `namesPlace` says
  whether `lat`, `lng` or `site` is present at all, usable or not, and without
  the globe only then does the camera target stand in.
- `parseCameraTarget(search: string): CameraInUrl | undefined` rejects an
  incomplete or invalid camera. With `world=off` it also rejects
  a target farther than `OUTER_RING.extentM` from the start place.
  This great-circle distance is separate from `cdist`, which
  measures from the camera to its target.
- `lightQuery(search: string, value: string | null): string` and
  `writeLight(url: PlaceUrl, value: string | null): void` — the third writer,
  owning `light` only (the light dialog). `null` removes
  the key, so the shipped look leaves the URL clean. The value comes from
  `serializeLightSettings` and is read back by `parseLightSettings`
  (`light-settings.ts`).
- `sunPinnedHref(href: string, date: string, time: string): string` — `href`
  with `?date=` and `?time=` set and every other key kept: the light dialog's
  Copy link, so a pick is reproduced at the sun it was made at. It is never
  written to the address bar, so the sun pins stay read-only.
- `staticTilesEnabled(search: string): boolean` - false only for `tiles=off`:
  a read-only boot knob that switches the static tile host off (the tiles
  then come straight from the Overpass race). No writer sets or clears it.
- `cameraDampingEnabled(search: string): boolean` - false only for
  `damping=off`: a read-only boot knob for the browser suite that switches
  the 3D camera's easing off (`BuildingViewOptions.cameraDamping`). The app
  keeps its damping by default. No writer sets or clears it; tested with a
  property over the place, camera, light and scheme writers. The wiring from
  here to `MapControls.enableDamping` (`main.ts` into `BuildingView`) has no
  unit test, because `BuildingView` needs WebGL and cannot be built under
  vitest; the browser tests that boot with `damping=off` exercise it.
- `groundModeAtBoot(search, warn): GroundMode` - the `ground` key when it
  names a mode (`groundModeNamed`; a retired `gpu` name gives its `cpu`
  twin), else `DEFAULT_GROUND_MODE`. A key naming no mode calls `warn`
  once (`console.warn` by default) and boots the default. Seeds the
  store's `initialGroundMode`.
- `groundPaintKnobs(search): GroundPaintKnobs` - the painted ground's noise
  from the link, each field absent unless its key is set: `paintoct` the
  octaves (clamped to 1 to 3, rounded), `paintamp` the amplitude (0 to
  0.15), `paintscale` the largest cell (32 or 128 m; another number takes
  the nearer by ratio, the split at 64), `paintsun` the sun term's weight (0
  to 0.25). A number out of range is clamped and anything else ignored, so
  every value passes the framework's `configureGroundPaint`
  (`BuildingViewOptions.groundPaint`).
- `pixelRatioCap(search, pointer): PixelRatioCap` - the pointer kind
  (`PointerKind`, `"coarse"` or `"fine"`, from
  `matchMedia("(pointer: coarse)")` in `main.ts`) and `pr` in,
  `{ cap, source }` out: `pr` clamped to 1 to 2 on either pointer (`source: "pr"`);
  without a valid `pr`, `COARSE_POINTER_PIXEL_RATIO_CAP` (1.5,
  `"coarse-pointer"`) on a touch screen and `DEFAULT_PIXEL_RATIO_CAP` (2,
  `"default"`) on a desktop. Why 1.5: it holds 60 fps on a 2.4-dpr phone
  where 2 drops to about 40, with no visible difference on that phone;
  a desktop GPU pays for 2 easily. A junk `pr` (not a finite number) falls
  back by the pointer. The renderer draws at the smaller of the cap and the
  device's ratio (`BuildingViewOptions.pixelRatioCap`), and the perf log's
  `ground` section names the cap and its source.
- `parseCameraAngles(search): CameraAnglesAtBoot` - `cyaw` (the heading the camera looks
  along, compass degrees, 0 north and 90 east; any finite value folded into
  [0, 360)) and `cpitch` (degrees below the horizon, kept only from 5 to
  89). Each key is read alone; a blank, non-finite or out-of-range value
  is ignored. Only a target beyond the city ground limit drops both angles,
  measured from `clat` and `clng` alone, so a target also refused for its
  `cdist` still takes its angles with it.
  Angles without a camera target still work independently.
  `main.ts` applies them with `BuildingView.setViewAngles` after the target
  restore, keeping the target and distance.
- `orbitSecondsAtBoot(search): number | undefined` - `orbit`, the hands-off orbit's length in seconds; anything
  outside the range is ignored, never clamped (see `camera-angles.ts.md`).
- `ringAtBoot(search, dataSaver): boolean` - `ring`, the neighbour ring; true
  unless the link says exactly `ring=off`, so a plain link, `ring=1` and any
  other value draw the ring. With `dataSaver` (the browser's setting) a link
  without the key draws none; a link that names `ring` wins.
- `hazeRimAtBoot(search): number | undefined` - `hazerim`, where the haze over
  the ground's end is complete, metres from the ground's centre, 2400 to 5568;
  anything else ignored. Without it the haze follows the ground.
- `farLandAtBoot(search): boolean` - `farland`, the land around the city out to
  20 km; true only for exactly `farland=on`.
- `liveWeatherAtBoot(search): boolean` - `weather`, the live weather on the
  city's sky (`live-weather.ts.md`); true only for exactly `weather=live`,
  because it is what lets the page ask a weather service.
- `farHazeAtBoot(search): number | undefined` - `farhaze`, where the haze over
  that land begins, 5568 to 19000 metres; anything else ignored. For comparing
  pictures.
- `groundSwitchSecondsAtBoot(search): number | undefined` - `groundswitch`,
  how many seconds into the orbit the ground switches to `cpu-painted`, 0
  to 600; anything else ignored. Acts only with `orbit` (`main.ts` hands it
  to the orbit as its cue), so a phone check times the first switch's
  frame without a touch. With `ground=cpu-painted` the cue fires but
  switches nothing (the perf log's `ground.changes` stays empty), and a
  `groundswitch` at or past the `orbit` length never fires.
- `worldAtBoot(search): WorldMode | undefined` - `world`, the globe around the
  city: undefined for `off` (the city alone, for tests and comparisons), `zoom`
  for `zoom`, `on` for anything else and for none. With the globe `cdist`
  may be up to `MAX_WORLD_DISTANCE_M` (100 km), read and written.
- `cityDistanceM(distanceM): number` - how far out the page opens for it: no
  farther than the city alone is drawn (`MAX_DISTANCE_M`), since the globe
  comes later or not at all.
- `waitsForGlobe(linkM | undefined): boolean` - whether the page opens nearer
  than that distance and the globe has to come first.
- `distanceToWriteM(viewM, linkM | undefined): number` - what `cdist` becomes
  meanwhile: the link's distance while the camera still waits to go there, so
  a link copied during the load keeps its view.
- `liveCloudsAtBoot(search): boolean` - `clouds=live`, the globe's clouds from
  today's satellite picture; only the exact value `live`, anything else is
  off (no request).
- `cloudShadowAtBoot(search): CloudShadowLook | undefined` - `cloudshadow`, the
  look of the clouds' shadows on the city, 1 to 3; anything else is none.
- `zoomRunSecondsAtBoot(search): number | undefined` - `zoomrun`, the length of
  the hands-off run to the whole Earth and back, 20 to 600 seconds; anything
  else ignored. Acts only with the globe (not with `world=off`) and without `orbit`.

## The camera target (DEC-R13-7), and why it is a safe partial reversal

DEC-R12-5 rejected the camera pose because "a pose recorded against one scene
anchor is meaningless after a re-anchor", and it was **right about that**. A
target in lat/lng is **anchor-independent by construction**, so the trap does not
apply to this encoding — which is what makes DEC-R13-7 a partial reversal rather
than a change of mind. Orientation stays out: it is the noisiest thing to sample
and the part that spins while dragging, so a reloaded link looks at the right
place from the default angle.

The argument DEC-R12-5 did not weigh is that **the URL is the reporting tool for
these sessions**. Twice in the ninth session a finding could not be pointed at —
_"wüsste ich nicht, wie ich dir das irgendwie sinnvoll als Testbereich nennen
kann"_.

- **The keys are deliberately NOT `lat`/`lng`.** `parseStartPosition` gives that
  pair priority over `?site=`, so a camera target written under those names would
  silently move the USER. A viewpoint and a position are different facts.
- **Two writers, one query string, and neither may rebuild it.** `writePlace` and
  `writeCamera` both go through `history.replaceState`, so whichever runs last
  decides the whole query. Each deletes only its own keys and carries everything
  else through — this is the one place stage 5 could silently break DEC-R12-5's
  shipped behaviour, and it is asserted in both orders.
- **The place and camera readers share `startPlace`.** When the address names a
  place (`lat`, `lng` or `site`) that is not usable, `parseStartPosition` uses
  the target to load the city: `?lat=&lng=&clat=2&clng=3&cdist=900` opens at
  the target, while with `world=off` `?clat=2&clng=3&cdist=900` names no place and opens at
  the default place. Adding `&lat=0&lng=0` opens at the explicit place with the
  default view. With the globe a camera without a place is enough: a link
  shows any point of the Earth, and with the city left at the default place it
  opened over bare ground. What this costs: a page opened with the globe and no
  place, panned and then reloaded opens the city at the view's target.
- **The ground limit is measured from the start place,** where the page loads
  the city. Without the globe, `parseCameraTarget` drops a target more than
  5,568 m (`OUTER_RING.extentM`, a circle inside the square of outer ground)
  from it: the named, usable place, or `DEFAULT_START` for an address with no
  place, which the app writes after a 2D map drag. A named but unusable place
  lets a usable camera's target supply the start, which is then always
  within; when that camera is refused (a blank or missing `cdist`, or one
  past the cap), the city loads at `DEFAULT_START` and the limit measures
  from there, so the heading and tilt of a distant target go too. Both sides
  share `startPlace`.
  `DEFAULT_START` lives in `picker-places.ts`, since `start-position.ts`
  imports this module.
- **All three parameters are required together**, and emptiness is checked before
  finiteness: `Number('')` is `0`, the same trap that once opened the demo in the
  Gulf of Guinea. A distance of zero or less is refused too — a camera at its own
  target has no direction to restore.
- **The distance is written as whole metres, BOUNDED AT BOTH ENDS** —
  `MIN_DISTANCE_M = 1` to `MAX_DISTANCE_M = 4800`. It is the one field a reader
  cannot sanity-check from its value (lat/lng have obvious ranges), and
  `MapControls` is built without `minDistance`/`maxDistance`, so nothing
  downstream clamps it either. Both ends are real failures, both raised in
  review on #276:
  - **below 1 m**, whole-metre rounding wrote `"0"`, which `parseCameraTarget`
    then refused — a write its own reader drops, which is the worst kind of
    round-trip hole because the URL looks fine;
  - **beyond the far plane**, a restored camera renders an empty scene and
    cannot recover, because the writer only fires on a `change` event the user
    now has no visible geometry to trigger. A truncated or hand-edited link is
    exactly what a feature built for pasting into bug reports must survive.
  - **Clamped on write, refused on read**, and the asymmetry is deliberate: out
    of range from the app means its own camera went somewhere odd and the useful
    answer is the nearest sensible viewpoint; out of range in a URL means a
    mangled link and the useful answer is to open normally.
  - `MAX_DISTANCE_M` is **written out rather than imported from
    `building-view.ts`**, so a pure URL parser does not depend on the 3D view and
    through it on three.js. `url-state.test.ts` asserts it equals
    `FAR_PLANE_M * DEFAULT_RENDER_MULTIPLIER`, the distance the page boots
    drawing to.
- **Sampled by the caller, not here.** `main.ts` samples the write through
  `throttle(…, 400)` — a debounce never fires here, because damping keeps the event stream alive (see `throttle.ts`). The no-op guard is
  what makes that sufficient — a drag settles into a position that rounds to the
  same five decimals long before it stops firing events.

## Invariants & assumptions

- **Each writer owns its own keys and preserves every other.** `placeQuery` owns `lat`, `lng`, `site`; `cameraQuery` owns `clat`, `clng`, `cdist`. Anything outside the writer's own set survives its writes — a debug flag must live through a walk, a future parameter must not require an edit here, and the two writers must not erase each other (they share one query string through `history.replaceState`, so whichever runs last decides all of it).
  - **`placeQuery` deletes its keys before setting them; `cameraQuery` does not**, and that asymmetry is load-bearing rather than sloppy. The place writer has two mutually exclusive forms, so the one it did not write has to go. The camera writer always writes all three, and `URLSearchParams.set` replaces in place — deleting first would move them to the END of the query, so an unmoved camera would still produce a different string and `writeCamera`'s identity guard could not suppress the redundant history write. Raised in review on #276.
- **`replaceState`, never `pushState`.** A walk across the map is dozens of position changes; pushing would fill the back stack so the back button undoes the walk one click at a time instead of leaving the demo. The URL tracks the current view rather than narrating how it was reached.
- **Coordinates are written at five decimals**, matching the `toFixed(5)` in `refresh-cycle.ts`'s status message (~1.1 m). A pasted link and the line on screen therefore name the same point. This is also what makes the no-op guard in `writePlace` effective: GPS jitter below a metre produces an identical string, so the history API is not called at sample rate.
- **The two forms are mutually exclusive in the output.** `parseStartPosition` lets `?lat=&lng=` win over `?site=`, so leaving both would parse correctly — but it would be ambiguous to the human reading the link, who is who this feature is for.
- **Presentation state stays out** (DEC-R12-5). Every new control would otherwise have to decide whether it belongs in a URL, and an old link would silently pin choices whose meaning has since moved. Accepted cost: a shared link lands on the right place with the default presentation. The camera POSE is still out; its anchor-independent TARGET is in, per DEC-R13-7 above. The light settings are the second deliberate exception (DEC-LIGHT-4): the owner asked for a tuned look to survive a reload and travel as a link. Their value is keyed and versioned, so an old link keeps meaning what it said.
- **Nothing is written at boot.** A bare `/` stays a bare `/` until the user actually moves. The default start is not a place the user chose, and rewriting the landing URL to assert it would be the app putting words in their mouth.
- **`replace("")` spells the empty query as the bare path.** Passing `""` to `replaceState` is a no-op that leaves the old query in place — a trap worth knowing rather than rediscovering.
- **`siteId` is typed `?: string | undefined` deliberately.** The repo runs `exactOptionalPropertyTypes`, and the caller holds a `string | undefined` that is cleared after every move; forcing key omission would push a conditional spread into the one call site that must stay obvious.

## Examples

```ts
import { browserPlaceUrl, writePlace } from "./url-state.js";

const placeUrl = browserPlaceUrl(window);

// A picker choice — a named place.
writePlace(placeUrl, { position: place.position, siteId: place.id });
// → ?site=london-tower-bridge

// A map click or a GPS fix — a position.
writePlace(placeUrl, { position });
// → ?lat=51.50550&lng=-0.07540
```

`main.ts` calls `writePlace` in exactly ONE place — the `view.position` subscriber — because that is where the picker, the map click and the locate button converge. Writing at each call site would be three writers racing to describe one position, and the site jump would be immediately overwritten by the coordinates of the same jump.

## Tests

- `start-position.test.ts` covers incomplete pairs, panned globe views and
  both sides of the outer ground limit. `url-state.test.ts` also covers
  unusable places, a blank place whose target supplies the start, distant
  cameras with a named site, both sides of the limit around `DEFAULT_START`
  for an address with no place, and the angles of a distant target dropped on
  both sides of `MAX_DISTANCE_M`.
- `url-state.test.ts` — the two output forms, dropping the stale key of the other form, leaving unrelated parameters alone, the written precision, the no-op guard, and `replaceState` (including the empty-query fallback) against a faked `window`.
- The **round trip through `parseStartPosition`** is asserted both by example (a site id) and as a property over arbitrary coordinates: whatever this writes, the reader must return the same place to within the written precision. The two modules are separate and their formats could drift, so the join is stated rather than trusted.
- `playwright-tests/boot-and-shell.spec.js` — "writes the place into the URL, so a reload comes back to it": the real round trip through an actual browser reload, plus a map click replacing `?site=` with coordinates.
- The camera block in `url-state.test.ts` — the written form; that it does not
  disturb `parseStartPosition`; the round trip by example and as a property over
  arbitrary viewpoints; **both writers in both orders**; unrelated parameters
  preserved; partial, blank, out-of-range and zero-distance inputs refused; and
  the no-op guard.
- The light block in `url-state.test.ts` — the key set and removed, its
  encoded form, all three writers in both orders, and the no-op guard; the
  sun pins set, replaced and every other key kept.
- The read-only overrides in `url-state.test.ts` - the forests' writer
  property also holds `ground` and the five paint and pixel ratio knobs
  (never written, never dropped); `ground` boots a named mode,
  and an unknown or empty name boots the default with exactly one
  warning; each knob reads in range as given, clamps out of range (the
  octaves rounded) and ignores junk.
- The pixel ratio cap in `url-state.test.ts` - 1.5 from a coarse pointer
  and 2 by default without `pr`, `pr=2` over the coarse pointer, every `pr`
  from 1 to 2 as given and out of range clamped on both pointers (source
  `pr`), and a junk `pr` falling back by the pointer.
- The view keys in `url-state.test.ts` - `cyaw` and `cpitch` each alone,
  the heading folded into [0, 360) (never -0), the tilt range's ends, and
  blank and non-finite values ignored; `orbit` within 5 to 600 s and
  everything else ignored; `groundswitch` within 0 to 600 s and everything
  else ignored; a property that every writer, in any order, keeps all four
  as given; `world`, `cloudshadow`, `clouds` and `zoomrun` read as given and everything else
  ignored; `cdist` to 100 km with the globe and to 4.8 km with `world=off`.

No test data required.

## `scheme`

The fourth writer: `schemeQuery(search, name | null)` / `writeScheme(url, name | null)`
own `scheme` only; `null` (the default scheme, `painted`) removes the key, so
`?scheme=painted` is never written and `?scheme=today` is. The read side is
`resolveLookChoice` in `look-choice.ts`. Presentation state, the second
documented exception, after the light, to keeping it out of the link. Tested in `url-state.test.ts` (own key only,
default removes, a property over arbitrary queries, no write when unchanged).

## Read-only boot overrides

`roofs=off` (invented roofs off), `markings=off` (no zebras or pedestrian
areas), `furniture=off` (the street furniture layer off), `ao=off` (the
ambient occlusion off), `woodsauto=off` (the woods governor never thins the
forests), `forests=off` (the forests switch off at boot, `forestsAtBoot`),
`forestdensity=`, `forestnear=`, `forestfar=` and `forestreach=` (the forests' trees a
hectare, near ring, far edge from the eye and planted radius, `woods-readout.ts` `readWoodsKnobs`), `trees=plain` and `treedetail=` (the plain crowns in place of the default detail crown set, and the detail set's radius, `readWoodsKnobs`), `treeform=trunk` (every tree drawn with a trunk) and `perf=1` (the
frame readout over the 3D pane, `woods-readout.ts`) and `tiles=off` (the static
tile host off, `staticTilesEnabled` below) and `damping=off` (the 3D camera
stops where a drag ends instead of easing on, `cameraDampingEnabled`; a test
knob, since each eased frame is a software-rendered repaint in the browser
suite) and `ground=<mode>` (the ground picker's mode at boot,
`groundModeAtBoot`) and the painted ground's knobs `paintoct`,
`paintamp`, `paintscale`, `paintsun` with the pixel ratio cap `pr`
(`groundPaintKnobs`, `pixelRatioCap`) and the view keys `cyaw`, `cpitch`
(`parseCameraAngles`), `paintevening` (the sun heights over which the painted
light leaves, `parsePaintedEvening` in `painted-evening.ts`), `orbit` (`orbitSecondsAtBoot`) and `groundswitch`
(`groundSwitchSecondsAtBoot`) and `ring=off` (`ringAtBoot`) and `hazerim` (`hazeRimAtBoot`) and `farland` (`farLandAtBoot`) and `weather` (`liveWeatherAtBoot`) and `farhaze` (`farHazeAtBoot`) and `world` (`worldAtBoot`) and `cloudshadow` (`cloudShadowAtBoot`) and `clouds` (`liveCloudsAtBoot`) and `zoomrun` (`zoomRunSecondsAtBoot`) and `tagsoft` (`tagSofteningAtBoot`: 0 to 1, how far a mapped building colour is pulled into the `warmworld` look, 0 as mapped; anything else is ignored with a warning) are read once by `main.ts` at boot and never written, so they add no writer here and the rule that keeps presentation state out of the link holds.

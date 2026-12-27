# Official survey points in the AR view - plan

Status: planned, not built. Written 2026-12-27.

With `?surveyPoints=1` in the address, the Recorder shows official boundary points of the land register near the user in the AR view while a recording runs. The purpose is to see outdoors how many of these points can be found. Without the parameter nothing changes: no request, no symbol, no setting, no hint.

**The one thing this plan could not check:** the three data services were not reachable from the machine it was written on. Their answers are therefore not known first hand, and step 1 of milestone 1 captures them before a parser is written. What rests on that capture is marked **[capture]**.

## 1. Decisions in short

- **First source:** the ALKIS WFS of North Rhine-Westphalia, behind a `SurveyPointSource` interface.
- **Requests:** two GET requests for a box of 300 m on a 200 m grid. The first asks for positions, the second for the boundary points those positions belong to.
- **Only points with a known physical mark** are shown, at most 200 per box.
- **Position:** converted to latitude and longitude in the app, then moved by the plate motion since 1989 (about 0.94 m today), so it is in the frame of GPS.
- **Height:** the symbol's tip stands on the ground under the user, measured from the depth grid, or 1.5 m below the phone where that has no answer.
- **When:** only while a recording runs, because the app has no stored fix and no GPS zero before that (section 2).
- **State:** a `surveyPoints` slice in the Redux store, never persisted.
- **Symbol:** a magenta cone standing on its tip. The nearest one within 20 m carries a small label.
- **Text:** one note below the status pill with the source credit and the warning line, plus one toast on failure.

## 2. Checked in the code

Paths are relative to `GpsPlusSlamJs_RecorderApp/`, or to the package named.

- **The flag to copy:** `GpsPlusSlamJs_AppFramework/src/utils/debug-flag.ts:19` reads `?debug=` from a search string. `src/main.ts:1088` calls it.
- **No fix reaches the store before a recording.** The GPS watch before a recording discards its positions (`src/main.ts:1277`), and the position handler returns while `isRecording` is false (`GpsPlusSlamJs_AppFramework/src/state/gps-event-coordinator.ts:248`). The zero is set at the first fix of a recording (line 279 there).
- **The reset between recordings** clears every slice that is not in `RECORDER_KEEP_ON_RESET` (`src/state/recorder-store.ts:195`).
- **Persistence is a whitelist** (`src/state/recorder-store.ts:236`): only listed slice prefixes are written into a recording. `recorder-store.test.ts` already pins this for `sessionExport` and `recordingSize`.
- **Reference points on screen:** `src/state/ref-point-subscribers.ts:42` pushes the zero and the entries into `RefPointVisualizer`, which calls `syncGpsAnchoredMeshes` (`src/visualization/sync-gps-anchored-meshes.ts:89`). That function can only make spheres (line 71). It takes the height from the item, with 0 as the default (line 107).
- **The live AR scene is wired in one place,** `src/ar/wire-ar-scene.ts:108`, called from `src/main.ts:1571`. Each block registers its teardown in the session scope. A replay does not pass through it, so nothing here can start in a replay.
- **Vertical frame:** GPS altitude enters the solve unchanged, so scene height is absolute altitude, not height above ground. A symbol at height 0 would be far below the user wherever the land is high.
- **Ground height exists already:** `estimateFloor` (`GpsPlusSlamJs_AppFramework/src/ar/floor-estimator.ts:153`) gives the camera's height above the floor from the occupancy grid. Its sidecar asks callers to use it from a confidence of 0.5. The recorder always builds that grid (`src/ar/wire-ar-scene.ts:276`) and exposes it through `getOccupancyGrid`.
- **Text in the scene:** `GpsPlusSlamJs_AppFramework/src/visualization/text-sprite.ts` draws labels and skips unchanged text.
- **A capped download exists:** `readResponseBodyCapped` (`GpsPlusSlamJs_AppFramework/src/storage/capped-response-body.ts:46`).
- **Error reports:** for links to other sites the scrubber keeps only the host (`GpsPlusSlamJs_AppFramework/src/utils/sentry-options.ts:52`), so the requested box does not leave in a report through the address. Log lines are different: they go into the recording's `diagnostics/logs.txt`.
- **No coordinate conversion exists.** A search for `utm`, `proj4`, `etrs` and `25832` over the sources and `package.json` files found no UTM code in any package and no such dependency.
- **The privacy page counts the ways the location leaves the device** ("in three ways", `GpsPlusSlamJs_Landing/legal/index.html:190`) and promises to change before the apps do. `tests/repo-config/legal-page.test.js` pins a hash of its text.
- **No Content-Security-Policy** in the Recorder's page or in `wrangler.toml` would block the request.

### Assumed, not checked

- The services still allow requests from a foreign origin. They did on 2026-12-23.
- The shape of the answers (section 4). **[capture]**
- The meaning of the accuracy and mark codes beyond `9500` = no mark. The published object catalogues were not reachable either. **[capture]**
- Depth works on the phones used. If not, the fallback height applies.

## 3. Sources

### The check from this machine

Each request was sent with `curl` and `Origin: https://example.org`. All three failed at the network boundary of the machine, before reaching the service:

```
curl: (56) CONNECT tunnel failed, response 403
HTTP/1.1 403 Forbidden (agent proxy: no rule or network setting allows this host)
```

- `www.wfs.nrw.de`, `isk.geobasis-bb.de` and `www.geoportal.rlp.de`: the same error, after 0.24 to 0.36 s.
- This says nothing about the services. No response time was measured.

### The choice: North Rhine-Westphalia first

- **Licence `dl-de/zero-2.0`:** it asks for no attribution, so a fault in the credit line breaks no licence. The credit is shown anyway.
- **Same model as Brandenburg:** both serve the AAA model as WFS 2.0 with GML, so one parser serves two states. The second adds only a base address, a zone (33) and a credit text.
- **Rejected as first: Rhineland-Palatinate.** GeoJSON needs no XML and perhaps no join, which is the strongest argument against the choice. But an unfiltered request took 21 to 25 s, and its code would help no other state. It joins later through the same interface.
- **Rejected as first: Brandenburg.** Equal in effort, but the licence `dl-de/by-2.0` requires the credit.

**What reverses the choice in step 1:** North Rhine-Westphalia sends no `Access-Control-Allow-Origin`, cannot filter positions by a box, cannot return boundary points by id, or needs more than 20 s for the two requests together. Then Brandenburg is tried by the same list, then Rhineland-Palatinate. If all three fail, the work stops and the findings are written into this doc.

### The interface

```typescript
interface SurveyPointSource {
  readonly id: string; // 'nw'
  readonly zone: 32 | 33;
  readonly credit: string;
  /** Where the source has data, from its own capabilities document. */
  readonly bounds: LatLonBounds;
  load(
    box: UtmBox,
    near: UtmPoint,
    io: SurveyPointIo
  ): Promise<SurveyPointAnswer>;
}

interface SurveyPointIo {
  readonly fetchImpl: typeof fetch;
  readonly signal: AbortSignal;
}

interface SurveyPointAnswer {
  readonly points: readonly SurveyPoint[];
  readonly omitted: {
    noMark: number;
    unknownMark: number;
    unmatched: number;
    invalid: number;
    overCap: number;
  };
}

interface SurveyPoint {
  readonly id: string; // object id of the boundary point
  readonly lat: number; // GPS frame, see section 5
  readonly lon: number;
  readonly markCode: number;
  readonly accuracyCode?: number;
}
```

A pure `sourceFor(position)` picks the first source whose bounds hold the position. Outside all bounds no request is made, and the note says "No survey points available for this area." The bounds are a rectangle, so a user just across a state border causes a request that comes back empty. That is accepted: a state outline would be more code for the same screen.

## 4. The data

### Request 1: positions in the box

```
GET https://www.wfs.nrw.de/geobasis/wfs_nw_alkis_aaa-modell-basiert
  ?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature
  &TYPENAMES=<prefix>:AX_PunktortTA
  &SRSNAME=urn:ogc:def:crs:EPSG::25832
  &BBOX=<minE>,<minN>,<maxE>,<maxN>,urn:ogc:def:crs:EPSG::25832
  &COUNT=1000
```

### Request 2: the boundary points of those positions

```
GET (same address)
  ?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature
  &RESOURCEID=<id>,<id>,...
```

- The box filter goes on `AX_PunktortTA` because it carries the position. The boundary point has none of its own, so a box on it would match nothing.
- Requests stay GET with no own headers. A POST with an XML body makes the browser send a preflight request, which the service may not answer.
- At most 200 ids go into request 2, the ones nearest to the user. An id of 16 to 33 characters keeps the address below about 7,000 characters.
- `<prefix>`, its namespace, the form of the ids and the axis order come from step 1. **[capture]**
- With no positions in the box, request 2 is not sent.

### The expected answer

**This is a sketch from the published data model, not a captured answer. No parser is written from it.** Ids and numbers are invented.

```xml
<!-- request 1 -->
<AX_PunktortTA gml:id="DEXX000000000P01">
  <istTeilVon xlink:href="urn:adv:oid:DEXX000000000G01"/>
  <position>
    <gml:Point srsName="urn:ogc:def:crs:EPSG::25832">
      <gml:pos>400123.456 5000234.567</gml:pos>
    </gml:Point>
  </position>
  <qualitaetsangaben>
    <AX_DQPunktort><genauigkeitsstufe>2100</genauigkeitsstufe></AX_DQPunktort>
  </qualitaetsangaben>
</AX_PunktortTA>

<!-- request 2 -->
<AX_Grenzpunkt gml:id="DEXX000000000G01">
  <abmarkung_Marke>1110</abmarkung_Marke>
</AX_Grenzpunkt>
<AX_Grenzpunkt gml:id="DEXX000000000G02">
  <abmarkung_Marke>9500</abmarkung_Marke> <!-- no mark -->
</AX_Grenzpunkt>
```

### The join

1. From request 1 keep, for each position, the object id in `istTeilVon`, the coordinates and the accuracy code.
2. Reduce every id to its bare 16-character object id: cut the `urn:adv:oid:` prefix, and cut a time stamp behind the id if the service adds one. **[capture]**
3. Keep the 200 positions nearest to the user, count the rest as `overCap`.
4. Ask for their boundary points and index them by the same bare id.
5. Join. A position without a boundary point is `unmatched`: other kinds of survey points use the same position type.
6. If one boundary point has two positions, the one with the lower accuracy code wins, then the lower id, so the result does not depend on the order of the answer.

### Which points are shown

- **Shown:** a mark code that the table in `survey-point-codes.ts` names as a physical mark.
- **`noMark`:** `9500`, or no mark element at all.
- **`unknownMark`:** any other code, including "not specified". A symbol there would count as "not found" although nobody knows whether a mark exists.
- Step 1 fills the table from the object catalogue of the source. It lists the codes that appear in the captured boxes, not the whole catalogue. **[capture]**

### What is written about a point

- The label shows the kind of mark, and below it the accuracy as the class states it, for example "Boundary stone" and "surveyed to 3 cm or better". Without a class, or with a code not in the table, the second line is left out.
- No coordinate is ever shown, so no digit can claim more than the class supports.

### Everything that comes back is untrusted

- Status 200 and an XML content type, else the answer is broken. A WFS reports errors as an `ExceptionReport`, sometimes with status 200: that is also broken.
- Each body is read through `readResponseBodyCapped` with a cap of 5 MB.
- The XML is read with `DOMParser`. A `parsererror`, or a root that is not a feature collection, is broken. A document type declaration is refused before parsing.
- Ids must match `^[A-Za-z0-9]{16}$`, codes must be integers from 0 to 99999, and coordinates finite numbers in the expected system. A single bad feature is dropped and counted as `invalid`.
- A position must lie in the requested box, with 5 m to spare. If positions came back and none does, the whole answer is broken. This catches swapped axes and a wrong zone.
- Text from the service is never put on screen. Labels come from the app's own tables.

## 5. Position

**Decision: convert in the app, plate motion included.**

### From UTM to latitude and longitude

The Krüger series to the fourth order in `n`, on the GRS80 ellipsoid, the standard way to compute this projection. Its origin is L. Krüger, "Konforme Abbildung des Erdellipsoids in der Ebene" (1912).

```
a = 6378137, f = 1/298.257222101, n = f/(2-f), k0 = 0.9996
A = a/(1+n) * (1 + n²/4 + n⁴/64)
xi = N/(k0*A), eta = (E - 500000)/(k0*A)

beta1 = n/2 - 2n²/3 + 37n³/96 - n⁴/360
beta2 = n²/48 + n³/15 - 437n⁴/1440
beta3 = 17n³/480 - 37n⁴/840
beta4 = 4397n⁴/161280
xi'  = xi  - sum betaj * sin(2j*xi) * cosh(2j*eta)
eta' = eta - sum betaj * cos(2j*xi) * sinh(2j*eta)

chi = asin(sin(xi') / cosh(eta'))
delta1 = 2n - 2n²/3 - 2n³ + 116n⁴/45
delta2 = 7n²/3 - 8n³/5 - 227n⁴/45
delta3 = 56n³/15 - 136n⁴/35
delta4 = 4279n⁴/630
lat = chi + sum deltaj * sin(2j*chi)
lon = (6*zone - 183)° + atan2(sinh(eta'), cos(xi'))
```

The forward direction is needed too, for the request box and the grid:

```
e = sqrt(f*(2-f)), l = lon - (6*zone - 183)°
t = sinh(atanh(sin lat) - e*atanh(e*sin lat))
xi' = atan2(t, cos l), eta' = asinh(sin l / hypot(t, cos l))
alpha1 = n/2 - 2n²/3 + 5n³/16 + 41n⁴/180
alpha2 = 13n²/48 - 3n³/5 + 557n⁴/1440
alpha3 = 61n³/240 - 103n⁴/140
alpha4 = 49561n⁴/161280
N = k0*A*(xi' + sum alphaj * sin(2j*xi') * cosh(2j*eta'))
E = 500000 + k0*A*(eta' + sum alphaj * cos(2j*xi') * sinh(2j*eta'))
```

**Checked by running it:** both directions were written as a script and compared with PROJ (pyproj 3.8.0) at random points between 47 and 56 degrees north, up to 4 degrees from the central meridian, in both zones.

- Inverse, 10,000 points per zone: at most 0.002 mm off with four terms, 0.34 mm with three, 11 cm with two. Four are used.
- Forward, 20,000 points per zone: at most 0.0002 mm off.
- The coefficients were written down from memory, because no publication could be opened from this machine. The comparison with PROJ is what confirms them.

**Reference values for the tests,** from PROJ, at round grid crossings in the open sea and on the equator:

- Zone 32
  - 0° N, 9° E: E 500000.0000, N 0.0000
  - 54.5° N, 7° E: E 370485.4867, N 6040994.8115
  - 56° N, 3° E: E 126049.9707, N 6222336.3352
- Zone 33
  - 0° N, 15° E: E 500000.0000, N 0.0000
  - 55° N, 14° E: E 436032.5769, N 6095248.7081
  - 56° N, 19° E: E 749395.3328, N 6213301.5872

### From ETRS89 to the frame of GPS

ETRS89 is fixed to the European plate as it stood in 1989. GPS uses a global frame in which the plate moves north-east, so a point's GPS coordinates are its ETRS89 coordinates plus that motion:

```
years = (now as a decimal year) - 1989.0
north += 0.0156 m * years
east  += 0.0192 m * years
```

- **Source:** the rotation of the Eurasian plate in ITRF2014, 0.085, 0.531 and -0.770 milliarcseconds a year. PROJ ships it as `ITRF2014:EURA`.
- **Size:** 0.59 m north and 0.73 m east at the start of 2027.
- **One vector for the whole country** instead of the full rotation: over 47 to 55 degrees north and 6 to 15 degrees east it is at most 8 cm off per axis in 2027.
- **Direction:** the script gives the same size for both directions, so the sign is the easy mistake. A test fixes it: the shown point lies north-east of its ETRS89 coordinates.

**Against it:** a phone's GPS is off by meters, so 0.94 m drowns in the noise. **Why it is done anyway:** noise averages out along a walk and in the alignment, but this offset does not. It would push every symbol the same way, and the user would search 0.94 m beside each mark. It costs three lines.

**Rejected: let the service convert** (`SRSNAME` in degrees). It depends on each service and on its axis order, and the box still needs the forward direction.

**Rejected: `proj4` as a dependency.** One projection in two zones takes about 50 lines and is confirmed against PROJ.

### The scale of the local plane

The installed library (1.31.1) uses one length per degree for the whole earth. Its 1.32.0 changelog gives the resulting error as up to 0.27 m per 100 m at 51 degrees. With symbols up to about 250 m from the user, but searched for from a few meters away, only the distance to the GPS zero matters. Once the published 1.32.0 is installed the error is gone. Nothing is built around it here.

## 6. Requests

- **Trigger:** a new fix in the store, with an accuracy of 100 m or better, while a recording runs and the parameter is set.
- **Grid:** cells of 200 m in UTM coordinates, aligned to multiples of 200 m. The request box is the cell plus 50 m on each side, so 300 m wide. A user at the edge of a cell still sees 50 m ahead.
- **Again only after walking out:** a new request needs a fix more than 25 m outside the current cell. A jittering fix at the border so causes no second request.
- **What the server learns:** the IP address, the site's address as origin, and a 300 m box. Not the position within it.
- **Old points stay** until the new answer is there, and stay when it fails.
- **Time limit:** 30 s for both requests together, through one `AbortSignal`. It is provisional. Step 1 measures ten boxes, and the limit becomes three times the slowest, but at least 10 s and at most 60 s. A slowest box above 20 s reverses the choice of the source (section 3).
- **Retry:** at most three attempts per cell, at least 60 s apart, each started by a fix. A dead zone of the mobile network then heals without a loop.
- **One failure message:** the toast "Survey points could not be loaded. The recording is not affected." appears at the first failure and not again until a load has succeeded. The note keeps the state in words.
- **Never a disturbed recording:** no part of the recording waits for the request. Every error ends in the slice. Parsing 1,000 positions must take under 50 ms on a phone; otherwise the cap in `COUNT` goes down.
- **Logs** name the result and the counts, never the box, the cell, the address or a position. The log becomes part of the recording.

### Texts elsewhere

- **`README.md` of the Recorder, "What a recording is good for":** the sentence "no network sync" gets a second one: "With `?surveyPoints=1` the app asks a state's land register for boundary points around you and so tells that server, to about 300 m, where you are."
- **`README.md`, new part "Survey points" after "Where a reference point is shown":** the parameter, the source and licence, when a request is made, which points are left out, how exact a symbol is, and the warning line. "UI Elements per State" gets one bullet for the parameter.
- **`GpsPlusSlamJs_Landing/legal/index.html`:** "three ways only" becomes four, with "the Recorder, only when its link turns survey points on, asks a state's land register for the points in a box of about 300 m around you". The Recorder's part names the service and what it receives: the IP address and the box. The sidecar and the pinned hash change in the same commit.
- **`URL_PARAM_VALUE_ALLOW_LIST`** in `src/recording/device-info-note.ts` gets `surveyPoints`, so a recording says that the display was on. It holds the flag only, never points.

## 7. State

`src/state/survey-points-slice.ts`, named `surveyPoints`:

```typescript
interface SurveyPointsState {
  readonly phase: 'idle' | 'loading' | 'ready' | 'failed' | 'uncovered';
  readonly sourceId: string | null;
  /** The cell the last attempt was for. */
  readonly cell: string | null;
  readonly attempts: number;
  readonly lastAttemptAt: number | null;
  readonly points: readonly SurveyPoint[];
  readonly omitted: SurveyPointAnswer['omitted'] | null;
  readonly failureShown: boolean;
}
```

- **Rules in the reducer:** an answer for another cell than the current one is dropped, a failure keeps the points, a success clears `failureShown`, and an abort returns to `ready` with points or to `idle` without.
- **Loading** runs in a store listener, `src/survey-points/wire-survey-point-loading.ts`. It follows the pattern of `wireRefPointSubscribers`: subscribe, compare the last fix, dispatch, fetch, dispatch. The clock and `fetch` are passed in.
- **Kept over the reset** between recordings (`RECORDER_KEEP_ON_RESET`), so a second recording at the same place needs no second request. Without a zero nothing is drawn.
- **Not persisted:** the prefix stays out of `persistedExtraPrefixes`.
- **Not reference points:** no code here imports `ref-points-slice`, and nothing is dispatched into `refPoints` or `gpsData`.
- **Leaving AR** aborts a running request through the session scope.

## 8. Display

- **Shared path:** `syncGpsAnchoredMeshes` gets an optional `shape: 'sphere' | 'cone'`, default `'sphere'`, which also becomes part of the resource key. The reference points call it unchanged.
- **Symbol:** a cone 0.5 m high and 0.12 m in radius, standing on its tip, with the tip at the point. It is magenta (`VIS_COLORS.SURVEY_POINT`, `0xff00ff`). All other markers here are spheres or cubes in red, green, yellow, cyan or blue. The sun marker is also magenta, but it hangs in the sky and needs `?debug=1`.
- **`SurveyPointVisualizer`** (`src/visualization/survey-point-visualizer.ts`) has `sync(points, zero, groundY)` and `clear()`. It keeps only its meshes and the label.
- **`wireSurveyPointDisplay`** (`src/survey-points/wire-survey-point-display.ts`) subscribes to the store and calls `sync` when the points, the zero or the last fix change. The meshes sit in `scene`, so a new zero moves them through the same conversion as the reference points. Without a zero it clears them.
- **Label:** one text sprite above the nearest symbol within 20 m of the camera, chosen anew at each fix. One label is no list, and 200 labels could not be read.

### The height

At each fix, about once a second:

```
floor = estimateFloor(grid, camera position in the AR frame)
groundY = floor with confidence >= 0.5
            ? camera height in the scene - floor.heightAboveFloorM
            : camera height in the scene - 1.5
```

- All symbols stand at that one height. It changes only when the new value differs by more than 0.3 m, so symbols do not tremble.
- The difference of heights carries over from the AR frame to the scene, because the alignment only turns about the vertical and does not scale.
- 1.5 m is a phone held in front of the chest. The floor estimator's sidecar gives a median camera height of 1.67 m over 90 recordings. A value between 1.3 and 1.7 moves the symbol by 0.2 m at most, less than half its height.
- **On a slope** a distant symbol stands above or below the real ground and becomes right as the user walks up to it. That is where it is needed.

### The note

- One element, `#survey-points-note`, created inside `#hud` below the pill, and only with the parameter. It lets taps pass through.
- **While points are shown:** "{n} official boundary marks nearby. {credit}" and, on the next line, "Do not dig, do not move a mark, do not enter private land."
- **Other states:** "Loading survey points...", "No boundary marks in this area.", "No survey points available for this area.", "Survey points could not be loaded."
- If `overCap` is not 0, the first line starts with "The nearest {n}".
- **Credit for the first source:** "Source: Geobasis NRW, dl-de/zero-2.0".
- No button, no list, nothing in the settings.

## 9. Milestones

Every production file gets its `.md` sidecar in the same commit. Each test says in a comment why it matters.

### Milestone 1: the data, without a request from the app

**Step 1, before any parser: capture the answers.** From a machine that reaches the services:

1. `GetCapabilities` and `DescribeFeatureType` for both feature types: prefix, namespace, supported systems, formats, bounds, limits.
2. Requests 1 and 2 for ten boxes of 300 m, five in towns and five in the country, with an `Origin` header. Note the status, `Access-Control-Allow-Origin`, content type, size, time, the number of positions, the share without a mark and the codes found.
3. The same two requests from a page in Android Chrome, because `curl` does not enforce the origin rules.
4. Decide by the list in section 3. Write the measured numbers and any change into this doc, without the boxes.
5. Trim one answer of each request to five features and replace every id and coordinate by an invented one. These are the fixtures. The real answers are not committed.

**Files,** in `src/survey-points/`:

- `utm.ts`: `utmToLatLon`, `latLonToUtm`
- `etrs89-to-gps.ts`: the plate motion
- `survey-point-codes.ts`: the tables for marks and accuracy classes
- `alkis-wfs-parse.ts`: XML to features, validation
- `alkis-wfs-source.ts`: the two addresses, the join, the filter, the cap
- `survey-point-source.ts`: the interface and `sourceFor`

**Tests first:**

- `utm.test.ts`: the six reference values to 1 mm, both ways, in both zones.
- `utm.property.test.ts`: there and back is the same point to 1 mm.
- `etrs89-to-gps.test.ts`: 0.59 m north and 0.73 m east at the start of 2027; zero in 1989; the direction is north-east.
- `alkis-wfs-parse.test.ts` (jsdom): the fixtures; an exception report with status 200; cut XML; HTML instead of XML; a document type declaration; a bad id, code and coordinate, each dropped alone.
- `alkis-wfs-parse.property.test.ts`: no string makes it do anything but return or throw its own error type.
- `alkis-wfs-source.test.ts`: the join by object id in all id forms seen; an unmatched position; code `9500`, a missing mark and an unknown code are left out and counted; two positions of one boundary point; the cap keeps the nearest 200; no positions means no second request; positions outside the box are a broken answer.

**Acceptance:** the capture is written down, all tests are green, and nothing in the app imports the folder yet.

### Milestone 2: state and loading, still switched off

**Files:**

- `src/survey-points/survey-points-flag.ts`: `surveyPointsEnabledFromSearch`
- `src/survey-points/request-cell.ts`: grid cell, box, "has walked out"
- `src/state/survey-points-slice.ts`
- `src/survey-points/wire-survey-point-loading.ts`
- `src/state/recorder-store.ts`: the reducer and the keep-list

**Tests first:**

- `survey-points-flag.test.ts`: `1` and `true` count in any case and with spaces; absent, `0` and other values do not.
- `request-cell.test.ts` and its property test: every point of a cell gives the same box; a walk of 24 m past the border asks nothing, 26 m asks once.
- `survey-points-slice.test.ts`: the reducer rules of section 7.
- `wire-survey-point-loading.test.ts`, with a fake `fetch` and fake timers:
  - no request before a fix, for a fix worse than 100 m, or outside the bounds
  - one request pair per cell
  - a timeout ends as `failed` with one message and keeps the old points
  - a broken answer does the same
  - three attempts per cell, 60 s apart, then no more
  - a late answer for a left cell is dropped
  - a detach aborts the request
  - no log line holds the address, the cell or a position
- `recorder-store.test.ts`: `surveyPoints` actions are never persisted while recording; the slice survives the reset.

**Acceptance:** green tests. `main.ts` does not call the loader yet, so no build can send a request before the privacy text is there.

### Milestone 3: display, texts, switch

**Files:**

- `src/visualization/sync-gps-anchored-meshes.ts`: the `shape` option
- `GpsPlusSlamJs_AppFramework/src/visualization/vis-colors.ts`: `SURVEY_POINT`
- `src/visualization/survey-point-visualizer.ts`
- `src/survey-points/ground-height.ts`: the height rule, pure
- `src/survey-points/wire-survey-point-display.ts`
- `src/ui/survey-points-note.ts`
- `src/ar/wire-ar-scene.ts`: one `scope.wire('Survey points', enabled, ...)` block that starts loading, display and note
- `src/main.ts`: reads the flag once and passes it on
- `README.md`, the legal page with its sidecar and hash, `device-info-note.ts`

**Tests first:**

- `main.survey-points-wiring.test.ts`:
  - **without the parameter,** Enter AR, a recording and three fixes in the source's bounds cause no `fetch`, no note element and no mesh, and the slice keeps its initial state
  - with it, the first good fix causes the first request
- `sync-gps-anchored-meshes.test.ts`: the cone's tip is at the item's position; a sphere and a cone of the same colour and radius share no geometry; the default is unchanged.
- `wire-survey-point-display.test.ts`: a new zero moves every symbol to the place `calcRelativeCoordsInMeters` gives; no zero clears them; a detach leaves nothing in the scene; the reference point slice is the same object before and after.
- `ground-height.test.ts`: the floor at confidence 0.5; the fallback below it and without a grid; changes under 0.3 m are ignored.
- `survey-point-visualizer.test.ts`: only the nearest symbol within 20 m has a label; the label leaves out an unknown accuracy class.
- `survey-points-note.test.ts` (jsdom): the text for each state; credit and warning whenever points are shown.
- `legal-page.test.js`: the page names the service.

**Acceptance:**

- The fast gate and `pnpm run check:deadcode` are green.
- Screenshots of the note at 360 px width, in each state and with the menu open, show no overlap with the pill, the map buttons or the Stop button.
- On an Android phone with Chrome, outdoors, with the parameter: symbols appear within the time limit, stand on the ground nearby, and move with a new alignment like the reference points. The finished zip holds no survey point.
- On the same phone without the parameter, the network log shows no request to the source.

## 10. Risks

- **The answers differ from the sketch.** Likely in details. Step 1 comes first for that reason, and only `alkis-wfs-parse.ts` and `alkis-wfs-source.ts` depend on it.
- **The service is slow or down.** The app shows one message and records on.
- **The symbol is meters away from the mark.** Expected, since GPS is off by meters. The README says so. "Not found" then means "not found within a few meters", and a count made with it carries that limit.
- **Marks are buried or overgrown.** The register does not say so. The warning line must therefore stay visible while symbols are shown.
- **Dense towns pass the cap of 200.** Step 1 measures it. If more than two of the ten boxes pass it, the grid shrinks to 100 m with a box of 200 m, before the cap grows.
- **The operator changes the address or the terms.** Both sit in one file per source.
- **Drawing cost.** Up to 200 meshes with one shared geometry and material, so up to 200 draw calls. If the phone's frame rate drops visibly against a run without the parameter, the cap goes to 100 before anything else is tried.

## 11. The strongest argument against each decision

- **North Rhine-Westphalia first:** Rhineland-Palatinate's GeoJSON would need no XML parser. It lost on time and reuse.
- **Two requests:** one request with a stored query or a server-side join would halve the wait. It depends on optional parts of WFS that the services may not have.
- **Unknown mark codes left out:** some real marks stay invisible. A count of found marks is worth more when every symbol is known to stand for one.
- **Plate motion included:** GPS noise is larger. See section 5.
- **Only while recording:** a user would like to look around before pressing Start. That needs a second path for fixes and a zero without a recording, a change to the core of the app for a trial feature.
- **One height for all symbols:** wrong on slopes at a distance. A terrain model would be a second network source, with its own offset to the phone's height.
- **Kept over the reset:** old points can outlive a long pause. The register changes over months, and a page load clears them.
- **A 300 m box:** a larger box would hide the user better, but it loads more points than can be shown.
- **Three attempts per cell:** a single attempt would be simpler. Outdoors, one gap in the mobile network would then empty the whole cell.
- **A label on the nearest symbol only:** the user cannot compare marks at a distance. The label is for the moment of searching.
- **Always-visible warning line:** it covers part of the camera view. It is two short lines, and only with the parameter.

## 12. Not part

- A button that marks a survey point as found.
- Any use for the alignment.
- Survey points on the map, in the summary or in a replay.
- A second state. It follows when the first has been tried outdoors.

## Needs a person

- **Network access for step 1:** the machine that builds this must reach `www.wfs.nrw.de`, and for the fallback `isk.geobasis-bb.de` and `www.geoportal.rlp.de`. Otherwise a person runs step 1 and hands over the trimmed answers.
- **The outdoor check of milestone 3,** on an Android phone in the area of the source.

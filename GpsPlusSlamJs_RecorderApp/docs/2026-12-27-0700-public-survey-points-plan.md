# Official survey points in the AR view - plan

Status: built 2026-12-27; the outdoor check on a phone is open (last section). The text below says what was built.

With `?surveyPoints=1` in the address, the Recorder shows official boundary points of the land register near the user in the AR view while a recording runs. The purpose is to see outdoors how many of these points can be found. Without the parameter nothing changes: no request, no symbol, no setting, no hint.

The data service was asked for ten boxes before this was written. Sections 3 and 4 hold what it answered.

## 1. Decisions in short

- **First source:** the ALKIS WFS of North Rhine-Westphalia, behind a `SurveyPointSource` interface.
- **Requests:** two kinds of GET request for a box of 300 m on a 200 m grid. The first asks for all positions in the box, the second for the boundary points those positions belong to. Neither depends on where in the box the user stands.
- **Only points with a known physical mark** are kept. The nearest 200 are drawn, chosen anew at each fix.
- **Position:** converted to latitude and longitude in the app, then moved by the plate motion since 1989 (about 0.94 m today), so it is in the frame of GPS.
- **Height:** the symbol's tip stands on the ground under the user, measured from the depth grid, or 1.5 m below the phone where that has no answer.
- **When:** only while a recording runs, because the app has no stored fix and no GPS zero before that (section 2).
- **State:** a `surveyPoints` slice in the Redux store, empty at the start of each recording and never persisted.
- **Symbol:** a magenta cone standing on its tip. The nearest one within 20 m carries a small label.
- **Text:** one note below the status pill, only while recording, with the source credit, the warning line and the loading state.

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
- **A capped download exists:** `readResponseBodyCapped` (`GpsPlusSlamJs_AppFramework/src/storage/capped-response-body.ts:46`). It was no built entry of the framework, so an app could not import it in the browser; it is one now (`config/tsdown.config.ts`).
- **Error reports:** for links to other sites the scrubber keeps only the host (`GpsPlusSlamJs_AppFramework/src/utils/sentry-options.ts:52`), so the requested box does not leave in a report through the address. Log lines are different: they go into the recording's `diagnostics/logs.txt`.
- **No coordinate conversion exists.** A search for `utm`, `proj4`, `etrs` and `25832` over the sources and `package.json` files found no UTM code in any package and no such dependency.
- **The privacy page counts the ways the location leaves the device** ("in three ways", `GpsPlusSlamJs_Landing/legal/index.html:190`) and promises to change before the apps do. `tests/repo-config/legal-page.test.js` pins a hash of its text.
- **No Content-Security-Policy** in the Recorder's page or in `wrangler.toml` would block the request.

### Assumed, not checked

- Chrome on Android treats the service as desktop Chrome does.
- Offices outside the ten boxes use the same elements. Codes other than those seen are covered by the official lists.
- Depth works on the phones used. If not, the fallback height applies.

## 3. Sources

### The choice: North Rhine-Westphalia first

- **It answers a web page.** Both requests below worked from a page in desktop Chrome on 2026-12-27; the service returns the page's origin in `Access-Control-Allow-Origin`.
- **Licence `dl-de/zero-2.0`:** it asks for no attribution, so a fault in the credit line breaks no licence. The credit is shown anyway.
- **Same model as Brandenburg:** both serve the AAA model as WFS 2.0 with GML, so most of the code serves two states.
- **Rejected as first: Rhineland-Palatinate.** GeoJSON needs no XML and perhaps no join, which is the strongest argument against the choice. But an unfiltered request took 21 to 25 s, and its code would help no other state.
- **Rejected as first: Brandenburg.** Equal in effort, but the licence `dl-de/by-2.0` requires the credit.

### Measured on 2026-12-27

Ten boxes of 300 m, in towns and in the country, without the property selection of section 4:

- **Positions per box:** 12, 14, 19, 21, 120, 127, 237, 391, 451 and 674. Every position named exactly one boundary point, and every boundary point asked for came back.
- **Time:** request 1 took 0.12 to 0.90 s, request 2 for up to 200 ids 0.24 to 1.07 s, over a fixed line.
- **Size:** about 2 kB per position and 1 kB per boundary point. The service does not compress. With the property selection it is 0.6 kB and 0.3 kB.
- **Mark codes** of 1,113 boundary points: 805 times `1000`, 288 times `9500`, 20 times `9998`. The share without a mark goes from 0 to 75 % between boxes.
- **Accuracy codes** of 2,066 positions: `2100` 267, `2200` 609, `2300` 685, `3000` 11, none 494.
- **Length of the address:** 471 ids in one request were answered, 674 ids gave status 414.
- **Reading the XML:** 32 ms for an answer of 619 kB on a desktop computer. Not measured on a phone.

### The interface

```typescript
interface SurveyPointSource {
  readonly id: string; // 'nw'
  readonly zone: 32 | 33;
  readonly credit: string;
  /** Where the source has data, from its own capabilities document. */
  readonly bounds: LatLonBounds;
  load(box: UtmBox, io: SurveyPointIo): Promise<SurveyPointAnswer>;
}

interface SurveyPointIo {
  readonly fetchImpl: typeof fetch;
  readonly signal: AbortSignal;
}

interface SurveyPointAnswer {
  /** Every marked point of the box. */
  readonly points: readonly SurveyPoint[];
  /** The service had more positions than it returned. */
  readonly incomplete: boolean;
}

interface SurveyPoint {
  readonly id: string; // object id of the boundary point
  readonly lat: number; // GPS frame, see section 5
  readonly lon: number;
  readonly markCode: number;
  readonly accuracyCode?: number;
}
```

`load` gets the box and never the user's position, so a request cannot depend on it.

A pure `sourceFor(position, sources)` picks the first source whose bounds hold the position. For the first source they are 50.24 to 52.56 degrees north and 5.61 to 9.59 degrees east. Outside all bounds no request is made, and the note says "No survey points available for this area." The bounds are a rectangle, and it reaches up to about 110 km beyond the state. A user there causes a request that comes back empty, and the note says that this register has no marks here. That is accepted: a state outline would be more code to save an empty request.

## 4. The data

### Request 1: positions in the box

```
GET https://www.wfs.nrw.de/geobasis/wfs_nw_alkis_aaa-modell-basiert
  ?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature
  &TYPENAMES=adv:AX_PunktortTA
  &SRSNAME=urn:ogc:def:crs:EPSG::25832
  &BBOX=<minE>,<minN>,<maxE>,<maxN>,urn:ogc:def:crs:EPSG::25832
  &PROPERTYNAME=adv:istTeilVon,adv:position,adv:qualitaetsangaben/adv:AX_DQPunktort/adv:genauigkeitsstufe
  &COUNT=2000
```

### Request 2: the boundary points of those positions

```
GET (same address)
  ?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature
  &TYPENAMES=adv:AX_Grenzpunkt
  &RESOURCEID=<id>,<id>,...
  &PROPERTYNAME=adv:abmarkung_Marke
```

- The box filter goes on `AX_PunktortTA` because it carries the position. The boundary point has none of its own, so a box on it would match nothing.
- Requests stay GET with no own headers. A POST with an XML body makes the browser send a preflight request.
- **Request 2 asks for every id of the box, sorted, in batches of 400,** one after the other. Picking the ids near the user would tell the server where in the box the user stands. 400 ids make an address of about 7,000 characters.
- With no positions in the box, request 2 is not sent.
- After an abort no further batch is sent.
- `PROPERTYNAME` cuts the answers to about a third.

### The answers

These have the shape of the real answers, with the elements the app does not read left out. **Ids and numbers are invented; the test fixtures are made from these.** The default namespace is the one of the features, and `xlink`, `gml` and `wfs` are as shown. Coordinates are east, then north.

```xml
<!-- request 1, Content-Type: application/gml+xml; version=3.2.1; charset=utf-8 -->
<?xml version="1.0" encoding="utf-8"?>
<wfs:FeatureCollection timeStamp="2026-01-01T12:00:00.000+01:00" numberReturned="2" numberMatched="2"
  xmlns="http://www.adv-online.de/namespaces/adv/gid/7.1"
  xmlns:gml="http://www.opengis.net/gml/3.2"
  xmlns:wfs="http://www.opengis.net/wfs/2.0"
  xmlns:xlink="http://www.w3.org/1999/xlink">
<wfs:boundedBy>
<gml:Envelope srsName="urn:ogc:def:crs:EPSG::25832" srsDimension="2">
<gml:lowerCorner>400010.000 5000020.000</gml:lowerCorner>
<gml:upperCorner>400120.000 5000230.000</gml:upperCorner>
</gml:Envelope>
</wfs:boundedBy>
<wfs:member>
<AX_PunktortTA gml:id="DEXX000000000P01">
<istTeilVon xlink:href="urn:adv:oid:DEXX000000000G01"/>
<position>
<gml:Point gml:id="o1.id.1.position.Geom_0" srsName="urn:ogc:def:crs:EPSG::25832" srsDimension="2">
<gml:pos>400110.123 5000220.456</gml:pos>
</gml:Point>
</position>
<qualitaetsangaben>
<AX_DQPunktort>
<genauigkeitsstufe>2100</genauigkeitsstufe>
</AX_DQPunktort>
</qualitaetsangaben>
</AX_PunktortTA>
</wfs:member>
<!-- a second wfs:member without qualitaetsangaben: about a quarter have none -->
</wfs:FeatureCollection>

<!-- request 2: the same envelope, with members like these -->
<wfs:member>
<AX_Grenzpunkt gml:id="DEXX000000000G01">
<abmarkung_Marke>1000</abmarkung_Marke>
</AX_Grenzpunkt>
</wfs:member>
<wfs:member>
<AX_Grenzpunkt gml:id="DEXX000000000G02">
<abmarkung_Marke>9500</abmarkung_Marke>
</AX_Grenzpunkt>
</wfs:member>

<!-- a refused request: status 400, Content-Type: text/xml -->
<?xml version="1.0"?>
<ows:ExceptionReport xmlns:ows="http://www.opengis.net/ows/1.1" version="1.0.0">
<ows:Exception exceptionCode="NoApplicableCode" locator="InvalidParameterValue">
<ows:ExceptionText>InvalidParameterValue</ows:ExceptionText>
</ows:Exception>
</ows:ExceptionReport>
```

An empty box gives a feature collection with `numberReturned="0"` and no member; it does not declare the features' namespace.

### The join

1. From request 1 keep, for each position, the object id in `istTeilVon` without its prefix `urn:adv:oid:`, the coordinates and the accuracy code.
2. Ask for the boundary points of all those ids and index them by `gml:id`, which is the bare id of 16 characters.
3. Join. A position without a boundary point is dropped: other kinds of survey points use the same position type.
4. If one boundary point has two positions, the one with the lower accuracy code wins, then the lower id of the position, so the result does not depend on the order of the answer.

### Which points are shown

The codes are those of the official code list `AX_Marke` (GDI-DE Registry).

- **Shown:** codes from 1000 to 5999, the kinds of physical marks.
- **Left out, no mark:** `9500`, or no mark element at all.
- **Left out, unknown:** every other code, above all `9998` (not to be told from the sources). A symbol there would count as "not found" although nobody knows whether a mark exists.
- **`incomplete`** is true when `numberMatched` is larger than `numberReturned` in any of the answers, or when 2,000 positions came back. The note then says so.

### What is written about a point

- **The kind of mark:** 1100 to 1199 "Boundary stone", 1200 to 1299 "Pipe", 1300 to 1399 "Bolt or nail", every other shown code "Boundary mark". The first source mostly says only `1000`, a mark in general.
- **The accuracy,** from the official list `AX_Genauigkeitsstufe_Punktort`, as the bound its class states: `2000` 2 cm, `2050` 2.5 cm, `2100` 3 cm, `2200` 6 cm, `2300` 10 cm, `2400` 20 cm, `3000` 30 cm, `3100` 60 cm, `3200` 1 m, `3300` 5 m. The line reads "surveyed to 3 cm". The bound is a standard deviation. Without a class, or with another code, the line is left out.
- No coordinate is ever shown, so no digit can claim more than the class supports.

### Everything that comes back is untrusted

- Status 200, an XML content type and a root `wfs:FeatureCollection`, else the answer is broken. An `ExceptionReport` is broken with any status.
- Each body is read through `readResponseBodyCapped` with a cap of 5 MB. The largest answer measured was 1.3 MB, before the property selection.
- The XML is read with `DOMParser`. A `parsererror` is broken. A document type declaration is refused before parsing.
- Ids must match `^[A-Za-z0-9]{16}$`, codes must be integers from 0 to 99999, and coordinates finite numbers in the expected system. A single bad feature is dropped.
- A position must lie in the requested box, with 5 m to spare. If positions came back and none does, the whole answer is broken. This catches swapped axes and a wrong zone. The same holds when features came back and none of them can be read.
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
- The comparison with PROJ confirms the coefficients.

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

- **Source:** the rotation of the Eurasian plate in ITRF2014, -0.085, -0.531 and 0.770 milliarcseconds a year. PROJ ships it as `ITRF2014:EURA`.
- **Size:** 0.59 m north and 0.73 m east at the start of 2027.
- **One vector for the whole country** instead of the full rotation: over 47 to 55 degrees north and 6 to 15 degrees east it is at most 8 cm off per axis in 2027.
- **Direction:** the script gives the same size for both directions, so the sign is the easy mistake. A test fixes it: the shown point lies north-east of its ETRS89 coordinates.

**Against it:** a phone's GPS is off by meters, so 0.94 m drowns in the noise. **Why it is done anyway:** noise averages out along a walk and in the alignment, but this offset does not. It would push every symbol the same way, and the user would search 0.94 m beside each mark. It costs three lines.

**Rejected: let the service convert** (`SRSNAME` in degrees). It depends on each service and on its axis order, and the box still needs the forward direction.

**Rejected: `proj4` as a dependency.** One projection in two zones takes about 50 lines and is confirmed against PROJ.

### The scale of the local plane

The installed library (1.31.1) uses one length per degree for the whole earth. Its 1.32.0 changelog gives the resulting error as up to 0.27 m per 100 m at 51 degrees, growing from the middle of the path that was fitted. A mark 300 m from there is then shown up to 0.8 m off, as much as the plate motion corrected above. Once the published 1.32.0 is installed the error is gone. Nothing is built around it here; until then the README names it as part of how exact a symbol is.

## 6. Requests

- **Trigger:** a new fix in the store, with an accuracy of 100 m or better, while a recording runs and the parameter is set.
- **Grid:** cells of 200 m in UTM coordinates, aligned to multiples of 200 m. The request box is the cell plus 50 m on each side, so 300 m wide. A user at the edge of a cell still sees 50 m ahead.
- **Again only after walking out:** a new request needs a fix more than 25 m outside the current cell. A jittering fix at the border so causes no second request. A new cell aborts the request of the old one.
- **What the server learns:** the IP address, the site's address as origin, and the box. Every request is the same wherever in the cell the user stands.
- **Old points stay** until the new answer is there, and stay when it fails. They go when the user leaves the covered area.
- **Time limit:** 30 s for all requests of a cell together, through one `AbortSignal` that also covers reading the body. The slowest box took 2 s over a fixed line, so this leaves room for a slow mobile network. The value is provisional until the outdoor trial.
- **Retry:** at most three attempts per cell, at least 60 s apart, each started by a fix. A dead zone of the mobile network then heals without a loop.
- **One failure message:** the note says "Survey points could not be loaded. The recording is not affected." until a load succeeds, also while a further attempt for the same cell runs. A new cell shows "Loading survey points..." first. No toast.
- **Never a disturbed recording:** no part of the recording waits for the request. Every error ends in the slice.
- **Logs** name the result and how many features were unusable, never the box, the cell, the address, a position or the number of points. The log also goes along with error reports, and in a public register on a fixed grid the counts could name the box. Of a foreign error only the name is logged, because its message can hold the address. The log becomes part of the recording.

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
  /** The cell the last attempt was for, as source/east/north of its corner; null after an abort. */
  readonly cell: string | null;
  readonly attempts: number;
  readonly lastAttemptAt: number | null;
  /** Every marked point of the box. */
  readonly points: readonly SurveyPoint[];
  readonly incomplete: boolean;
}
```

- **Rules in the reducer:** an answer for another cell than the current one is dropped, a failure keeps the points, `uncovered` clears them, and an abort clears `cell` and `attempts` so that the next fix loads again.
- **Loading** runs in a store listener, `src/survey-points/wire-survey-point-loading.ts`. It follows the pattern of `wireRefPointSubscribers`: subscribe, compare the last fix, dispatch, fetch, dispatch. The clock and `fetch` are passed in.
- **Each recording starts empty,** like every slice outside `RECORDER_KEEP_ON_RESET`. The loader is attached through `followRecordings` (`src/state/recording-counter.ts:67`), so the reset aborts a running request. A second recording at the same place costs one more load and cannot inherit used-up attempts.
- **The request ends with the recording and with AR:** the loader aborts when `isRecording` becomes false, and `onSessionEnd` in `src/main.ts` (line 1541) disposes it through a slot in the AR session's resources. The session scope alone is not enough: it is disposed only at the next Enter AR.
- **Not persisted:** the prefix stays out of `persistedExtraPrefixes`.
- **Not reference points:** no code here imports `ref-points-slice`, and nothing is dispatched into `refPoints` or `gpsData`.

## 8. Display

- **Shared path:** `syncGpsAnchoredMeshes` gets an optional `shape: 'sphere' | 'cone'`, default `'sphere'`, which also becomes part of the resource key. The reference points call it unchanged.
- **Symbol:** a cone 0.5 m high and 0.12 m in radius, standing on its tip, with the tip at the point. It is magenta (`0xff00ff`, a constant of the visualizer). All other markers here are spheres or cubes in red, green, yellow, cyan or blue. The sun marker is also magenta, but it hangs in the sky and needs `?debug=1`.
- **`SurveyPointVisualizer`** (`src/visualization/survey-point-visualizer.ts`) has `sync({ points, zero, groundY, camera })` and `clear()`. It keeps only its meshes and the label; the camera's place decides which symbol is labelled. The wiring hands it the 200 points nearest to the last fix (`src/survey-points/nearest-survey-points.ts`).
- **`wireSurveyPointDisplay`** (`src/survey-points/wire-survey-point-display.ts`) subscribes to the store and calls `sync` when the points, the zero or the last fix change. The meshes sit in `scene`, so a new zero moves them through the same conversion as the reference points. Without a zero it clears them. The library keeps its zero for a whole recording, so in the app it changes only between recordings.
- **Label:** one text sprite above the nearest symbol within 20 m of the camera, chosen anew at each fix. One label is no list, and 200 labels could not be read.

### The height

At each fix, about once a second:

```
floor = estimateFloor(grid, camera position in the AR frame)
cameraY = height of (current alignment from the store * camera position in the AR frame)
groundY = floor with confidence >= 0.5
            ? cameraY - floor.heightAboveFloorM
            : cameraY - 1.5
```

- Without an alignment the AR frame is taken as it is, as the scene draws it then. Without a pose (tracking lost) the last height and camera place stay.
- `cameraY` comes from the alignment in the store and not from the drawn camera. The drawn world moves to a new alignment over several frames, so a height read from it would lag behind.
- The 0.3 m, 1.5 m and the confidence of 0.5 are single values, provisional until the outdoor trial.
- All symbols stand at that one height. It changes only when the new value differs by more than 0.3 m, so symbols do not tremble.
- The difference of heights carries over from the AR frame to the scene, because the alignment only turns about the vertical and does not scale.
- 1.5 m is a phone held in front of the chest. The floor estimator's sidecar gives a median camera height of 1.67 m over 90 recordings. A value between 1.3 and 1.7 moves the symbol by 0.2 m at most, less than half its height.
- **On a slope** a distant symbol stands above or below the real ground and becomes right as the user walks up to it. That is where it is needed.

### The note

- One element, `#survey-points-note`, created inside `#hud` below the pill, only with the parameter and shown only while a recording runs. `#hud` also lies over the summary, so the rule is needed.
- It lets taps pass through. `#hud > *` turns pointer events on with the weight of an id, so the rule that turns them off names the note by its id.
- It has two parts that do not depend on each other.
  - **When points are held:** "{n} official boundary marks nearby. {credit}" and, on the next line, "Do not dig, do not move a mark, do not enter private land." `n` is the number drawn; when more are held, the line reads "The nearest {n} official boundary marks. {credit}".
  - **One status line by phase:** "Loading survey points...", "No boundary marks here in this register." (ready without points), "Not all marks of this area could be loaded." (`incomplete`, also without points: a cut answer does not prove the area empty), "No survey points available for this area.", or the failure message of section 6. `idle` has none.
- **Credit for the first source:** "Source: Geobasis NRW, dl-de/zero-2.0".
- No button, no list, nothing in the settings.

## 9. Milestones

Every production file gets its `.md` sidecar in the same commit. Each test says in a comment why it matters. Tests use invented coordinates: an injected source with round bounds, or a whole degree.

### Milestone 1: the data, without a request from the app

**Files,** in `src/survey-points/`:

- `utm.ts`: `utmToLatLon`, `latLonToUtm`
- `etrs89-to-gps.ts`: the plate motion
- `survey-point-codes.ts`: which codes are marks, and the texts
- `alkis-wfs-parse.ts`: XML to features, validation
- `alkis-wfs-source.ts`: the addresses, the batches, the join
- `survey-point-source.ts`: the interface and `sourceFor`

**Tests first:**

- `utm.test.ts`: the six reference values to 1 mm, both ways, in both zones.
- `utm.property.test.ts`: there and back is the same point to 1 mm.
- `etrs89-to-gps.test.ts`: 0.59 m north and 0.73 m east at the start of 2027; zero in 1989; the direction is north-east.
- `survey-point-codes.test.ts`: `1000`, `1110` are marks; `9500`, `9998`, `9999` and a missing code are not; a class without a text gives none.
- `alkis-wfs-parse.test.ts` (jsdom): the fixtures of section 4; an empty collection; an exception report with status 400 and with 200; cut XML; HTML instead of XML; a document type declaration; a bad id, code and coordinate, each dropped alone.
- `alkis-wfs-parse.property.test.ts`: no string makes it do anything but return or throw its own error type.
- `alkis-wfs-source.test.ts`: the join; an unmatched position; points without a mark; two positions of one boundary point; no positions means no second request; 401 ids make two batches in sorted order, whatever the order of the answer; more matched than returned is `incomplete`; positions outside the box are a broken answer.

**Acceptance:** all tests are green, and nothing in the app imports the folder yet.

### Milestone 2: state and loading, still switched off

**Files:**

- `src/survey-points/survey-points-flag.ts`: `surveyPointsEnabledFromSearch`
- `src/survey-points/request-cell.ts`: grid cell, box, "has walked out"
- `src/state/survey-points-slice.ts`
- `src/survey-points/wire-survey-point-loading.ts`
- `src/state/recorder-store.ts`: the reducer

**Tests first:**

- `survey-points-flag.test.ts`: `1` and `true` count in any case and with spaces; absent, `0` and other values do not.
- `request-cell.test.ts` and its property test: every point of a cell gives the same box; a walk of 24 m past the border asks nothing, 26 m asks once.
- `survey-points-slice.test.ts`: the reducer rules of section 7.
- `wire-survey-point-loading.test.ts`, with a fake `fetch` and fake timers:
  - no request before a fix, for a fix worse than 100 m, or outside the bounds
  - one load per cell, and two fixes in different corners of one cell give the same addresses to the letter, with more than 400 positions in the box
  - a timeout ends as `failed` and keeps the old points: with no answer at all, with headers and a hanging body, and when request 1 uses most of the time
  - a broken answer does the same
  - three attempts per cell, 60 s apart, then no more
  - a new cell aborts the old request, and a late answer for it is dropped
  - the end of the recording and a detach abort the request
  - a second recording in the same cell loads again, also after three failures and after an abort
  - no log line holds the address, the cell or a position
  - every dispatched action starts with `surveyPoints/`, and `gpsData` and `refPoints` stay the same objects
- `recorder-store.test.ts`: `surveyPoints` actions are never persisted while recording.

**Acceptance:** green tests. `main.ts` does not call the loader yet, so no build can send a request before the privacy text is there.

### Milestone 3: display, texts, switch

**Files:**

- `src/visualization/sync-gps-anchored-meshes.ts`: the `shape` option
- `src/visualization/survey-point-visualizer.ts`
- `src/survey-points/ground-height.ts`: the height rule, pure
- `src/survey-points/nearest-survey-points.ts`: which points are drawn, pure
- `src/survey-points/wire-survey-point-display.ts`
- `src/ui/survey-points-note.ts`
- `src/ar/wire-ar-scene.ts`: one `scope.wire('Survey points', enabled, ...)` block that starts loading and display
- `src/main.ts`: reads the flag once, passes it on, wires the note, and disposes the loader in `onSessionEnd`
- `README.md`, the legal page with its sidecar and hash, `device-info-note.ts`

**Tests first:**

- `main.survey-points-wiring.test.ts`, one harness and one sequence of fixes for both cases, with a pose and a scene that work:
  - **without the parameter,** Enter AR, a recording and three fixes in the source's bounds cause no `fetch`, no note element and no mesh, and the slice keeps its initial state
  - with it, the same steps load, show the note and draw symbols; the first good fix causes the first request, and the end of the AR session aborts it
- `sync-gps-anchored-meshes.test.ts`: the cone's tip is at the item's position; a sphere and a cone of the same colour and radius share no geometry; the default is unchanged.
- `wire-survey-point-display.test.ts`: a new zero moves every symbol and the label to the place `calcRelativeCoordsInMeters` gives; no zero clears them; a walk across a cell with more than 200 marks always shows the nearest 200; a detach leaves nothing in the scene; `gpsData` and `refPoints` are the same objects before and after.
- `ground-height.test.ts`: the floor at confidence 0.5; the fallback below it and without a grid; changes under 0.3 m are ignored; an alignment that lifts the scene by several metres gives the new height at once.
- `survey-point-visualizer.test.ts`: only the nearest symbol within 20 m has a label; the label leaves out an unknown accuracy class.
- `survey-points-note.test.ts` (jsdom): every phase with and without points; credit and warning whenever points are shown; hidden outside a recording; it lets taps through.
- `legal-page.test.js`: the page names the service.

**Acceptance:**

- The fast gate and `pnpm run check:deadcode` are green.
- Screenshots of the note at 360 px width, in each state and with the menu open, show no overlap with the pill, the map buttons or the Stop button. The summary shows no note.
- The pull request names the preview address with `?surveyPoints=1`.
- On an Android phone with Chrome, outdoors, with the parameter: symbols appear within the time limit, stand on the ground nearby, and move with a new alignment like the reference points. Reading an answer causes no visible stutter. The finished zip holds no survey point.
- On the same phone without the parameter, the network log shows no request to the source.

## 10. Risks

- **An office fills the register differently.** A feature the parser does not understand is dropped alone, and the log counts it.
- **The service is slow or down.** The app shows one message and records on.
- **The symbol is meters away from the mark.** Expected, since GPS is off by meters. The README says so. "Not found" then means "not found within a few meters", and a count made with it carries that limit.
- **Marks are buried or overgrown.** The register does not say so. The warning line must therefore stay visible while symbols are shown.
- **Dense towns:** the fullest box had 674 positions, so about 400 kB for the first answer and two batches for the second. `COUNT=2000` leaves room for three times that.
- **The operator changes the address or the terms.** Both sit in one file per source.
- **Drawing cost.** Up to 200 meshes with one shared geometry and material, so up to 200 draw calls. If the phone's frame rate drops visibly against a run without the parameter, the cap goes to 100 before anything else is tried.

## 11. The strongest argument against each decision

- **North Rhine-Westphalia first:** Rhineland-Palatinate's GeoJSON would need no XML parser. It lost on time and reuse.
- **Two kinds of request:** a join on the server would halve the wait. The service says it supports none.
- **All ids of the box in request 2:** it loads points that are never drawn. Asking for the nearest ones only would be smaller, but would tell the server the position.
- **Unknown mark codes left out:** some real marks stay invisible. A count of found marks is worth more when every symbol is known to stand for one.
- **Plate motion included:** GPS noise is larger. See section 5.
- **Only while recording:** a user would like to look around before pressing Start. That needs a second path for fixes and a zero without a recording, a change to the core of the app for a trial feature.
- **One height for all symbols:** wrong on slopes at a distance. A terrain model would be a second network source, with its own offset to the phone's height.
- **Each recording starts empty:** a second recording at the same place loads the same points again. That is a few hundred kilobytes, against states that outlive their recording.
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

- The outdoor check of milestone 3, on an Android phone in the area of the source.

# Recorder review step, and the editor blocks it needs - plan

Status: proposed, 2026-12-06. No code yet. Line numbers and line counts are at commit fea44afa0 of the main branch, read only. Nothing in it was run or measured on a phone; every size is an estimate from line counts at that commit and says what it rests on. Packages: `GpsPlusSlamJs_EditorKit` (most of the moved code), `GpsPlusSlamJs_AppFramework`, `GpsPlusSlamJs_TourViewer`, `GpsPlusSlamJs_RecorderApp`, `GpsPlusSlamJs_Globe`.

## 1. Goal

- **The Recorder stays a generic capture app:** as simple as recording a video, but the result is "video plus data", from which a place can later be reconstructed, measured and documented.
- **The screen after recording becomes a review-and-edit step** built from the blocks the desktop tour editor already uses: the map in context, zooming out to the globe, dockable panels and a timeline, with little new code.
  - A block that cannot be reused is a refactoring finding, not a reason for a one-off copy.
- **Fixed requirement:** the moment recording stops, the recording is final and safe on the device, and closing the browser on the review screen loses nothing.
  - It is not met today: the zip is built after the summary appears, and after a verified write the browser copy is deleted and the file handle forgotten, so a reloaded page has nothing to reopen.

### Why this step, in short

- Use cases for a phone recording that holds a walked path, its photos and their positions share a few needs:
  - a one-tap "mark this" during recording, labelled later;
  - photos and marks shown on the map where they were taken;
  - a measuring tool that always shows its uncertainty;
  - a plain-language trust view: tracking gaps, jumps, GPS accuracy, the gap left after a loop;
  - trimming the start and end, then export (GeoJSON, GPX, a report).
- Out of scope: survey-grade or court-proof claims, splat training on the phone, CAD-grade room capture.
- Missing in every package today: a measuring tool, a seekable timeline (replay only plays forward), a manual shutter, voice notes, exports beyond the zip and COLMAP.

### Facts the decisions rest on

- **Live loop closure is an experimental Recorder setting, off by default** ("Correct drift on revisits"): a worker matches each capture against earlier ones and, on a verified revisit, moves the first lap's frame tiles back onto their place and records the correction in the zip. Reference points, fused GPS markers and replay do not use the correction yet, so the review shows it only where the tiles are drawn. The framework's handler for the AR system's own loop closures is not wired in any app.
- **Photos are the automatic WebXR camera frames,** one every 2 s, below the main camera's resolution.
- **Accuracy** (few recordings, one phone class, provisional):
  - shapes within one walk are good to decimetres;
  - map positions are only as good as GPS (typically 2 to 3 m, p90 about 6 m);
  - indoor drift is 1 to 2 m per 100 m;
  - a walked path is where the phone was, not where the wall is.
- **Full-resolution still photos during AR:**
  - Chrome's WebXR camera image is ARCore's GPU texture cropped to the screen (about 886 x 1920 measured on one phone); no API gives more during a session.
  - Opening the rear camera with `getUserMedia` during the session most likely takes it from ARCore: tracking freezes, the session does not end. This is inferred from Android's camera rules and Chromium's frame skip, and untested.
  - Ending the session for a photo works, but loses the ARCore map and needs a new tap.
  - The microphone alongside AR very likely works if its permission is asked before entering AR.
  - A short device test on two phones would settle each point. Until then, marks carry the WebXR frame, not a full-resolution photo.

## 2. Decisions

- **Stop order.** Stop opens the review at once, from the recording already saved in the browser's storage at stop (`RecorderApp/src/recording/stop-recording.ts:256-314`).
  - The zip is built and written in the background, with a non-blocking progress line at the top, as in the Tour Viewer.
  - Closing the page early loses nothing: the recovery list finishes the export on the next start.
  - The browser copy is no longer deleted after a verified write. It stays until the user leaves the review or deletes the recording, so a reloaded review can reopen it.
  - Only actions that need the final zip (share, hand-off to the tour editor) wait for it, and say so.
  - The current summary screen's content (3D path, computed tracks) moves into the review; nothing redundant stays.
  - Why: the fixed requirement holds at the moment of stop, and the person sees the result without waiting for packaging.
- **Timeline.** The review opens in the final state, everything visible. A time slider dragged back shows what had been recorded by time t, and moves back and forth to replay.
  - Why: the end state is what the person checks first; the slider answers "where was I when" without a second mode.
- **Extract first, no interim 2D review.** Every editor block that makes sense in more than one app becomes a real, documented block before the review is built on it, in the editor look on the globe:
  - the dock host and its panels;
  - the globe composition with relief, the map and the 3D city;
  - the recorded-walk layer;
  - selection and undo where the review needs them.
  - Why: a 2D review inside the Recorder from existing blocks (about 900 to 1,400 lines) would be a second, throwaway screen; the editor look needs about 7,000 to 8,500 lines moved out of the Tour Viewer either way. The extraction is reconciled with the four sibling plans (section 5), so one refactor resolves overlapping dependencies instead of two.
- **Lead use cases.**
  - First: measuring and documenting your own places, for example a building's footprint walked as a closed loop, a garden, or a renovation.
  - Second: 3D capture of places for splats.
- **Measuring tool, with its uncertainty.** Built in parallel with a tape-measure field test. Its error bars start from the accuracy facts above and are corrected by the test.
  - Why: a measured length without its uncertainty invites a survey-grade reading the data cannot support.
- **The docking library's dependency exception widens.** dockview may be a production dependency of the shared panel block, used by the tour editor and the Recorder, not only of the Tour Viewer's editor.
  - Why: the panel block is the same code in both apps; a second docking implementation would be the copy the extraction exists to avoid.
- **Phone first, then desktop.** The review runs on both: on the phone right after recording (panels stack, or fold to a bar on a narrow screen), and on the desktop from the zip with the full panel layout.
  - Why: the review right after stop is the moment the person still remembers what each mark was for.
- **One kind of mark.** No new kind: the existing reference-point marking during recording stays the one mark.
  - Its UX may improve: it marks where the phone is, not where the person looks. It may also store the view direction, and the review can show both.
  - Labels are added in the review.
- **A separate dense capture mode.** 3D capture is a mode chosen before start: dense frames (at least 3 per second), coverage hints, short paths. The review hands the result to the desktop splat trainer.
  - Why: normal recordings stay small.
- **No pin-editor proof page.** The standalone page planned as a second consumer of the kit's editing API is dropped.
  - Why: the review is a real second consumer of the view, the docks and the walk; a type-level consumer test keeps the editing API stable meanwhile.
  - The case against, kept in view: the review's first version moves nothing in 3D, so the editing blocks have no second consumer in a page until the review moves marks.
- **Labels editable without undo at first.** Each label edit is written at once, and editing the label again is the way back. The history step stays where it is in the kit's extraction line: its slice is now 6,679 lines and its oracle is the slow part.
  - Reverses if the review's first version also deletes photos or moves marks: those need undo, and the history step then comes first.
- **A phone probe on two Android phones comes first** (B0). It runs from a branch preview, and its copy-log output is recorded in a dated findings doc. It measures the AR context release, the globe after AR and the time to replay from the browser copy, and sets the phone defaults of section 8.
- **One open path:** the review always replays from the browser copy.
  - Reverses if B0 measures more than about 3 s median on the slower phone: the first open after stop then uses the live store, with a contract test that both open paths give the same review.

## 3. The problem in the code

- **Today almost every block the review needs lives in the Tour Viewer's private `src/`,** with tour names, tour state or tour types. A second app could only import another app's `src/`, which the package boundary and the dependency rules forbid, or copy it.
  - **Docking:** `src/editor/editor-shell/dock-*.ts`, `phone-sheet.ts` and `phone-keyboard.ts`, about 2,780 production lines.
    - The panel list is fixed: `dock-layout.ts` holds `DOCK_PANELS` and `BOTTOM_PANEL_IDS`.
    - The host names the tour's panels and elements: `VIEW_PARTS`, `SidePanel = "list" | "details"`, the long-text writer's width classes, and a bottom group found through `"problems"`.
    - Two layers:
      - Static: `editor-shell.ts:154-163` imports `dock-layout.ts`, `phone-keyboard.ts` and `phone-sheet.ts` statically, and `long-text/long-text-dock.ts:14` imports `phone-sheet.ts`. The phone sheets are the fallback when the docking fails to load.
      - Behind `import()`: only `dock-host.ts` and its helpers, through `edit-main.ts:5656`.
    - `dock-host.ts` (1,478 lines) has no unit test; only `editor3d-docking.spec.js` and `editor3d-phone.spec.js` hold it.
  - **The globe composition:** `openGlobeEditor` in `src/editor3d/editor3d-globe.ts` (1,985 lines) is one function.
    - It mounts the view, relief, city, air, the tour's stations, the approach, the recorded walk's driver (`:768-905`) and the editing.
    - It imports the tour document, the editor's view slice, the editor model and the tour origin.
  - **Terrain and city:** `editor3d-terrain.ts` (226 lines) and `editor3d-globe-city.ts` (417) are generic, except for one import of the editor's link switch (`GLOBE_SWITCH`). The kit's extraction line files them as tour-specific all the same.
  - **The recorded walk:** six files in the Tour Viewer.
    - The files: `capture-geo-join.ts` (675 lines), `debug-captures.ts` (180, typed over `TourSession`), `editor/debug-capture-layer.ts` (209), `editor/debug-thumbs.ts` (58), `editor/debug-layer-slice.ts` (141) and `editor3d/globe-debug-layer.ts` (448).
    - Its per-frame driver sits inside `openGlobeEditor`: a capture's world point after the geoid's undulation, the redraw on a new capture set, the thumbnail copy with its retry, and the one-time flight to a scan.
    - A dependency-cruiser rule keeps the join to the editor.
  - **The look:** `editor-shell.css` (5,713 lines, with its own `--s-*` token set) and `editor.css` (919 lines). By rule the kit ships no CSS, so two apps would hold two copies.
- **Where photo placement declines today.**
  - The join refuses a recording whose odometry frame changed (`capture-geo-join.ts` `preflightCaptureJoin`, over the framework's `state/segmenting-actions.ts`). Three cases:
    - a tracking restart;
    - the core library's loop-closure action;
    - a relocalization.
  - In practice:
    - A relocalization is corrected, not refused: the editor's caller sets `correctsRelocalization`.
    - No app wires the live loop-closure handler. It is exported but unused (`AppFramework/src/core/index.ts:47-51`).
    - The Recorder dispatches only `odometryTrackingRestarted` (`RecorderApp/src/main.ts:1498`).
  - So a walked loop around a building is not declined today. Only a walk with a tracking restart is, and how often that happens is not known.
- **No time rule covers every recorded action.** The framework's rule gives frame captures, depth samples and QR detections no time, so a timeline has nothing to stand on.
  - It conflicts with the recording-format plan: its frozen legacy table reproduces today's pacing exactly, and so gives frame captures no time.
  - A timeline needs the frame captures' recorded `capturedAt`, in old recordings too.
- **The enforced rules are per app.**
  - The licence and NOTICE duties of bundled code are Tour Viewer tests: `src/app-bundle.test.ts` and `src/test-support/bundled-packages.ts`. So is the guard that keeps heavy code off a page's first load.
  - The Recorder has no `NOTICE` and no `third-party-licenses/` folder today, yet it bundles three, Leaflet, zip.js, Redux, `@sentry/browser` and `h3-js`. This is a defect in its own right; no gate could catch it, because the check exists in one app only.
  - The globe imagery's dev route is Tour Viewer code (`src/dev-server/globe-assets-route.ts`).
- **The phone after an AR session is unmeasured.**
  - No code releases the AR renderer's WebGL context: `ar/webxr-session.ts:571` calls only `renderer.dispose()`, in a test-only reset.
  - A globe mounted after a recording would therefore share the GPU with the AR context.
- **Stop order:**
  - At stop, the browser copy (OPFS) is complete and listed for recovery.
  - After the zip is written and its size verified, the copy is deleted and the file handle forgotten (`recording/pending-export-marks.ts` `recordingWrittenToFile`).
  - So a reloaded page has nothing to reopen a review from.

## 4. The target structure

### Packages and entries

- **`gps-plus-slam-app-framework`** (published). New deep subpaths only, kept out of the `state` and `storage` barrels, each a `tsdown` entry:
  - `storage/recording-source`: the recording-source interface and its zip adapter.
  - `storage/recording-entries`: `recordingFolderOf` and `recordingFoldersOf`, moved from the Tour Viewer's `tour-read-set.ts`, and listed in the recording-format sidecar's list of format rules.
  - `state/capture-geo-join`: moved; its decline reason names a tracking restart and its time.
  - `state/recorded-captures`: was `debug-captures.ts`; typed over the source interface.
  - `state/recorded-walk-slice`: was `debug-layer-slice.ts`; its `source` becomes the app's string.
  - `storage/recorded-action`, from the recording-format plan:
    - its frozen table reads the frame capture's `capturedAt`, folded in before that module is built;
    - this plan adds `recordedTimesOf`.
  - `ar/` gains the release of the AR renderer's WebGL context (B0).
- **`gps-plus-slam-editor-kit`** (private, TypeScript source, no build).
  - The import test's `ENTRIES` lists `touch`, `chrome`, `scene`, `globe` today; only `src/chrome/` exists. `dock` is added between `chrome` and `scene`. Each entry imports only from the entries before it.
  - `./chrome` (DOM only, loaded statically) gains:
    - the generic dock layout rules (`docksAt`, the phone layout, the keyboard rule, the width steps);
    - the phone sheets (`phone-sheet`);
    - the on-screen keyboard watch (`phone-keyboard`).
  - `./dock` (new): the dock host and its rail, strip, move and save modules, with dockview.
    - Only `src/dock/` may name `dockview` or `dockview-core`.
    - Loaded by `import()` only.
  - `./scene` (new, partial): three, no globe. It holds:
    - the view parts (`createViewRenderer`, `viewFailure`, `fillCredits`);
    - the frame clock with its pause while hidden;
    - the input routing table (`globe-gestures.ts`);
    - the billboard.
  - `./globe` (new): the only entry that may name `gps-plus-slam-globe`, `3d-tiles-renderer` or `osm-h3`. It holds:
    - terrain, the city mount, the globe layer and the point root;
    - the look rules and the credits;
    - the recorded-walk layer, its thumbnail controller and its sync helper;
    - the view mount.
  - `./studio.css` (new): the editor look's tokens, and the rules for the classes and data attributes that kit modules and the docking library set. Nothing else.
  - `package.json` `"sideEffects": ["*.css"]`, so a bundler keeps the kit's CSS imports.
- **`gps-plus-slam-globe`** (private): `dev-server/globe-assets-route.ts`, moved from the Tour Viewer in B7b. Both apps' Vite configs import it by relative path, as they already import the framework's `scripts/*.mjs`.
- **Root `scripts/app-bundle/`:**
  - It holds the bundle-audit helper, moved from the Tour Viewer's `src/test-support/bundled-packages.ts` and from the build and module-graph readers of `app-bundle.test.ts`.
  - A root repo-config test checks that every app the site build deploys has three things: a `NOTICE`, a `public/third-party-licenses/` folder, and a bundle test that uses the helper.
  - Apps that lack them today are named in a list that may only shrink.
- **Tour Viewer:** the first consumer. It passes today's values (panels, switch values, words). About 6,900 production lines and their tests leave it.
- **Recorder:** the second consumer. It gains:
  - `NOTICE` and licence files;
  - a city-worker entry (about 70 lines, with its own user agent);
  - the new stop order;
  - the review screen (section 7).

### New public APIs, with their error modes

- **Recording source** (framework, `storage/recording-source`). It matches what the join reads today through `TourSession` (`tour-session.ts:204-215`).

  ```ts
  /** What the walk chain reads of one recording, wherever it is stored. */
  export interface RecordingSource {
    /** session.json, parsed; null when absent or corrupt (the join then
     *  declines; a tour still works). Rejects only on a read error. */
    loadSessionMeta(): Promise<{ readonly odomCoordVersion?: unknown } | null>;
    /** The persisted actions in file order, depth samples unpacked; null
     *  when there is no readable action stream (a hand-built zip is
     *  normal, not an error). Rejects only on a read error. */
    loadRecordingActions(): Promise<readonly RecordedAction[] | null>;
    readonly entries: readonly {
      readonly filename: string;
      readonly isImage: boolean;
    }[];
    /** One entry's bytes, read by range. Rejects with
     *  RecordingEntryMissingError for a name not in `entries`. */
    loadEntry(name: string): Promise<Blob>;
  }
  /** Over the framework's `ZipSource` (a Uint8Array or a zip.js Reader),
   *  opened with `toZipReader`, so a large zip is never read whole. Picks
   *  the first recording folder (recordingFolderOf) unless `folder` names
   *  one. */
  export function createZipRecordingSource(
    source: ZipSource,
    options?: { readonly folder?: string },
  ): Promise<RecordingSource>;
  ```

  - The Tour Viewer's tour session satisfies the interface structurally.
  - The Recorder writes its own OPFS-folder adapter, about 60 to 100 lines over its scenario storage.

- **Placed captures** (framework, `state/recorded-captures`):

  ```ts
  export type RecordedCapturesRead =
    | { readonly kind: "placed"; readonly captures: readonly RecordedCapture[] }
    | { readonly kind: "declined"; readonly reason: string };
  export interface RecordedCapture {
    readonly image: string; // entry name, also the capture's id
    readonly geo: QrGeoPose; // alt: metres over the WGS84 ellipsoid
    readonly tMs: number | null; // from recordedTimesOf
  }
  /** Never throws for data problems: declines with a plain-words reason
   *  (an old coordinate era, no GPS, no mature alignment, "tracking
   *  restarted at m:ss", stopped). Rejects only when the source rejects. */
  export function placeRecordedCaptures(
    source: RecordingSource,
    options?: {
      shouldContinue?(): boolean;
      onChunk?(done: number, total: number): void;
    },
  ): Promise<RecordedCapturesRead>;
  ```

- **Times for every action** (framework, `storage/recorded-action`, added to the recording-format plan's module):

  ```ts
  /** One time per action, epoch ms, in dispatch order: the action's own
   *  time (recordedTimeOf) where it has one, else the last known time
   *  before it (leading actions take the first known time); never
   *  decreasing (a running maximum). All null when no action has a time.
   *  Same length as the input. Never throws. */
  export function recordedTimesOf(
    actions: readonly {
      readonly type: string;
      readonly payload?: unknown;
      readonly recordedAtMs?: unknown;
    }[],
  ): (number | null)[];
  ```

  - Depth samples stay untimed in old recordings, because their clock differs across recording ages.
  - QR detections stay untimed too, unless the corpus shows an epoch field.

- **Dock host** (kit, `./dock`; its layout rules in `./chrome`):

  ```ts
  export interface DockPanelSpec<Id extends string> {
    readonly id: Id;
    readonly title: string;
    readonly element: string | null; // null only for the centre panel
    readonly group: "centre" | "left" | "right" | "bottom";
    readonly icon: ShellIcon;
    readonly fold?: string;
  }
  export interface DockHostOptions<Id extends string> {
    readonly box: HTMLElement;
    readonly panels: readonly DockPanelSpec<Id>[];
    readonly viewParts: readonly string[]; // selectors that move with the centre panel
    readonly sides: readonly Id[]; // panels whose groups take the side widths
    readonly widthClasses?: (id: Id, widthPx: number) => readonly string[];
    readonly saveKey: string; // the app's prefix for kept layouts
    readonly storage?: Storage | null;
    readonly onChange: () => void;
  }
  export function createDockHost<Id extends string>(
    o: DockHostOptions<Id>,
  ): DockHost<Id>;
  ```

  - Throws `RangeError`, before touching the DOM, for any of:
    - no centre panel, or more than one;
    - a duplicate id;
    - a side that names no panel;
    - an empty `saveKey`.
  - An `element` id missing from the page is handled as the characterisation shows the current host doing it.
  - A kept layout that names panels the spec lacks is dropped silently, and the default layout is used.
  - A failed `import()` of `./dock` leaves the app on `./chrome`'s phone sheets, as today.

- **Globe view mount** (kit, `./globe`):

  ```ts
  export interface GlobeViewMountOptions {
    readonly container: HTMLElement;
    readonly at: { readonly lat: number; readonly lng: number } | null; // null: whole Earth
    readonly quality: GlobeQuality;
    readonly osm: OsmOverlayOptions; // the former switch values
    readonly city: null | {
      createWorker(): Worker;
      loadCityThree(): Promise<unknown>;
    };
    readonly undulationAt: (lat: number, lng: number) => number; // the app's geoid
    readonly seams?: {
      gestureBusy?(): boolean;
      frameChanged?(): void;
      update?(nowMs: number): void;
      driveCamera?(nowMs: number): boolean;
    };
  }
  export interface MountedGlobeView {
    readonly view: GlobeView;
    readonly root: GlobePointRoot; // ellipsoid and frame-from-ECEF for content
    flyTo(
      place: GeoPoint,
      o?: { readonly altitudeM?: number },
    ): Promise<"arrived" | "taken" | "disposed">;
    zoomStep(direction: 1 | -1): void;
    groundAt(lat: number, lng: number): number | null;
    pickGround(clientX: number, clientY: number): GeoPoint | null;
    stats(): GlobeViewStats;
    dispose(): void; // idempotent; afterwards every method is a no-op
  }
  export function mountGlobeView(
    o: GlobeViewMountOptions,
  ): Promise<MountedGlobeView>;
  ```

  - Rejects with `GlobeViewError`, of kind `no-webgl`, `context-lost` or `assets-missing`, with the words from the view parts' `viewFailure`. Everything already made is disposed first.
  - An `at` out of range is a `RangeError`.
  - A city whose worker cannot be made is held off for the view's life, as today.

- **Recorded walk** (kit, `./globe`). The API works in times, not counts.

  ```ts
  /** A capture as placed: degrees, and metres over the WGS84 ellipsoid
   *  (the join's datum). */
  export interface WalkPlace {
    readonly id: string;
    readonly lat: number;
    readonly lon: number;
    readonly alt: number;
    readonly tMs: number | null;
  }
  export interface WalkPathPoint {
    readonly lat: number;
    readonly lon: number;
    readonly alt: number;
    readonly tMs: number | null;
  }
  export interface RecordedWalkLayer {
    setPath(points: readonly WalkPathPoint[]): void; // invalid points dropped
    setPlaces(places: readonly WalkPlace[]): void; // invalid or duplicate ids dropped
    thumb(id: string, picture: ImageBitmap | HTMLImageElement): boolean; // false: retry later
    setSelected(id: string | null): void; // unknown id: nothing selected
    setVisibleUntil(tMs: number): void; // shows what has tMs <= t; a null tMs always shows
    pick(ndcX: number, ndcY: number, camera: THREE.Camera): string | null;
    dispose(): void;
  }
  /** The per-frame driver: reads the walk state, turns each place into a
   *  world point (the height drawn is alt less the app's undulation, as
   *  stations are drawn), redraws on a new set, copies thumbnails with
   *  bounded retries, and asks the view to frame the walk once, unless the
   *  person has moved the camera. */
  export function createRecordedWalkSync(o: {
    readonly layer: RecordedWalkLayer;
    readonly root: GlobePointRoot;
    readonly undulationAt: (lat: number, lng: number) => number;
    readonly read: () => RecordedWalkState | undefined;
    readonly thumbs?: ThumbTable;
    readonly frameOnce?: (points: readonly THREE.Vector3[]) => void;
  }): { frame(nowMs: number): void; userMovedView(): void; dispose(): void };
  ```

  - Draw objects: one instanced mesh, one line and one selection mark, for a walk of any length.
  - The time cut is one value in the app's store. Every layer reads it: the walk, the marks and the 2D map.

- **Walk slice** (framework, `state/recorded-walk-slice`):
  - State: `shown`, `source: string | null`, `places`, `status`.
  - Actions: `started`, `drawn`, `shownChanged`, `statusSaid`, `cleared`.
  - Today's validation is kept (`debugPlacesOf`, renamed). The words are the app's.

### The rules that hold it

- **The kit's import test:**
  - gains `dock`;
  - only `src/dock/` names the docking library;
  - only `src/globe/` names the globe, the tiles renderer or Osm.
- **No library imports the kit:** a repo-config case checks that no library package (framework, Globe, Osm) imports it.
- **The framework's folder-layer guard** (M1 of the runtime core layering plan) covers the new modules.
- **The Tour Viewer's cruiser rule on the join** moves to the framework subpaths.
- **The served-by map** (`scripts/test-changed/select.mjs` `SERVED_BY`) maps one consumer per package today. It becomes a list per package with the review's first pull request, when the Recorder starts importing the kit. That touches about 5 files and 40 to 80 lines: `select.mjs`, its test, its sidecar, and the CI mapping if it mirrors the map.

## 5. Milestones

Each milestone is one pull request.

- A move is a `git mv`, in a commit whose only other change is import lines. The generalisation is the next commit.
- Each moved file is formatted for its new package first, in its old place.
- Every file count includes sidecars and tests.

### B0: the phone probe, with the AR context release

- **Changes:**
  - The framework's `ar/` gains the release of the AR renderer at session end: dispose, then `forceContextLoss`, and the session getters return null.
  - A later `initAR` makes a new renderer.
  - A dev-only Tour Viewer page (`probe-globe-after-ar.html`, a dev-server input only, not deployed). It runs the sequence below and shows a copy-log button, with the city on and off:
    1. runs an AR session;
    2. ends it and releases the context;
    3. mounts the globe editor with an example recording added as debug data;
    4. runs a packaging job of the same size in the background (a zip of as many frames as a 10-minute walk);
    5. reports frame-time p50 and p95, memory where the browser reports it, and the replay time of the recording.
- **Test first:**
  - "After the session ends with the release, the renderer's context is lost and a second session starts with a new renderer" fails today, because nothing calls `forceContextLoss`.
  - The probe's readout is pure (sample list in, readout text out) and is unit-tested.
- **Acceptance:**
  - The release is green in the Recorder's AR-fake e2e (enter, stop, enter again).
  - The probe runs on two Android phones. Its copy-log results are recorded in a dated findings doc, and they set the phone defaults of section 8.
- **Size:** about 10 to 15 files; about 300 to 450 lines.
- **Risk:**
  - The release is low risk, but it is a published behaviour change: an outside app that kept using the renderer after the session ended would now get a lost context. The CHANGELOG names it.
  - The probe itself carries none: it is dev-only.
- **Order:** before B7a; in parallel with B1 to B4. B5 and B6 do not wait for it.

### B1: shared bundle checks, and the Recorder's licence notices

- **Changes:**
  - `scripts/app-bundle/` with sidecars; the Tour Viewer's bundle test uses it, with its cases unchanged.
  - A Recorder bundle test: its pages, the licences, and what the recording page loads before an `import()`.
  - The Recorder's `NOTICE` and `public/third-party-licenses/`. Among others they cover three, Leaflet, zip.js, the Redux packages, `@sentry/browser` and `h3-js`, derived from the build rather than written by hand.
  - The root repo-config test, with its shrinking list of apps without notices.
- **Test first:**
  - "The Recorder ships a licence file and a NOTICE line for every third-party package its build bundles" fails today.
  - "The Recorder's recording page loads no module of the Globe package, the tiles renderer or the kit's dock, scene or globe entries before an `import()`" passes today. It is shown red once with a planted import that is actually used.
- **Acceptance:**
  - The Tour Viewer's bundle cases are green and unchanged.
  - The Recorder's build output carries the licences.
  - Every other app without notices is named and filed as a follow-up.
  - `check:deadcode` is clean.
- **Size:** about 30 to 40 files (about 17 of them licence texts); about +450 / -300 lines.
- **Risk:** low. The site output gains files only.

### B2: the recorded-walk chain into the framework

- **Changes:**
  - The modules and subpaths of section 4, with sidecars, unit and property tests, tsdown entries, CHANGELOG and README.
  - The Tour Viewer's debug layer imports them, and its cruiser rule moves to the subpaths.
- **Test first:**
  - Characterisation before any move. A test first lists which example recordings pass the join's preflight; this cannot be learned outside a test.
  - The default goldens cover the two smallest recordings that pass, under a 5 s budget. The candidates by size are `2026-06-16_11-18-16utc.zip` (3.6 MB) and `2026-06-16_11-43-17utc.zip` (8.6 MB). If neither passes, the next smallest that do are used. If none passes, a hand-built current-era recording made by the framework's zip round-trip helpers is used.
  - The full corpus runs opt-in, behind an environment switch.
  - Each golden is the placed captures as the Tour Viewer places them today: their count, and a digest of entry names and positions rounded to a centimetre.
  - After the move, the same goldens come through `createZipRecordingSource`. They fail before, because the module is missing.
  - A property test: any place list through the slice keeps exactly its valid places, the first of each id.
- **Acceptance:**
  - The goldens are equal.
  - The layer guard is green, with no new known violation.
  - The Tour Viewer's debug layer is unchanged (its unit tests and the globe e2e).
  - The subpaths resolve against the built dist.
- **Size:** about 35 to 45 files; about 1,050 production lines moved, about 200 to 300 new.
- **Risk:** medium-low.
  - The join imports two modules that the layering plan's M4 moves. Whichever lands second rewires them, once, within the framework.

### B3: count tracking restarts, and name them in plain words

- **Changes:**
  - A corpus test reports, for each example recording, whether it holds a tracking restart, and at what time into the walk.
  - The join's decline reason names a restart and its time: "tracking restarted at 4:12; photos cannot be placed on the map".
  - The relocalization and loop-closure wording leaves the generic reason, since those cases are not declined in practice.
  - The review will show that sentence and list the photos by time instead.
- **Test first:** "a recording with a tracking restart declines with the restart's time in its reason" fails today, because the reason is the generic sentence.
- **Acceptance:**
  - The count is written in the pull request.
  - Placement per segment stays deferred until the count, or the field recordings of the measuring test, show restarts often enough to matter. Threshold: a restart in at least 2 of the 8 example recordings, or in any field recording of the measuring test.
- **Size:** about 5 to 8 files; about 80 to 150 lines.
- **Risk:** low.
- **Deferred, if it is ever taken: placement per segment.**
  - Each capture is placed by the first mature alignment after it within its own segment.
  - Its oracle: the same recording, split at the same point with no frame move, each segment aligned on its own pairs. Inserting a restart and moving the odometry after it by a known rigid transform must give the same places within a tolerance. The tolerance comes from comparing those two runs; the replay spread of the unmodified join is about 0 and is no measure.
  - It opens with a spike of how the core library's state handles a restart in replay.
  - About 10 to 15 files and 300 to 600 lines. Unsized until that spike.

### B4: a time for every recorded action (the recording-format plan's M4, taken in)

- **Before this milestone:** the frame capture's `capturedAt` is folded into the recording-format plan's M1 frozen table before M1 is built, so its legacy-equality oracle is written with that case from the start and never edited later.
  - M1 then lengthens old recordings' replays around frame captures. Today an untimed capture between two timed actions erases the wait between them.
  - M1's acceptance therefore adds:
    - the share of frame captures with a usable `capturedAt` in the corpus;
    - the median skew between a capture's time and the GPS fix before it;
    - the PhysicsDemo's `playwright-tests/replay-flow.spec.js` (speed 4, waiting up to 90 s for the collider), measured before and after. If it no longer fits, the pull request names the choice made.
- **Changes:**
  - The engine waits, before each timed action, the recorded time since the last timed action.
  - `recordedTimesOf` is added.
- **Test first:**
  - The recording-format plan's own hypothesis: a stream of timed actions with untimed ones between them replays at speed 1 in its recorded length, within 2 percent. Swept over 1 to 60 actions a second and timer overshoots of 0 to 4 ms. It fails today.
  - Properties: `recordedTimesOf` keeps the input's length, never decreases, and equals `recordedTimeOf` wherever an action has a time.
- **Acceptance:**
  - The PhysicsDemo replay e2e and the Recorder's replay e2e are green; their durations before and after are written in the pull request.
  - If the median skew from M1 typically exceeds 1 s, the running maximum would hide real order, and this milestone stops for a decision.
- **Size:** about 8 to 10 files; about 150 to 200 lines plus tests.
- **Risk:** medium and visible. Old recordings replay at their real length, which is what the recording-format plan's M4 brings anyway.

### B5: the dock host into the kit

- **Changes:**
  - Static half, into `./chrome`:
    - the generic layout rules out of `dock-layout.ts`;
    - `phone-sheet.ts` and `phone-keyboard.ts`.
    - The Tour Viewer keeps its panel list in its own small module, and `editor-shell.ts` and `long-text-dock.ts` import the kit statically, as before.
  - Lazy half, into `./dock`:
    - `dock-host`, `dock-rail`, `dock-strip`, `dock-move` and `dock-save`;
    - `dockview` and `dockview-core`, pinned exactly.
  - Second commit: the options of section 4. The Tour Viewer passes today's panels, parts, sides, width classes and key.
  - The kit's `package.json` takes `"sideEffects": ["*.css"]`, so that dockview's stylesheet import is not shaken out.
  - The kit README's "no CSS" rule gets a first exception: a library's own stylesheet that the library needs (rewritten whole in B6).
  - The production-dependency exception for the docking library widens from the Tour Viewer's editor to the kit's dock entry (section 2).
- **Test first:**
  - A first commit checks whether the docking library runs in jsdom, with `ResizeObserver` stubbed.
  - If it does: outcome characterisation on today's host, kept as goldens and unchanged across the move:
    - which panel sits in which group;
    - the serialised layout (`toJSON`) of the default, the phone layout and a kept layout read back;
    - which groups are folded after a fold and after a turn of the phone.
  - If it does not, the same outcomes are asserted inside the existing docking e2e, by reading the layout from the page.
  - Then: "a host given three panels that name nothing of a tour places exactly those panels, folds them and keeps the layout under its own key". It fails before, because the host hard-codes its panels.
  - Then the `RangeError` cases.
  - A bundle assertion: the built Tour Viewer still carries the docking library's stylesheet.
- **Acceptance:**
  - The goldens are unchanged.
  - `editor3d-docking.spec.js` and `editor3d-phone.spec.js` are green at 390 x 844, 844 x 390 and 1440 x 900.
  - The bundle guard shows `./dock` only behind an `import()`, and `./chrome` statically.
  - knip is clean.
- **Size:** about 50 to 60 files; about 2,780 lines moved, about 150 to 300 new.
- **Risk:** medium.
  - The host had no unit test before.
  - The split between the static and lazy halves must keep the phone sheets' fallback working when the docking fails to load. A case in the phone e2e blocks the dock chunk and asserts the sheets.

### B6: the shared look

- **Changes:**
  - Into the kit's `src/look/studio.css`, exported as `./studio.css`: the `--s-*` tokens, and the rules whose selectors name only classes or data attributes set by kit modules (the menus, status lines, phone sheets, dock host, rails, strips) or by the docking library.
  - The Tour Viewer's bars, tree, inspector, stories and stations stay in its own sheets.
  - By the section comments, an estimated 500 to 900 lines; the contract test decides the exact set.
  - The kit README's CSS rule is rewritten: "The kit ships one stylesheet, `./studio.css`, holding the tokens and the rules for what kit modules and the docking library set. An app styles everything else; a rule for an app's own class never enters it."
  - The kit gains a `lint:css` stage.
- **Test first:**
  - "No selector is defined in both the kit's sheet and the Tour Viewer's sheets."
  - "Every class or data attribute the kit's sheet styles is set by a kit module or by the docking library."
  - Both fail before, because the sheet is missing.
  - A screenshot set of the editor is taken before the move (map page, 3D view with both docks, File menu open, at the three viewports).
- **Acceptance:**
  - The screenshots are identical, or each difference is fixed or named.
  - A Recorder test-support fixture with Tailwind's base styles shows a docked panel with the same metrics.
  - The bundle assertion holds that `./studio.css` reaches the built CSS.
- **Size:** about 15 to 25 files.
- **Risk:** medium. The cascade order changes, and the screenshots are the check.

### B7a: the globe's leaf blocks into the kit

- **Changes:**
  - It opens with a type-check spike: the Globe's TypeScript source and Osm's built types under the kit's compiler flags (`erasableSyntaxOnly` among them). The pass criterion is declared before the run; if it fails, the reason is written down and the resolution chosen, as the kit's first spike did.
  - Renames into `./scene`: the view parts, the frame clock, the input routing.
  - Renames into `./globe`: terrain, the city mount, the globe layer, the point root, the look rules, the credits.
  - The terrain's switch values become options.
  - The kit gains the framework, Globe, Osm and three dependencies.
  - The lazy guards, the editor-only scan and the cruiser rule are extended to the new entries, each shown red by a planted import.
- **Test first:**
  - "A terrain made with options and no link switch draws the OSM overlay with the given gain" fails before.
  - The moved tests pass unchanged.
  - The kit import test fails on a planted Osm import outside `src/globe/`.
- **Acceptance:**
  - The globe e2e is green at one worker.
  - The Tour Viewer's bundle shows `./scene` and `./globe` only behind `import()`.
  - The relative-path mocks in `editor3d-globe.test.ts` follow the modules, and each mocked factory is asserted called.
- **Size:** about 45 to 55 files; about 1,570 lines moved, about 100 new.
- **Risk:** low-medium.

### B8: the recorded walk (after B2 and B7a, before B7b)

- **Changes:**
  - Into `./globe`, renamed "recorded walk":
    - the layer;
    - the thumbnail controller, whose words become the app's;
    - the thumbnail table;
    - the per-frame driver out of `openGlobeEditor` (`editor3d-globe.ts:768-905`) as `createRecordedWalkSync`: the world point with the undulation, the redraw on a new set, the thumbnail copy with its bounded retry, the one-time framing.
  - New: picking, the selected mark, the time cut, the timed path.
  - The billboard moves to `./scene` for the review's marks.
  - The Tour Viewer's debug layer and its globe mount call all of it, with today's words.
- **Test first:**
  - Characterisation of the driver on today's code: the redraw only on a new set, at most 5 tries for a picture with no size, one framing per set, none after the person has moved the view.
  - Then: "the layer picks the capture under a screen point and marks the selected one" fails before (no pick).
  - "`setVisibleUntil(t)` shows exactly the places and the path up to `t`."
  - "With 1,000 captures it holds at most one mesh, one line and one mark."
- **Acceptance:**
  - The characterisation is unchanged.
  - The debug layer's unit tests are unchanged in their expectations.
  - The globe e2e is green.
- **Size:** about 35 to 45 files; about 960 lines moved, about 150 to 250 new.
- **Risk:** medium. Instance picking on a moving ECEF frame is held by a test that moves the frame.

### B7b: the globe view mount

- **Changes:**
  - The view half of `openGlobeEditor` moves to `mountGlobeView`:
    - the canvas and the view with its seams;
    - the pixel ratio, the daylight clock and the light;
    - the terrain and relief mount, the city, the air and haze;
    - the globe layer and point root, the credits, the frame clock;
    - the zoom and fly-to verbs, the ground pick, the stats, dispose.
  - What stays in the Tour Viewer and attaches through the seams: the stations layer, uploads, approach, lens hold, geoid loading, and the editing.
  - The `/globe-assets/` dev route moves into the Globe package.
- **Test first:**
  - Characterisation on today's code: the order of mounts, and a complete dispose (context lost, workers ended, listeners removed).
  - "A consumer with no tour mounts the view at a place with relief, map and city, flies to it, and frees everything on dispose" fails before, because the API is missing.
  - `editor3d-globe.test.ts` keeps its expectations.
- **Acceptance:**
  - The globe and approach specs are green.
  - Side-by-side screenshots of the globe view at the three viewports, with a station selected.
  - The mount's measured size is written into this plan.
- **Size:** about 20 to 30 files; about 400 to 800 lines moved (an estimate; smaller after B8 took the walk driver), about 150 to 250 new.
- **Risk:** high.
  - One function is split by hand, and its frame seams are shared with the editing that attaches later.
  - Mitigation: the characterisation, and seams designed together with that later editing step.

### B9: the stop order

- **Changes:**
  - **Keeping the copy:**
    - After a verified write, the recording stays listed as "written, kept for review", and its browser copy and file handle are kept.
    - The copy is released only when the review is left (including by starting the next recording) or when the recording is deleted.
    - Closing or reloading the page is not leaving.
  - **The "review open" mark:** a reload returns to the review. Until the review exists, it returns to the recovery sheet, listing the recording as kept.
  - **A reload during packaging:** the page reopens and resumes the zip from the browser copy, through the existing completion path. If the picked file's write permission needs a tap again after the reload, the status line asks for it.
  - **Where edits are written:**
    - Edits made in the review (label edits first) are written as actions appended to the recording's own stream in the browser copy, then appended to the picked zip with the framework's zip append.
    - Reason: one stream, and a replay reproduces the labels with no second reader.
    - Consequence: the end-marker matcher (`isBareEndSessionMarker`) and the loader accept actions after the end marker.
    - Rejected alternative: rewriting the `refPoints/` entries, a second store of the same data.
  - **The release proof:** the picked zip's last action entry equals the browser copy's last action file byte for byte, and its count of action entries matches. Because edits are actions, this covers every label edit.
- **Test first:**
  - "After a verified write, the browser copy and its entry remain, marked kept; a reload lists it to reopen" fails today.
  - "A reload during packaging resumes the zip and marks it written" fails today: it lists the recording as unfinished.
  - "An action appended after the end marker reaches the zip, and the copy is not released until the zip's last action equals the copy's" fails today.
  - "An unverified write never releases" stays green.
- **Acceptance:**
  - The Recorder's export e2e is green, with a reload case added.
  - The README's recovery section is rewritten.
- **Size:** about 20 to 30 files; about 200 to 350 lines plus tests.
- **Risk:** medium. This is storage the user cannot see. The rule that nothing is deleted before a verified write stays pinned by its existing tests.

## 6. Reconciliation with the other plans

### Per plan

- **[Framework runtime core layering](../../GpsPlusSlamJs_AppFramework/docs/2026-12-05-2107-framework-runtime-core-layering-plan.md):**
  - Absorbed: nothing.
  - Depends on: M1, so that the guard sees the new framework modules.
  - Changed: M4's consumer list gains the moved join if B2 lands first (one file, its two imports). B0 adds one function to `ar/`, which the layer map allows.
  - Independent: M2, M3, M5, M6. The review does not use the replay scene, which reaches the live AR session.
- **[Recording format and its time](../../GpsPlusSlamJs_AppFramework/docs/2026-12-05-2107-recording-format-owner-plan.md):**
  - Absorbed: M4, as B4, with `recordedTimesOf`. M4's question is taken as yes: the timeline needs the same "last known time" rule.
  - Depends on: M1 and M2.
  - Changed: M1's frozen table includes the frame capture's `capturedAt` before M1 is built. M1 then changes old recordings' pacing around frame captures and carries the corpus share, skew and e2e-duration items in its acceptance. M3's end-marker rule meets B9's appended edits: both widen the same matcher, and the second to land merges with the first.
  - Independent: M3 itself, which makes the timeline exact for new recordings but is not waited for. Its open question on the era migration does not block this plan: the walk chain keeps declining old coordinate eras.
- **[Site origin and the printed-QR route](../../GpsPlusSlamJs_AppFramework/docs/2026-12-05-2107-site-origin-and-qr-route-plan.md):**
  - Absorbed, depended on or changed: nothing.
  - Independent: all of it. Its M3 fixes the Recorder's QR level fetch on branch previews.
- **[Design system labs, public imports](../../GpsPlusSlamJs_DesignSystem/docs/2026-12-05-2107-design-system-labs-public-imports-plan.md):**
  - Absorbed, depended on or changed: nothing.
  - Independent: all of it. The shared look lives in the kit, not the design system's leaf.
- **The editor kit's extraction line** (shell chrome, save group, history and draft space, editing blocks, touch blocks, editing on the globe):
  - Depends on: the shell chrome and the save group, both built.
  - Absorbed:
    - From the editing blocks: the view parts, the input routing, the billboard, and the creation of `./scene` with its guards.
    - From the editing on the globe: the globe layer, the point root, the look rules, and the view half of the generic mount.
    - From the list of modules that stay tour-specific: terrain and city.
  - Changed:
    - Editing on the globe becomes "attach the editing to a mounted view" through B7b's seams, so it is smaller.
    - The pin-editor proof page is dropped (section 2).
  - Independent: history and draft space (its slice is now 6,679 lines, about twice its size when that step was sized), the rest of the editing blocks, the touch blocks (which create `./touch`), and retiring the orbit editor.
- **Direction of the new edges:** this work adds only downward edges (Recorder to kit, kit to Globe, framework and Osm). The repo-config case "no library imports the kit" keeps them so.

### One ordering (merge order; a step waits only for what it names)

1. Layering M1.
2. Format M1, with the frame capture's time folded in.
3. Format M2.
4. B0, in parallel with 5 to 8. It must land before B7a.
5. B1.
6. B2 (after 1).
7. B4 (after 2 and 3). Then one framework release carrying format M1 and M2, B0's release, B2 and B4.
8. B3 (after 6 and 7).
9. Layering M2, then M4. M4 rewires the moved join once.
10. B5 (independent; may start any time). Then B6 (after B5).
11. B7a (after B0).
12. B8 (after B2 and B7a).
13. B7b (after B8).
14. B9 (independent; before the review).
15. The review screen (after B1, B2, B3, B4, B5, B6, B7b, B8 and B9). Its first pull request turns `SERVED_BY` into lists and adds the Recorder.

Any time, in their own order:

- Layering M3 and M5 (before the framework release with breaking changes); M6 at that release.
- Format M3.
- Site-origin M1 to M4.
- Labs M1 to M6.
- The kit line's history and draft space, editing blocks, touch blocks, then editing on the globe (after B7b).
- Placement per segment, only if B3's count justifies it.

Merge order matters for shared files: B5, B6, B7a, B8 and B7b all edit the kit's `package.json`, README, `knip.json`, the kit import test, and the Tour Viewer's shell or globe modules. They merge, never rebase; the expected conflicts are those files and the timing tables.

### Dropped

- A 2D-first review inside the Recorder.
- A second, display-only time rule.
- Building and verifying the zip before the review opens.
- A storage-space condition on keeping the browser copy.
- The Recorder-side frame adapter.
- A per-app copy of the walk slice.
- Moving the approach flight, or the bottom panel's tiles and performance panes.
- Placement per segment as a committed milestone (deferred behind a count).
- The pin-editor proof page.

## 7. What the Recorder's review screen then needs on top (a sketch)

- **Mounting:**
  - The review is mounted by `import()` in the same document, after the AR session ends and B0 has released its context.
  - A reload reopens a kept recording from the browser copy.
  - On the desktop, a zip goes through the framework's zip source.
- **The review's slice in the Recorder's store:**
  - Fields: the selected photo or mark, one time cut `cursorMs`, the open photo, the measure picks, the labels.
  - Every layer reads `cursorMs`: the walk, the marks and the 2D map. No block holds selection or time.
- **Panels:**
  - The 3D view: the globe mount, the recorded walk, marks as billboards.
  - Photos, Details (label, time, accuracy) and Trust: tracking restarts named in plain words with their time, gaps, GPS accuracy, the gap left after a loop.
  - A bottom Timeline: a slider over `recordedTimesOf`.
  - The 2D summary map, as one more panel.
- **Bars:**
  - A top bar of kit menu buttons: Share and Hand to the tour editor wait for the zip and say so; Export; Delete.
  - The packaging job's progress as the status line.
  - The bars' own few rules are the Recorder's.
- **Edits:** label edits are written as appended actions (B9), before they show.
- **The summary screen goes:**
  - `src/ui/session-summary.ts` (512 lines), its 3D path and its tests are removed.
  - The fused path and the computed tracks move into the review as path layers; the summary map's 2D shell stays as the 2D panel.
  - About 600 to 900 lines deleted; the review replaces the leave-confirmation the summary held.
- **Also new:**
  - the city worker entry;
  - the Recorder's notices for the tiles renderer and the docking library;
  - `SERVED_BY` lists;
  - a review e2e at 390 x 844 and 844 x 390;
  - the measuring tool beside the field test.
- **Size:** about 1,000 to 1,500 new production lines, less what the summary's removal frees. It rests on the blocks' APIs above.

## 8. What the estimates rest on, and when they reverse

- **The globe on a phone after an AR session:** unmeasured until B0.
  - Planning value: at least 20 fps median on a recent mid-range Android, with the medium quality tier, the relief's phone device class, and the AR context released.
  - Reverses if B0 shows p95 above 50 ms with the city on: the city is then off by default on phones. If p95 stays above 50 ms with the city off, the 2D map becomes the phone's default centre panel and the globe opens on request.
- **Opening from the browser copy:**
  - It rests on replaying a 10-minute walk in a few seconds, said for desktops only. B0 measures it on phones.
  - Reverses above about 3 s median on the slower phone (section 2, one open path).
- **The kept browser copy:**
  - About 300 frames per 10 minutes, an estimated 50 to 150 MB.
  - It is released when the next recording starts, so at most one is kept beyond the current recording.
- **Line counts:** `wc` at fea44afa0, except the estimates marked as such. The view mount's 400 to 800 lines and the shared sheet's 500 to 900 are estimates, measured in their milestones.

## 9. Open questions, with the recommended answer

1. **Where the shared look lives.** Recommended: the kit. Its selectors are the kit's and the docking library's, so they change together.
2. **Same document or a separate review page.** Recommended: same document, after the AR context is released (B0).
   - The background zip write needs the page.
   - The picked file's write permission may not survive a navigation on Android Chrome (untested).
3. **Pacing from the last timed action (the recording-format plan's M4).** Recommended: yes, as B4.
4. **Release timing.** Recommended: format M1 (with the frame-capture time), M2, B0's release, B2 and B4 in one framework release.
5. **When placement per segment is built.** Recommended: only when B3's count, or the field recordings, show restarts in at least 2 of 8 recordings.
6. **The home of the walk slice.** Recommended: the framework's `state/`.
7. **Apps other than the Recorder without licence notices.** Recommended: a shrinking list in the root guard, each a filed follow-up.

Later, after this plan: exports (GeoJSON, GPX, a report) with privacy trim defaults; the measuring tool's uncertainty display, after the field test; the device test for photos and voice notes during AR.

## 10. Size total

- Eleven pull requests: B0 to B9, with B7 in two.
- About 285 to 380 files.
- Moved: about 6,900 production lines of TypeScript and about 500 to 900 lines of CSS.
- New production code: about 1,700 lines.
- Tests: about one to two times the production lines.
- Not counted here:
  - deferred placement per segment: 300 to 600 lines, unsized until its spike;
  - the review screen: 1,000 to 1,500 lines new, about 600 to 900 removed with the summary;
  - the recording-format plan's added M1 items, about 3 to 4 files in that plan's count;
  - the `SERVED_BY` lists, about 5 files.

### Critical files for implementation

- `GpsPlusSlamJs_TourViewer/src/editor3d/editor3d-globe.ts`
- `GpsPlusSlamJs_TourViewer/src/editor/editor-shell/dock-host.ts`
- `GpsPlusSlamJs_TourViewer/src/capture-geo-join.ts`
- `GpsPlusSlamJs_AppFramework/src/state/replay-engine.ts`, and the recording-format plan's `storage/recorded-action.ts`
- `GpsPlusSlamJs_RecorderApp/src/recording/pending-export-marks.ts`

## Related plans

Four plans that each remove one coupling between packages or folders, written together; this plan builds on them (section 6):

- [AppFramework runtime core: one direction between `ar/`, `state/`, `visualization/` and `composition/`](../../GpsPlusSlamJs_AppFramework/docs/2026-12-05-2107-framework-runtime-core-layering-plan.md)
- [Recording format: the action stream and its time](../../GpsPlusSlamJs_AppFramework/docs/2026-12-05-2107-recording-format-owner-plan.md)
- [Site origin and the printed-QR launch route: refactoring plan](../../GpsPlusSlamJs_AppFramework/docs/2026-12-05-2107-site-origin-and-qr-route-plan.md)
- [Design system labs: import other packages by name, and check every lab import](../../GpsPlusSlamJs_DesignSystem/docs/2026-12-05-2107-design-system-labs-public-imports-plan.md)

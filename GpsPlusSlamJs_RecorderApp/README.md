# GpsPlusSlamJs Recorder App (WebXR/Three.js)

A web app that records AR sessions together with GPS on an Android phone and replays them in 3D on a desktop. It is live at **<https://gps.csutil.com/recorder/>**.

AR tracking (ARCore) is precise over short distances, but it drifts and knows no latitude or longitude. GPS knows the place on Earth, but it is noisy and gives no precise orientation. The `gps-plus-slam-js` library continuously computes the transformation between the two. This app uses it live, through [`gps-plus-slam-app-framework`](../GpsPlusSlamJs_AppFramework/README.md), and writes everything the computation saw into one zip per recording.

The recorder is the **full** rung of the example ladder. If you are new to the framework, start with a smaller one:

- **trivial:** [`GpsPlusSlamJs_MinimalExample`](../GpsPlusSlamJs_MinimalExample/) (tap to place in one GPS + AR session, nothing saved)
- **starter:** [`GpsPlusSlamJs_AnchorStarter`](../GpsPlusSlamJs_AnchorStarter/) (a readable demo of a persistent GPS anchor)
- **full:** this app

## What a recording is good for

A recording holds AR poses, GPS readings, compass readings, camera images, depth samples and the reference points the user marked. The same zip serves several purposes:

- **3D reconstruction:** it contains a COLMAP model (`sparse/0/`, written by [`src/colmap/`](src/colmap/)) next to the images, for Gaussian splatting or photogrammetry.
- **Checking alignment quality:** reference points visited in several recordings show how well GPS and AR agree (see [Ground truth with reference points](#ground-truth-with-reference-points)).
- **Desktop replay:** debug a session and tune parameters without going outside for every test. The replay is deterministic, because it dispatches the recorded actions again.
- **Documenting a site:** geo-anchored photos, point clouds and reference markers.

Everything stays in files on the device: the app has no account, no login and no network sync. With `?surveyPoints=1` the app asks a state's land register for boundary points around you and so tells that server, to about 300 m, where you are (see [Survey points](#survey-points)). Heavy analysis such as parameter optimization runs on a desktop, not on the phone.

## Requirements

- **To record:** Chrome (or another Chromium-based browser) on an Android phone with ARCore, which provides WebXR `immersive-ar`. The save and folder pickers exist in Chrome for Android since version 132.
- **To replay:** any other browser, for example on a desktop. iOS browsers have no `immersive-ar`, so an iPhone can replay but not record.
- **To develop:** Node.js 26 or later (the `engines` field of every package) and pnpm 11. Node.js 25 and later no longer ship Corepack, so run `npm i -g corepack && corepack enable`, or install pnpm 11 directly.

## Getting started

```bash
cd GpsPlusSlamJs_RecorderApp
pnpm install
pnpm run dev    # builds the framework, then serves on port 5173, also on the local network
```

Open `http://localhost:5173`. On a desktop the app starts in [Replay Mode](#replay-mode); recordings to try are in [`GpsPlusSlamJs_ExampleRecordings`](../GpsPlusSlamJs_ExampleRecordings/). For the phone see [Testing on the phone](#testing-on-the-phone).

---

## Application State Machine

The app starts in SETUP. A device with WebXR AR takes the recording branch, every other device the replay branch.

```
                      +--> AR_READY --> RECORDING --> SUMMARY --+
                      |    (WebXR AR supported)                 |
SETUP ----------------+                                         |
  ^                   |                                         |
  |                   +--> REPLAY_SETUP --> REPLAYING           |
  |                        (no WebXR AR)    (pause / resume)    |
  |                                                             |
  +----------------- New recording, or browser Back ------------+
```

- **SETUP:** the user chooses the save location and the scenario and grants the permissions.
- **AR_READY:** the AR session runs and the camera image is visible; nothing is recorded yet.
- **RECORDING:** GPS and AR data are written to disk.
- **SUMMARY:** the recording has ended and its statistics are shown while the zip is packaged.
- **REPLAY_SETUP:** the page "Older recordings" of the start screen, where the user opens a folder and chooses a recording.
- **REPLAYING:** the recorded actions are dispatched in their original timing and drawn in 3D.

### Recording transitions

1. **SETUP to AR_READY**, by "Open AR". The start screen has one main button; it says "Open AR" once these conditions hold, and until then it is the step that is missing:
   - the check for incomplete zips has finished and no such zip waits for a decision (see [Incomplete Zips](#incomplete-zips-setup-state))
   - a save location is chosen
   - location, camera and AR are granted (see [Permission Flow](#permission-flow))

   If the AR session fails to start, the start screen stays with the reason and "Try again"; the chosen place for the file is kept.

2. **AR_READY to RECORDING**, by "Start Recording". The live store is reset for the new recording (there is one store for all recordings of a page), the GPS and orientation watches and the image and depth capture start, and `startSession` is dispatched.
3. **RECORDING to SUMMARY**, by "Stop". The sensors and captures stop, pending writes finish, `session.json` is written, the AR session ends, `endSession` is dispatched and the summary opens. The zip is then packaged in the background.
   - When Android ends the AR session itself (its back gesture), the recording is stopped and saved the same way. In AR_READY it leads back to setup.
   - Browser Back during a recording asks "Stop recording and go back?" first.
   - From Start until the zip is ready, closing the page shows the browser's warning.
4. **SUMMARY to SETUP**, by "New recording" or browser Back, without a reload. The folder opened for reading and the imported reference points are kept while the browser still permits access. The save location is cleared, because each recording gets its own zip file.
   - The user cannot leave while the zip is being packaged.
   - If packaging failed, or the zip never left the device, a dialog asks before leaving. The recording stays in the browser's storage and is offered again on the setup screen.
5. **SUMMARY to the 3D view and back**, by "Show recording in 3D", then "Back to the recording" or browser Back. The finished zip is replayed in a store of its own; the summary waits behind it and is unchanged.

### Replay transitions

6. **SETUP to REPLAY_SETUP**, by the row "Older recordings", on a phone with AR as on a computer. Where `isWebXRSupported()` returns `false`, opening a recordings folder is the main button, since recording is not possible there.
7. **REPLAY_SETUP to REPLAYING**, by "Replay" with the chosen recording's time. The zip is loaded into memory, while the button says so and nothing else can start, and played into a store that writes nothing (`NullStorageBackend`).

### UI Elements per State

| UI element              | SETUP                       | AR_READY                          | RECORDING              | SUMMARY |
| ----------------------- | --------------------------- | --------------------------------- | ---------------------- | ------- |
| Start screen            | visible                     | hidden                            | hidden                 | hidden  |
| AR camera view          | hidden                      | visible                           | visible                | hidden  |
| Start Recording         | hidden                      | visible                           | hidden                 | hidden  |
| Stop, pulsing indicator | hidden                      | hidden                            | visible                | hidden  |
| Mark Point              | hidden                      | hidden                            | visible                | hidden  |
| Measure                 | hidden                      | hidden                            | visible                | hidden  |
| Map buttons (+, -, map) | hidden                      | visible                           | visible                | hidden  |
| Summary panel           | hidden                      | hidden                            | hidden                 | visible |
| Status text             | covered by the start screen | "AR active - Tap Start to record" | "Recording: {session}" |         |

While recording, the status text shows "Waiting for GPS signal..." until the first fix, and after 30 s without one an error advises to move outdoors.

- While [measuring](#measuring), the shutter takes the place of Stop, Mark Point and the map buttons; "Exit measuring" brings them back.
- The status line also shows GPS accuracy (green below 10 m, yellow below 30 m, red above), AR tracking, sync, compass heading, QR status, frame count and tracking quality. Tapping it opens the log panel.
- `?debug=1` adds the developer panels to the HUD menu.
- `?for=splat` turns the recorder into a scan for a splat (see [Scan for a splat](#scan-for-a-splat-forsplat)).
- `?positions=exact` adds a line to the summary: the exact photo positions, calculated after the recording (see [Session Summary Panel](#session-summary-panel-summary-state)).
- `?surveyPoints=1` adds a note below the status while recording: the number of official boundary marks around you, their source, a warning and the state of the loading (see [Survey points](#survey-points)).

| UI element                 | REPLAY_SETUP                  | REPLAYING                           |
| -------------------------- | ----------------------------- | ----------------------------------- |
| Start screen               | visible                       | hidden                              |
| Recordings, map and choice | visible once a folder is open | hidden                              |
| 3D view                    | hidden                        | visible (Three.js without WebXR)    |
| Play / Pause / Resume      | hidden                        | visible                             |
| Speed presets              | hidden                        | visible (0.1x to 10x)               |
| Progress                   | hidden                        | visible ("Action 45/111")           |
| Camera mode                | hidden                        | visible ("Orbit" / "Free Fly")      |
| Map buttons, marker legend | hidden                        | visible                             |
| Status text                | covered by the start screen   | "Replaying: {file}", then its state |

### Scan for a splat (`?for=splat`)

The splat page opens the recorder with `?for=splat` for a person who wants a splat and nothing else. It is the same recorder, with the same permissions, capture and saving; only the surface and the options differ. Any other value of `for` gives the normal recorder.

- **Fixed options:** the defaults with the capture for Gaussian splatting (a photo every 250 ms at a third of the camera's size). The user's own settings are neither used nor changed, except the crash workaround for some phones, which is about the phone. All recordings go into the scenario "Splat scans".
- **While scanning** there is one button, **Done**, which ends the scan at once, the number of photos, and one line at a time:
  - "Move slowly and look at everything from several sides." for the first 12 s
  - "Hold still a moment." while tracking is lost
  - "A little slower." when the filters held all photos back for 2 s
- **In the room** only the reconstructed mesh is drawn, as lines. A spot's lines start pale, get clearer with photos from several sides, and turn green and thin once at least 8 photos saw it from directions far enough apart (a spread of 20 degrees). Standing still turns nothing green. New surface appears at most once a second. Nothing says that the scan as a whole is enough. The recording does not contain this count.
- **A phone without 3D sensing:** the scan ends by itself and says so, there and in the summary, because a splat needs depth.
- **Not there:** on the start screen the settings, the page "About", the scenario and the older recordings; while scanning the status rows, reference points, measuring and the map. The status line comes back for an error. The location is asked for and recorded, but not needed: without it, or without a GPS fix, the scan goes on, and a question left open in the setup is not asked again over the camera picture.
- **The page after the scan** has **Create splat** as its main button. It opens the splat page, which starts to make the splat of this scan by itself.
  - The copy for that page (see [Session Summary Panel](#session-summary-panel-summary-state)) is made at once, without being asked for. Until it is over the button says so.
  - When the zip is not proven whole in the file, Share is the main button first. Once it was shared, Create splat leads to the splat page, which asks for that file. The recording also stays in the browser.
  - When packing the zip failed, the main button is Retry packaging.
  - A scan that cannot become a splat says why. An older scan that waits for the splat page is kept.
  - Back from the splat page leads to where the scan began, not into the recorder.

The code starts in [`src/state/splat-scan-options.ts`](src/state/splat-scan-options.ts.md) and [`src/ui/splat-scan-surface.ts`](src/ui/splat-scan-surface.ts.md).

### Session Summary Panel (SUMMARY State)

When a recording stops, the summary shows, in the look of the start screen:

1. **Result:** length of the walk (from the odometry positions), duration and number of photos.
2. **Actions,** in view at every window size. One of them is the main button, pinned at the foot with one line above it; the others are rows that say what they do, what they wait for, or why they cannot:
   - **Show recording in 3D** replays exactly this recording from its finished zip. Back leads to this page again, with its data.
   - **Create splat** hands the recording to the splat page, which makes a splat of it by itself. For that the zip is copied once more into the browser's private storage, only on the tap. When the copy fails, or the zip is not proven whole in the chosen file, the splat page asks for the file. A recording without photos, with fewer than 3, without depth, or with a zip above 1 GB keeps the button, which says why no splat can be made.
   - **Share** opens the share sheet or saves the zip. It shows the packaging progress first, and becomes **Retry packaging** when that failed.
   - **New recording** returns to a fresh setup screen without a reload (the folder permission is kept). It waits while the zip is packed.
   - The main button is Share until the zip was shared or is known to be whole in the chosen file, then Show recording in 3D. After a [scan for a splat](#scan-for-a-splat-forsplat) it is Create splat.
3. **Errors and warnings,** only when there are any: images or actions that were not saved, failed captures, a `session.json` that was not written, and last writes that did not finish. GPS errors and tracking losses are in the full log.
4. **Measurements**, when anything was [measured](#measuring): every line and area with its numbers and doubts, and "Copy as text".
5. **A map** of the recorded path: raw GPS with accuracy circles, the fused path, the alignment snapshots (red) and the reference points (earlier ones green, those of this recording red).
6. **Details,** folded: GPS events, reference points, depth samples, failed writes, size of the zip and number of files in it, first and last GPS coordinates, and "View full logs". When QR codes were seen, it also says what became of each code. Declined codes are named, because in the zip a declined code looks the same as one that was never seen; such a code opens the details.

**Exact photo positions,** only with `?positions=exact` in the address, the key the splat page uses. Once the zip is in the chosen file, the app calculates where each photo was taken more exactly than the phone recorded it, and adds the result to the zip, so that the splat page need not calculate it again:

- A line under the title shows the piece of the walk that is calculated, with "Skip", which keeps the finished pieces. Share, New recording and leaving work at once and end it without a write. Create splat waits for its end, so that the splat gets the positions.
- Only while the zip is written (seconds) the buttons wait and say "Saving, a moment".
- The recorded positions are never changed, and nothing else in the zip is. When anything is in doubt, nothing is written.
- The browser copy of the recording stays until the zip was read back whole, or until the calculation ended without writing and the zip is still the one of Stop. When reading the zip went wrong or a piece gave nothing, that means every byte, and the browser remembers it from then on; a person who goes on, or a page that dies, before that comparison is over is asked about the recording at the setup screen. A walk without depth is no such case.
- Before the zip is written to, what the browser copy lacks of it (`qr/`, `sparse/` and the session log) is kept in the browser too. If the page dies in the write and the zip is broken, a complete zip can still be saved as a new file.
- It needs depth samples and a chosen save file. It is a trial: the time and the heat on a phone have not been measured.

The code starts in [`src/recording/photo-positions-job.ts`](src/recording/photo-positions-job.ts.md).

### Incomplete Zips (SETUP State)

A recording is written to the browser's own storage (OPFS) while it runs and into the zip file chosen as its save location. The recorder lists each recording until a read-back of that zip proves it complete; Stop takes it off the list only then. Sharing a zip is no such proof.

Anything still listed when the start screen opens is its first row, and the main button leads to those recordings instead of to a new one until each has a decision. The browser may clear its storage at any time, so they come first: a zip completed from the browser copy is the only way back to a recording whose final save failed.

While the list has not been read, the hint says "Checking for incomplete zips." and "Open AR" is off. When the browser's storage cannot be read, the main button checks again. A Start tapped in that moment starts nothing: it reads the list again, then says to tap Start again once no zip waits for a decision, or asks for that decision first.

**The cards:**

- **Zip incomplete:** recordings the list knows.
- **Status unknown, maybe complete:** recording folders without a list entry, from before the recorder kept the list. Their zip may well be complete. A card without a known zip name shows a file name hint in UTC, derived from the 15 minutes before Start.

**Decisions for a card:**

- **Complete zip** appends only the missing entries, in place, into the same file. It does so when the zip's central directory parses cleanly and every existing entry matches in size; otherwise the zip is rebuilt completely and what only the old zip holds is carried over.
- **Save as a new file** writes a complete zip elsewhere, including `refPoints/` and the COLMAP model derived from the browser copy. It carries over the `qr/` and session log files of the old zip when that can still be read, or those the browser kept of it, and otherwise says to keep both zips.
- **Accept loss** (one card, or all from the foot) deletes the browser copy after a tick in a confirm dialog.
- **Complete all** walks through the open cards that still need a rewrite and stops at the first that is cancelled or fails, naming it.

**Matching zips on the phone:** "Pick zips folder" and "Pick zip files" find the zips that belong to the cards. Zips are only read for this. A zip belongs to a recording when `actions/000001.json` is byte-equal; then the path and uncompressed size of every session file are compared with the zip's central directory. The scan shows its progress and can be cancelled. It sorts the cards:

- **Zip complete:** every file of the browser copy is in the zip with equal size, or only the bare last `recording/endSession` marker is missing. Such a recording needs no decision and is not listed; its browser copy is freed by itself.
- **Zip misses files:** shows the zip's file name and how many images or files are missing. "Complete zip" then writes into that file. It asks for write permission first when the zip came from "Pick zip files", and never writes through a picked folder.
- **No zip found:** only for recordings that were actually compared.
- **Could not compare:** the recording's folder could not be opened, its first action cannot be read, or several recordings share the same first action.

**Rules for freeing complete copies:**

- Copies are freed only after a scan that finished, one at a time, never while a scan runs or a zip is being written. A cancelled scan frees nothing, and Stop ends the freeing at once; the remaining copies wait for the next finished scan.
- Each zip is read again just before its browser copy is deleted, because it may have been replaced by an older copy or deleted since the scan. If it no longer matches, nothing is freed and the card returns with the new result.
- A zip that may have been written to a second time (see [Session Summary Panel](#session-summary-panel-summary-state)), or that was found damaged, must hold every byte of the browser copy and of what was kept beside it, not only the names and sizes. The same holds for "Complete zip" and "Save as a new file" of such a recording. When what was kept cannot be read any more, the zip is written and the copy stays until its loss is accepted.
- That read gives up after 20 s without progress, counted per card. A large recording that is read slowly is still freed, and one stalled copy does not hold up the others.
- A copy that could not be freed is listed under "Zip complete, copy kept" with the reason and is tried again after the next scan.
- Every release first marks the recording as released in the list and then deletes the browser copy. If it fails before the mark, nothing is deleted and the card stays open. If it fails after the mark, part of the copy may be gone, so the card counts as decided and the rest is removed at the next check for incomplete zips.

The exact wording, notices and edge cases are in the sidecars of [`src/ui/unfinished-sheet.ts`](src/ui/unfinished-sheet.ts.md) (their page), [`src/recording/unfinished-sheet-actions.ts`](src/recording/unfinished-sheet-actions.ts.md) (scan, freeing, completion) and [`src/recording/complete-zip.ts`](src/recording/complete-zip.ts.md) (the zip write).

### Permission Flow

All permissions are asked for in SETUP, so that no prompt interrupts the user after "Open AR".

1. **On load** the app reads the state of file storage, WebXR, camera and location without prompting, and follows later changes. AR, camera and location each have a row while they are not granted; granted ones fold into small signs beside the headline, and a tap there unfolds them. The browser's own storage needs no prompt and has a row only when it cannot be opened.
2. **"Allow access"** asks in this order, by one tap:
   1. **AR and depth sensing**, by starting a short probe session with `depth-sensing` and ending it at once. Whether depth sensing is permitted cannot be queried; only starting a session triggers ARCore's "3D map" prompt. The browser remembers the answer, so the real session does not prompt again.
   2. **Camera**
   3. **Device orientation** (only a browser with its own permission for it prompts; Android needs none)
   4. **Location**, last, so that it does not interrupt the AR and camera prompts. Once granted, a GPS watch starts at once, so the first fix of a recording comes sooner.
3. **"Choose where to save"** opens the save dialog for the zip. This is the write permission for the recording.

- AR, camera and location are mandatory. A scan for a splat asks for the location too, but goes on without it: a splat needs none. Depth sensing is optional: without it, the session starts and records no depth.
- A denied permission shows on its row with the way to allow it. "Try again" asks once more, since a probe can also fail for another reason, such as busy hardware.
- **Failed writes:** if a write fails during a recording, a message says "Save failed - check folder permissions". The summary names them among its errors and counts them in its details.

---

## Recording

### Start screen

One calm list with one main button, which is always the step that is due. While it is off, the line above it says why. A first visit adds a sentence on what the app does. The normal recorder and the [scan for a splat](#scan-for-a-splat-forsplat) are two lists of rows for the same screen.

- **Place for the file** (required): the save dialog suggests `{YYYY-MM-DD}_{HH-MM-SS}utc.zip`. Each recording is one new zip file. A tap on its row changes the place.
- **Older recordings** (optional): opens a folder with earlier recordings, only to read it. The app lists them, shows them on a map and [replays](#replay) them. It also finds the scenarios in the folder and imports the reference points of all its zips. An import never holds "Open AR".
- **Scenario** (optional): choose an existing scenario or name a new one, and add notes for this recording. When the page opens, the first saved scenario is chosen and its reference points are loaded; without one it is the default scenario. A scenario without saved reference points says so, and its page leads to the folder that brings them back.
- **Settings:** what is captured, how often and what is drawn, in groups, on every device. They are stored in the browser; a setting saved earlier keeps its value when the defaults change, until "Reset to defaults". All options, ranges and defaults are in [`src/state/recording-options.ts`](src/state/recording-options.ts.md).
- **About and legal notice:** what the app is for, how reference points help, and the legal notice.

### Scenarios and sessions

- A **scenario** is a named group of recordings that cover the same physical area and share its reference points, for example "Park recordings".
- A **session** is a single recording in a scenario, named by its UTC start time, for example `recording-2025-02-28_14-30-11utc`.

### What is captured

- **GPS and AR pose:** every GPS fix is recorded together with the AR pose of that moment as one action, plus the reading of the absolute orientation sensor (compass) where the browser has one.
- **Images:** downsized JPEGs from the camera image, by default one a second at half the camera's size and quality 0.7 (250 ms to 10 s in Settings). Filters for motion, blur and black images are on by default. Each capture is also an action that links the image to its time and pose, so a replay can place it.
  - _Why one a second:_ the revisit correction (see [below](#trying-the-revisit-correction)) takes at most one capture a second, so a 2 s interval would leave every other check unused. The price is about twice as many photos as at 2 s (bigger zips, more frame tiles), also while the correction is off.
  - _Gaussian splatting:_ the "Capture for Gaussian splatting" button sets 250 ms, a third of the camera's size and quality 0.7, and raises "Max move speed" to its default when it is lower (a limit below walking pace would hold most photos back); "Default image capture" sets the first three back. The recording and the frame tiles grow with the rate, about four times as many images at a smaller size. With the limit of 100 tiles ("Max frame tiles"), the tiles then cover about 25 s of walking instead of 100 s, also in a replay. The revisit correction still takes only about one image a second.
- **Depth:** 3D points from the AR depth system with their color, by default a 24 x 24 grid every 200 ms. The points are stored inside the actions, not in separate files, so a replay or an integration test can process them as in a live session.
- **QR codes** (off by default): poses of printed codes in view, see [`src/qr/wire-qr-recording.ts`](src/qr/wire-qr-recording.ts.md).
- **Size:** the splat trainer opens zips up to 1 GB. A recording that nears that (90 %, about 2.5 hours at the default settings) shows one warning, so that you can stop and start a new one. It never stops by itself. When the finished zip is larger, "Create splat" in the summary says so; the zip is complete, and only that page refuses it. The tour viewer refuses a long recording much earlier, for its number of files (20,000, about 42 minutes at the default settings).
- **Session data:** device, start time, scenario, notes and the recording options are part of the first action, so a recording explains itself.

### Reference points

A reference point is a physical spot that can be found again precisely, such as the corner of a park bench or the base of a statue.

- **Marking a new one:** place the phone against the landmark in a position and orientation you can repeat, tap "Mark Point" and enter a name. This needs AR tracking and a GPS fix.
- **Marking a known one again:** near a known point the button changes to "Capture '{name}'", and one tap adds an observation to it. In the neighboring cell of a known point, a second button "+" marks a new point instead. The same point can be observed again after 10 s.
- **Identity:** a point is identified by its cell in the H3 grid, not by its name. The name is only for display, so a typo cannot split a point in two.
- **Storage:** each mark is stored twice: as a `refPoints/addRefPointEntry` action, so that a replay shows it, and in the scenario's `refPoints/{id}.json`, so that later recordings can load it without reading old sessions.

The scenario file collects all observations across sessions (types and functions in [`src/storage/ref-point-loader.ts`](src/storage/ref-point-loader.ts.md)):

```typescript
interface RefPointDefinition {
  id: string; // H3 cell
  name: string; // for display
  createdAt: number; // time of the first observation
  observations: RefPointObservation[]; // from all sessions
}

interface RefPointObservation {
  sessionId: string; // e.g. "recording-2025-02-28_14-30-11utc"
  timestamp: number;
  arPose: { position: Vector3; rotation: Quaternion };
  gpsPoint: GpsPoint;
  // the aligned place, when there was an alignment
  fusedGpsPoint?: { latitude: number; longitude: number; altitude?: number };
}
```

**The points of earlier sessions are loaded** when a scenario is chosen and again when a recording starts, and drawn as spheres in the AR view. They are the point of the app:

- They show live how well the alignment matches earlier sessions: when the spheres sit on the physical spots, the alignment is good.
- They remind the user where points were marked, so that they can be found and marked again.

"Clear reference point cache" in Settings asks first, then deletes the stored points of every scenario; opening the folder with the recordings imports them again.

#### Where a reference point is shown

One rule places the sphere, the dot on the live map and the dot on the summary map ([`src/state/ref-point-display.ts`](src/state/ref-point-display.ts.md)). The place is derived from the store whenever it is read; the recording keeps the place taken at the mark unchanged.

A live mark has the raw AR pose it was made at and the time that pose was read. It is **covered** when a revisit drift correction reaches past its time, that is, when the segment that holds the time has two nodes or more and one after it.

- **Covered:** shown at its corrected pose, which is the current alignment times the pose as corrected by the library's revisit map for its time. So it stays on the marked spot while the alignment and the drift correction change, like the AR content.
- **Not covered:** shown at its snapshot, the fused place taken at the mark. Before a correction covers its time, the current alignment has followed GPS along the recent drifted path and would put the old pose off by the drift since the mark.
- **Not covered and without a snapshot** (made while there was no alignment or GPS zero): shown at its uncorrected pose under the current alignment. That matches the AR scene and is the rule that takes over once a correction covers it.
- **"Align GPS on the drift-corrected path" off:** no correction covers a mark, so the two rules above apply.
- **Always at the recorded place:** an imported point, a mark without a pose, a mark from before an odometry frame move (a tracking restart, a loop closure, a relocalization or an origin reset), and every point while there is no alignment.

A replay shows a point where the live session did, with one exception. An origin reset is not recorded, so a mark made before an origin reset that no recorded frame move follows shows at its pose in the replay instead of its snapshot.

### Survey points

A trial, only with `?surveyPoints=1` in the address: while a recording runs, the AR view shows official boundary points of the land register near you, to see outdoors how many of these marks can be found. Without the parameter there is no request, no symbol and no note.

- **On screen:** a magenta cone stands on its tip at each point, at the height of the ground under you. The nearest one within 20 m carries a label with the kind of mark and the accuracy it was surveyed to. At most 200 are drawn, the nearest ones.
- **Do not dig, do not move a mark, do not enter private land.** The note says so whenever symbols are shown. Marks are often buried or overgrown, and the register does not say which.
- **Source:** the land register of North Rhine-Westphalia (Geobasis NRW, licence dl-de/zero-2.0). There is no source for other areas yet. The app asks inside a rectangle around the state that reaches up to about 110 km beyond its border; there the answer is empty, and the screen tells that this register has no marks here. Farther away it asks nothing and tells that no survey points are available.
- **When it asks:** at the first GPS fix of a recording that is good to 100 m, and again each time you have walked out of the 200 m cell you were in. It asks for the cell plus 50 m on each side, never for your position. A failed load is tried at most three times, a minute apart; the recording never waits for it.
- **Left out:** points where the register says that there is no mark, and points where it does not know. The note says when the service held back a part of the area.
- **How exact a symbol is:** as exact as the alignment with GPS, so expect a few meters. The points themselves are surveyed to centimeters, and the motion of the European plate since 1989 (0.94 m by 2027) is added. "Not found" therefore means "not found within a few meters".
- **Not in the recording:** the zip holds none of these points, only that the parameter was set and, in its log, whether the loads worked. The points are no reference points and never enter the alignment. A replay does not show them.

The code is in [`src/survey-points/`](src/survey-points/); start with [`survey-point-source.ts`](src/survey-points/survey-point-source.ts.md) to add another state.

### Measuring

While a recording runs, the **Measure** button (a ruler, beside Mark Point or above it) opens a mode that measures real things like with a tape: a distance, a line with corners, or an area.

- **A point is where your shots meet.** Aim the crosshair at a spot, press the shutter, walk to the side and shoot the same spot again. Every shot counts, from any angle. The ring around the crosshair fills with the angle you have come around, an arrow says which way helps most, and after each shot you see how exact the point is so far.
- **The point sets itself:** after three shots when they agree within 0.5 degrees, otherwise after four, and as a weak point after five. Two are never enough, because a shot at a wrong spot would go unnoticed, and shots that all come from nearly one place (less than 10 degrees) make no point. One missed shot is left out and named; shots that do not agree are asked for again, up to six.
- **Lines and areas:** every point joins the line. "Finish line" ends it. Back at the first point, from three points on, the shutter offers "Close area". An area always says which of its two sizes it is: the level one (floors, plots) or that of the surface (walls, roofs).
- **Corrections:** Undo takes back the last shot or step. "Edit point" measures a point again, which keeps its place in the line, or deletes it. A tap on a length shows its height difference and level distance.
- **When the tracking is lost or jumps,** the open point starts again. Finished points stay, moved by the correction of a relocalization where there is one, and lengths across the jump are marked as not certain.
- **Exit measuring** (in the right corner) closes the mode and brings the recording controls back; the recording goes on, and until then Stop is hidden. It asks nothing, because everything measured is in the recording. The marks stay in the room. **Measure** opens the mode again while the recording runs.
- **Every length shows its own error,** in the room, on its card, and in the summary: "1.87 m ± 3 cm". It is the error along that very length. Shots see the side of a thing sharply and its depth badly, so measure a width from the front.
- **How exact it is:** centimeters, not millimeters. With three shots over 60 degrees and an aiming error of 0.3 degrees, a point 5 m away is expected within 8 cm; with five shots in small steps over 30 degrees within about 15 cm. That aiming error is assumed, not measured, and the drift of the tracking over a long way comes on top.
- **In the recording:** the shots and steps as `measurements/*` actions, so a replay shows the same marks and a better calculation also improves old recordings. There is no separate file; the summary lists everything and copies it as text.

The code is in [`src/measuring/`](src/measuring/); start with [`wire-measuring.ts`](src/measuring/wire-measuring.ts.md). The stored form is in [`src/state/measurements-slice.ts`](src/state/measurements-slice.ts.md).

### Map and markers

- **Live map:** the map button toggles a map that floats below the user in the 3D scene and follows them, turned to the heading. It shows the recorded path and the reference points, earlier ones in green and those of this recording in red. Only the map tiles need a network; recording does not.
- **GPS markers:** for every GPS event the scene shows a yellow sphere at the raw GPS position and a cyan sphere at the fused position (the AR position under the current alignment). Red spheres mark the best estimate at each alignment update. The spread of yellow against cyan shows at a glance how well the alignment works and which fixes are outliers. In a replay the yellow spheres are scaled to the accuracy of the fix.
- **Other overlays:** captured images as tiles in 3D, occupied voxels from the depth samples, compass markers and performance statistics can be switched under "Show during recording".

### Recording format

While it runs, a recording lives in the browser's own storage (OPFS):

```
gps-plus-slam/scenarios/{scenario}/
  refPoints/{id}.json                   reference points of the scenario, one file each
  recording-{YYYY-MM-DD_HH-MM-SS}utc/   one folder per session
    session.json                        start, end, scenario, GPS, frame count, browser, build
    actions/000001.json ...             the recorded Redux actions, one file each
    images/frame-000001.jpg ...         the camera images (frames/ in old recordings)
```

The zip in the chosen save location is updated regularly during the recording and completed after Stop. It holds the content of the session folder and:

- `refPoints/`: the scenario's reference points
- `qr/`: data of the QR codes that were seen
- `sparse/0/`: the COLMAP model (`cameras.txt`, `images.txt`, `points3D.txt`). It needs depth samples, because the camera intrinsics come from them.
- `diagnostics/logs.txt`: the session log
- `photo-positions/1.json`: the exact photo positions, when they were calculated after the recording (see [Session Summary Panel](#session-summary-panel-summary-state)). The format is the framework's [`ar/photo-positions-file.ts`](../GpsPlusSlamJs_AppFramework/src/ar/photo-positions-file.ts.md).

Rules for the format:

- **Every action that a replay needs is persisted**, one file per action, so a crash does not take what was recorded before it.
- **An image's action is dispatched before its file is written.** A failed write therefore leaves an action that points to a missing file, which a replay skips.
- **Old recordings stay loadable:** [`src/storage/recording-loader.ts`](src/storage/recording-loader.ts.md) migrates them when they are read.

### Ground truth with reference points

Several recordings of the same reference points form a data set in which the correct result is known:

1. Make several recordings of one scenario, for example three.
2. Start each one at a different physical place, so that GPS and AR align differently each time.
3. In each one, visit the same reference points and mark them.

After the alignment, each reference point must come out at the same global coordinates in all recordings. The raw GPS readings of one spot differ by several meters; the check is whether the fused result compensates for that noise. An integration test can ask exactly this, "do the recordings converge to the same coordinate for every reference point?", and so shows whether a changed parameter (such as the weight of GPS against AR drift) or a code change makes the alignment more consistent or less.

---

## Replay Mode

A replay starts from the page "Older recordings", on a phone with AR as on a computer. Without WebXR AR that page is all the start screen leads to: a row says that recording needs Chrome on an Android phone with AR.

**Choosing a recording:**

- "Open recordings folder" reads a folder with zips. Its recordings are shown on a map and in a list, newest first, and can be chosen while the rest is still being read. A tap on a place of the map, a scenario or a part of the file name narrows the list. Choosing a recording draws its GPS path.
- When zips lack the stored map data, a button offers to write it into them, so that they are read faster next time. Nothing is written without that tap and Chrome's write permission.
- **Ignore loop closures** replays the recording without its recorded loop-closure corrections (`gpsData/revisitCorrectionReceived`); relocalizations still apply. With the stats overlay on, its revisit row says how many were ignored. The switch is read at each start.
- A replay is left by loading the page again.

**During a replay:**

- The speed can be changed at any time: 0.1x, 0.2x, 0.5x, 1x, 2x, 5x or 10x.
- The camera orbits the recorded position and follows it, or flies freely: drag to look, W A S D to move, Space and Shift for up and down.

**What differs from a live session:**

| Aspect         | Live                                  | Replay                                    |
| -------------- | ------------------------------------- | ----------------------------------------- |
| Render loop    | `renderer.xr.setAnimationLoop()`      | `requestAnimationFrame()`                 |
| Camera         | inside `arWorldGroup`, moved by WebXR | in the `scene` root, moved by the user    |
| Storage        | OPFS                                  | none (`NullStorageBackend`)               |
| Actions        | from the sensors                      | from the zip, in their recorded timing    |
| Frame tiles    | the newest 100 ("Max frame tiles")    | the 100 nearest to its position           |
| Compass, drift | by the settings                       | by the recorded actions, not the settings |

"Max frame tiles" in Settings bounds the frame tiles in both modes, because each holds a texture: an hour at one image a second would take about 1.9 GB. A replay drops the tiles farthest from its current position and brings them back when the walk returns to them. Set it to 0 (unlimited) before the replay to see every image of a recording at once.

The camera is in the `scene` root in a replay so that its controls work in a frame that does not move with the alignment.

Alignment, GPS markers, reference points and measurements are drawn by the same store subscribers in both modes. Recorded revisit corrections move the frame tiles and the fused GPS markers and update the alignment as they did live; a replay draws no QR debug objects. One known difference: for a recording that was not the first in its AR session, live corrections move only what belongs to the segments of that recording, while a replay has no such bound. An object placed in its first moment can therefore move in the replay and not live.

The wiring is in [`src/replay/replay-mode.ts`](src/replay/replay-mode.ts.md).

---

## Integration rules

These rules hold for any app on top of `gps-plus-slam-app-framework`. Each names the module that follows it here.

### Two coordinate frames

- **AR frame:** its origin is wherever the AR session started. Relative tracking is precise to millimeters, but it drifts and has no relation to latitude and longitude.
- **GPS world frame:** its origin is the first GPS fix (the "zero"). It is anchored on Earth and aligned with the compass directions, with a precision of meters.

The library computes the **alignment matrix** that transforms the AR frame into the GPS world frame. The scene mirrors this:

```
scene                 GPS world: reference points, raw GPS markers
  arWorldGroup        AR frame, its matrix is the alignment
    camera            its local transform is the raw AR pose (live)
    AR content        frame tiles, fused GPS markers
```

### The rules

- **Create the store with the framework's `createSlamAppStore`, never with a store of your own.** The alignment algorithm runs in the library's reducers. A custom store computes no alignment, and its recordings cannot be replayed. App state is added as extra slices. See [`src/state/recorder-store.ts`](src/state/recorder-store.ts.md).
- **Import library symbols from the framework, not from `gps-plus-slam-js`.** This app has no direct dependency on the core package. Actions come from `gps-plus-slam-app-framework/state`, math helpers and types from `gps-plus-slam-app-framework/core`.
- **Record one combined action per GPS fix.** The WebXR loop only stores the latest pose. When a fix arrives, the handler reads that pose and dispatches a single `recordGpsEvent`. Recording a pose per frame creates huge logs, and separate actions for AR and GPS leave data that is not paired in time and a replay that is not deterministic. `createGpsPositionHandler` of the framework does this, including the zero at the first fix.
- **Put only raw sensor values into the payload.** The reducer derives the position in meters and the weight that the alignment needs. Values computed in the app would fix today's formula in every recording.
- **Leave a missing sensor reading out, never fill in a placeholder** such as the identity quaternion `[0, 0, 0, 1]`. The library would take it for a real orientation.
- **Apply the alignment matrix to `arWorldGroup`, never to the camera.** On the camera it would overwrite the raw AR pose, which is what must be recorded. See `applyAlignmentMatrix()` and `getCurrentArPose()` in the framework's `ar/webxr-session`.
- **Subscribe to the alignment and apply it.** The matrix is in the store after each fix, but nothing moves by itself: without the subscription, points of earlier sessions appear in the wrong place. The recorder moves to a new alignment smoothly; a replay applies it exactly.
- **Add GPS-anchored objects to `scene`, AR-anchored objects to `arWorldGroup`.** A reference point inside `arWorldGroup` would move with every change of the alignment.
- **Load the scenario's reference points when a recording starts.** Without the points of earlier sessions the user cannot see how good the alignment is. Reload them when the scenario selection changes.
- **Handle a tracking loss by its cause.** Pass the tracking callbacks to `initAR()` (see [`src/main.ts`](src/main.ts)):
  - _Same coordinate frame afterwards:_ `onRecovered` only clears the warning, and all data stays valid.
  - _The reference space was reset:_ `onRestarted` delivers a payload that must be dispatched with `odometryTrackingRestarted`. It accumulates the offset and clears stale trajectory data. Without it, the poses before and after the jump would be fitted as one path.

---

## Testing on the phone

These parts need a real phone: the AR session and its tracking, the save and folder pickers, GPS and compass, rendering in AR, and the whole recording flow.

1. Connect an Android phone with USB debugging on.
2. Run `adb reverse tcp:5173 tcp:5173`, or forward port 5173 in `chrome://inspect` on the computer. The phone then reaches the dev server as `localhost`, which is a secure context; WebXR needs one.
3. Run `pnpm run dev` and open `http://localhost:5173` in Chrome on the phone.

Without a cable, a tunnel with HTTPS such as `ngrok` works too. The plain address in the local network does not: it is no secure context.

The dev server and the deployed site also serve test pages that nothing links to. Each has a sidecar next to it:

- [`ar-hittest-test.html`](ar-hittest-test.html.md): bisects WebXR hit-test problems without the framework
- [`ar-anchors-check.html`](ar-anchors-check.html.md): what a WebXR anchor does when ARCore's world jumps
- [`zip-write-check.html`](zip-write-check.html.md): whether a zip stays whole when Chrome is closed while it is written
- [`alignment-timing.html`](alignment-timing.html.md): how long one GPS fix costs on this device
- [`experimental-burst-photo-lab.html`](experimental-burst-photo-lab.html.md): burst photo experiments

### Trying the revisit correction

This experimental setting is off by default. It corrects the drift of the captured frame tiles, the fused GPS markers, the QR debug objects and the reference points when you walk back to a place seen earlier. Its worker runs only in the live AR session and only when the setting is on; a [replay](#replay-mode) uses the recorded corrections and computes no new ones.

1. In Settings:
   - keep "Capture images during recording" on
   - set the image Interval to 1.0s and Resolution to ÷2 (half); a setting saved earlier keeps its old interval and resolution ("Reset to Defaults" restores them)
   - keep "Captured camera frames (3D tiles)" on (under "Show during recording"): the tile check below needs them
   - keep "Sample depth points" on: the worker scales what it recognizes with depth, and a capture without depth gives no correction
   - set "Max frame tiles" to 0 (unlimited), or tiles older than about 100 s (100 tiles at one a second) are removed before you come back to them
   - optionally tick "Performance stats (FPS / ms / MB)": with the correction on, the panels get a line "revisit: switch G, jump J m", the number of the latest stored correction and how far it moved the camera
   - tick "Correct drift on revisits" and save
2. Enter AR and press Start Recording. Captures start only with the recording, and the GPS zero is set at the first GPS fix after it. A correction that arrives before that fix is not stored (the log says so).
3. Mark a reference point on the first lap, then walk a loop that comes back to its start. When you come back:
   - the frame tiles, the cyan GPS markers and the QR debug cube of the first lap move back onto their place, and the stats line counts the switch up
   - with "Align GPS on the drift-corrected path" on (the default), the reference point's sphere and map dot move with them
   - objects placed after the correction's last node stay where they are, and so does a reference point from before an odometry frame move (see [Where a reference point is shown](#where-a-reference-point-is-shown); a new revisit segment is not such a move)
4. Stop the recording and save or share its zip from the summary. It holds every diagnostic: the session log in `diagnostics/logs.txt` (including switch, reset, skip, not-stored and stop lines) and all recorded actions.
5. To judge the session from its zip, read its `diagnostics/note` actions:
   - `revisit-config` at the start: whether the worker started (`started`), why not (`reason`), and the tuning it ran with (`tuning`, one JSON string).
   - `revisit-switch`, one per correction:
     - `outcome` (`stored`, `not-stored`, `dropped`) and `reason`
     - `tReceived` (when the page received it) and `tSwitch` (the correction's own switch time; older recordings carry the receive time under `tSwitch`)
     - `jumpM` and `objectsReplaced`
     - `applyMs`: the dispatch with every store listener it runs, the re-placement among them
     - `beforeMaxFrameMs` and `afterMaxFrameMs`: the longest frame in the second before and after it. An `afterMaxFrameMs` well above `beforeMaxFrameMs` can point to a hitch around the switch, though any slow frame in that second counts. `afterWindowMs` below 1000 means that Stop came first.
   - `revisit-stats` every 60 s and at Stop: the stats line as numbers.
   - `revisit-reset`, one per segment reset, when it was counted: `t`, `reason` (`odometry frame moved`, `new recording`, `pose jump`, `pose gap`) and `resets`, the running count of the AR session, on which `workerResets` in the stats ends. A reset without a running recording is counted but has no note, so the first note of a later recording can start above 1.
   - `revisit-check`: one record per capture check of the revisit correction.
   - `perf-sample` (every 10 s) adds `revisitSwitches` and `revisitApplyMsMax`, `clockSkewMs` and `fixClockGapMaxMs` (how far the page clock and the GPS fix times stray from the capture clock), and `batteryLevel` and `charging`.

---

## Development

### Commands

```bash
pnpm test                  # the full gate: every check below in sequence, stops at the first failure

pnpm run format:check      # Prettier (format rewrites the files)
pnpm run lint              # ESLint
pnpm run lint:css          # stylelint
pnpm run check:all         # duplicates, cycles and module boundaries
pnpm run typecheck         # TypeScript
pnpm run typecheck:tests   # TypeScript for the test files
pnpm run test:unit         # Vitest, fast, no browser; add "--silent=false" for console output
pnpm run test:e2e          # Playwright; test:e2e:ui for interactive debugging
pnpm run bench             # benchmarks
```

### Tests

- **Unit (Vitest):** store and slices, the schema of the recorded actions (a changed schema breaks the replay of old recordings), storage, zip export and the UI modules. Integration tests replay real recordings; those that need a local recording look for it in `TestData/` and skip themselves when it is absent.
- **End to end (Playwright, desktop browser):** the start screen and its pages, settings, the way into AR, the summary, incomplete zips, the older recordings with their map, and the replay. The specs are in [`playwright-tests/`](playwright-tests/).
- **On the phone:** everything that needs AR or real sensors, see [Testing on the phone](#testing-on-the-phone).

### Code analysis

- **jscpd** (`check:dup`) finds copied code; the limits are in [`config/.jscpd.json`](config/.jscpd.json).
- **dpdm** (`check:cycles`) finds circular dependencies.
- **dependency-cruiser** (`check:boundaries`) enforces the layers: `src/storage` must not import from `src/ui`, and `src/state` not from `src/ar` or `src/ui`.

### Project structure

The app is plain HTML with Tailwind CSS (built by Vite) on top of WebXR and Three.js. Most modules have a sidecar (`*.ts.md`) with their contract.

```
GpsPlusSlamJs_RecorderApp/
  index.html           start screen, HUD, summary and settings
  config/              Vite, Vitest, ESLint, stylelint, jscpd, dependency-cruiser
  playwright-tests/    end-to-end tests
  styles/              stylesheets
  src/
    main.ts            entry point: builds the store, wires the handlers, chooses record or replay
    ar/                wiring of the AR scene; the session itself is in the framework
    colmap/            COLMAP export
    measuring/         measuring lengths and areas while recording
    qr/                recording of QR codes
    recording/         life cycle of a recording: start, stop, summary data, zip, incomplete zips
    ref-points/        marking and re-observing reference points
    replay/            replay mode
    state/             the store, the app's own slices, recording options
    survey-points/     official boundary points around the user (`?surveyPoints=1`)
    storage/           OPFS, zip and folder access, finding, loading and migrating recordings,
                       reference point files
    ui/                start screen and its pages, HUD, summary, dialogs
    visualization/     reference points, measurements, frame tiles, occupancy stack, worker client of the occluder
    workers/           occlusion mesher, revisit correction
    timing/            alignment-timing.html
    anchors-check/     ar-anchors-check.html
    zip-write-check/   zip-write-check.html
    experimental-burst-lab/  experimental-burst-photo-lab.html
```

These parts come from the framework. Import them, do not write them again:

- `ar/webxr-session`: AR session, scene hierarchy, `applyAlignmentMatrix()`, `getCurrentArPose()`
- `ar/replay-scene`: the 3D scene without WebXR and its camera controls
- `composition/replay-session` and `state/replay-engine`: timed replay with pause and speed
- `state/gps-event-coordinator`: the handler for GPS fixes
- `sensors/gps`: the GPS watch
- `visualization/gps-event-markers`: raw, fused and snapshot markers

## Open ideas

- **Redux DevTools export:** convert the actions of a zip into a file that Redux DevTools can import, to inspect the state at a specific action. Time travel in DevTools does not trigger `store.subscribe()`, so the 3D view would not follow.
- **Automated parameter optimization:** scripts on a desktop could run many [ground truth](#ground-truth-with-reference-points) recordings through the library with random or evolutionary parameter sets (GPS weights, decay rates, outlier thresholds) and score each set by how well the reference points agree across sessions.

## License

This app is licensed under **Apache 2.0**, see [LICENSE](LICENSE). For the licenses of the packages below it, see the [framework's README](../GpsPlusSlamJs_AppFramework/README.md).

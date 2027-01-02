# GpsPlusSlamJs_TourViewer

The page behind a printed tour code at gps.csutil.com: a visitor scans the
code and walks the tour in AR, a creator makes tours with it. It is also the
reference example for reading zips hosted on cloud storage (Google Drive,
Dropbox, GitHub, OneDrive) via **HTTP range streaming**: the archive's table
of contents and single entries are fetched as byte ranges instead of
downloading the whole file first.

Tours run on Android phones with Chrome.

## Three pages in one app

- **`/tour/` is the creator's**: a landing, then the guided setup.
- **`/tour/?qr=<payload>` is the visitor's**: what the printed code opens.
  The launch parameter's presence decides between the two and nothing else;
  there is no author flag.
- **`/tour/edit` is the desktop editor.**

## The desktop editor (`/tour/edit`)

It opens with a start card: where you start from (a tour you made, as a
file or from its link; a new, empty tour; the example), then, for the
first two, an optional scan of the place - a Recorder recording or debug
data - shown beside the tour while you edit and never saved into it.
"Open the editor" opens the tour, then adds the scan. A tour with
stations, opened afresh, is flown to from the whole Earth in a flight of at
most 15 seconds; ground, map and stations that still load stream in after
that. A restored draft opens at the tour. Where the browser has the file
picker (Chromium), a scan chosen there is remembered in this
browser by the tour's id: only where the file is, never its contents, and
nothing of it goes into the tour file. Opening that tour again offers
"Show the scan again", which asks the browser to let the page read the
file once more; a file moved or deleted since is said, and forgotten.

**A link that opens the example:** `/tour/edit?start=example` opens the
example tour by itself, with no click and no question: a loading line from
the first paint, then the flight and the landing, as the start card's "The
example tour" opens it. If the example cannot be fetched, the start card
shows with the reason and the example chosen, so one press tries again. A
visitor whose earlier changes to the example were not saved is offered them
back first. The address stays, so a reload opens the example again; any
other value of `start` shows the start card
(`src/editor/start-link.ts`).

A picture file brought into the tour (JPEG, PNG, WebP, GIF, AVIF) loses
its metadata as it comes in, before anything stores it: where and when it
was taken, the camera's other notes, comments and text. Its image data
stays byte for byte; a photo that must be turned keeps only that one tag.
A picture the editor cannot read to its end is refused in words
(`src/editor/picture-metadata.ts`). The pictures a `.gltf` model names
beside it lose their metadata the same way when the model is packed
into its `.glb`, and one it cannot read is left out with a note; video
and audio files are kept as they come
(`docs/2026-12-06-0230-video-audio-metadata-followups.md`).

## The creator's page

### The landing

- It holds one line for a visitor who came for a tour (scan its code, or open
  its link further down), what the app is for and where tours run, the hero,
  five step cards, a short "Make your own tour" and examples of what people
  make.
- The step cards' pictures play while in view: a tap pauses one, "Show again"
  restarts it, and nothing moves by itself under reduced motion.
- The "Make your tour" buttons bring the setup into view.
- A device that used the setup before (a stored storage choice or link) opens
  scrolled to the setup; a reload or a link to a place in the page keeps the
  browser's own position.
- A visitor's page downloads none of the landing's moving parts.

### The creator's setup, step by step

Six steps, one open at a time; they open in any order. The link last opened
and the step reached with it are remembered on the device: after a reload
(the AR session, the print dialog) the link is prefilled and Open returns to
that step.

1. **How do you want to start?** Four answers, and a tap only routes to
   step 2.
2. **That answer's panel:**
   - **A new tour to share now:** choose Google Drive, Dropbox, OneDrive,
     GitHub or your own server. The panel shows how to upload a tour zip there
     (the empty starter zip the page offers, or a tour saved before) and share
     it; then paste the share link. The link is the tour's identity: the
     printed code encodes it, so replacing the file behind it later keeps the
     code valid.
   - **A tour whose link you have:** paste it or, when its code already hangs,
     start at the code.
   - **A tour file on this phone:** open it.
   - **Start on this phone now, share later:** one tap saves the empty starter
     tour on this phone and opens it, then placing runs on GPS alone
     (outdoors; indoors placing stays locked). Done leads to making the
     code: upload the saved zip, paste its link, print and hang the code, and
     measure it at the next visit. Pins placed by GPS alone may shift a little
     when the code is measured then; that step is not tested yet.
3. **Print your posters.** The print panel is prefilled with the link.
   Generate, and print at true size: the AR measurement solves against the
   declared size.
4. **Hang it where the tour starts**, flat, at about chest height.
5. **Create it on site, in AR.** "Start creating" opens the camera.
   - **Measure the code first**, so start at the hung code: keep it in view
     until the panel says it is measured. Walking a few metres with GPS
     reception lets the phone align to the map, and the panel shows the
     accuracy.
   - **On a later visit** to a tour whose code is measured, a card under the
     readout asks for the printed code first (items placed before it
     is seen are less exact). Its x closes it at once, and it goes by itself
     once the code is seen.
   - **"Add"** opens a list of what can stand at the ring, the same kinds as
     in the desktop editor: a short text (as a pin, a sign, a hint at the
     screen's edge or an arrow on the ground), a long text to read, a
     picture, a video, a sound and a 3D model. The new item faces you, it is
     selected at once so that your fingers can move it, and "Undo" takes it
     away again.
     - **A picture, a video, a sound or a 3D model** is made from a file. The
       list shows those your tour has already, and "Choose a file" opens the
       phone's own. A file can have up to 64 MB; a picture is made smaller by
       itself.
     - Should the camera view close while you choose, the file is in your tour
       all the same, and the page says so: start creating again, and place it
       from the list.
     - A file that no item uses is kept on this phone, not in the saved tour.
     - The ring follows a mesh the phone builds of the surroundings from its
       depth sensor, easing over the surface and lying flat to it. The mesh is
       never drawn, so pins behind it stay visible.
     - Where there is no mesh (a phone without depth, the first seconds,
       gaps), the ring falls back to the phone's own surface detection.
     - A troubleshooting recording samples depth more sparsely, so its mesh is
       thinner; `?mesh=0` turns the mesh off.
   - **"Take a photo"** places the camera frame where you stood.
   - Placing needs only the GPS alignment, never the code: it works anywhere
     along the walk, also before the code is measured or after its print size
     changed.
   - **Stations:** each new item joins the nearest station whose
     radius (25 m at first) reaches where it lands, else starts a new one
     there. "New station here" makes
     the next one start its own station even within that radius (for places
     closer together than any radius can separate); a second tap cancels it.
   - **Changing an item:** a tap on any item you see selects it. A card names
     it, with its distance. A ring lies under it on the ground.
     - **Your fingers** change it at once, anywhere on the screen beside the
       card. What an item cannot do has no part on the ring and no hint.
       - One finger moves it over the ground.
       - Two fingers do one thing until you lift them: twist to turn it (by
         half of your twist), pinch to size it, or slide both up or down to
         set its height. Lowered onto the ground it rests there; pushed on,
         it goes into the ground, and visitors do not see what is under it.
       - The ring does the same with one finger: its knob turns, its dots
         size, and the handle beside it sets the height.
       - A hint names a gesture until you have used it once. The value that
         changes stands at the item, and the card fades while you hold it.
       - Each time you let go is one change, and "Undo" below the card takes
         it back. A change that cannot be made is said in words, and the item
         is back where it stood.
     - **"Edit"** opens a sheet over the lower part of the screen with the
       item's texts, its size and how it is shown, as the desktop editor has
       them. The item stays selected and in view while you change it.
       - Each change is in the tour at once, and the line at the sheet's foot
         says so. A text that is too long stays in its field, marked, until
         you shorten it.
       - Drag the sheet by its upper edge to see more of it or of the scene.
         "×" closes it, and so does letting it go at the lower edge.
     - **"More"** has "Move to the ring" - for a photo, a sign or a model as
       well as a pin, which keeps facing the way it faced - and "Delete". What
       hangs, or was raised by more than 0.3 m, keeps its height over the
       ground; what stands is put on it.
     - "×" on the card, or a tap on nothing, goes back to placing.
   - **Changing a station:** the line above the buttons names the station you
     stand in. A tap on it opens the same sheet with the station's name,
     description and radius; the sheet of an item leads there too, by the
     station's name at its top. While you move the radius, the ring on the
     ground shows it. "×" goes back to placing.
   - **"Undo"** takes back the last delete, the last move (the item stands
     again where it stood, as if it had never been moved), the last change made
     with your fingers or in the sheet, or the last automatic change of a
     code's saved position together with the pins and stations it moved, and
     says which ("Undo:
     delete "Gate"", "Undo: move the photo", "Undo: the size of "The arch"",
     "Undo: the code's improvement"). It stays until something else changes the
     tour; for a move it also goes when the AR visit ends.
   - **"Done"** ends the session and writes the tour file. A creator who
     measured and then left AR finishes from the page instead, with "Finish
     and save your changes" below the step (it reads "Finish - rebuild the
     zip" once nothing is left unsaved).
6. **Put the saved tour in place.**
   - **The rebuilt zip:** the page rebuilds the archive in the browser and
     saves it to the phone by itself; "Save the tour zip again" saves it once
     more. It holds the original entries byte for byte, plus `qr/<id>.json`
     (the measured code's pose), `tour.json` (the placed objects, with GPS
     positions and rotations against north) and the captured photos under
     `content/`. Large archives take a while; the panel shows the progress.
   - **Replacing the hosted zip:** overwrite the file at the same link; the
     page shows the recipe for each provider.

A "Storage" section below the steps explains the local copies the viewer keeps
(up to five opened tours, revalidated automatically) and holds the clear-cache
control.

## The visitor's screen

**The start page** (prototype: `public/prototypes/visitor-4-one-tap/`)

- It leads with the tour's name (the manifest's `title`, which the creator's
  poster title becomes at the Finish), a line counting its places, one of its
  photos when it has one, and one round button low on the screen, "Start the
  tour", with one line under it saying what the next tap does.
- A browser that has not decided on the location asks for it first, so the
  button counts "1 of 2" and "2 of 2".
- What the tour needs (camera, location, nothing uploaded, no account) is
  behind "What happens?".
- "Make your own tour" opens the setup in a new tab. The card at the end of a
  walk offers the same link, and its tap also leaves AR.
- A phone that cannot run AR gets a "Copy link" button instead, to open the
  tour on one that can. On a computer-sized screen the same link is also shown
  as a code beside it, "Scan with your phone"; the code follows the window
  when it is widened or narrowed.
- The page is paper-coloured on every device; held sideways, the name and the
  button sit side by side.
- The tour's archive streams in while the start page shows. A visitor gets no
  thumbnails; the tour appears in AR.

**In AR** (prototype: `public/prototypes/scan-1-centre-card/`)

- A card in the middle of the camera view asks for the printed code, with the
  visitor's status sentence on it; it closes by itself once the code is read.
- Nothing is placed until the phone has recognised the hung code. After 10 s
  without a lock the page offers "Continue with GPS only (less accurate)" at
  the bottom.
- Once the code locks and its votes have corrected the placement, the tour's
  `tour.json` content appears: pins as labels, photos as planes at their
  capture spots. The frames a recording captured by itself are debug data: a
  visitor never sees them.
- A tour whose zip carries no measured code is placed by GPS at once, and says
  so.

**A tour that is not finished yet** is a zip hosted before its first Finish:
one without `tour.json` (a recording), or one without stations (the starter
zip, whose `tour.json` is empty but for its new id). Its start page says "This
tour is not finished yet.", with the tour's contact when it names one, and
offers no Start: no location is asked for, no AR session opens, and the page
stops downloading the file, of which a visitor reads nothing.

**A sample station tour** ships with the app:
`/tour/samples/marienplatz-tour.zip` (three stations at Marienplatz in Munich,
a knight, a choice, an arch). Open it with
`/tour/?qr=<that URL>&relocate=here` to try it anywhere: the test switch moves
its stations to your first GPS fix, in memory only
(`scripts/build-sample-tour.mjs`, `src/tour-relocation.ts`).

## Splat packages

A **splat package** is the zip the splat page (`splat/index.html`)
saves: a walk as Gaussian splats, one per piece ("stretch") that was trained at
once. A walk of up to 90 m is one piece, unless the
phone's tracking jumped on the way.

- `splat-package.json`, the manifest: the format's name and version, who
  trained it, the walk's numbers, and per stretch its place along the walk,
  its verdict and its file. Each saved splat lists the positions it trained on (recorded or
  corrected). One in an older file also lists its version (first or sharper),
  and a sharper one whose positions were not noted leaves `positions` out.
- `run-log.txt` holds the current run's log when saving begins, in UTF-8.
  It also describes the device, its browser and graphics card, and when the
  training ran.
- `line`, in the manifest: where the camera went and which way it looked,
  about a point per metre, in unbroken pieces (a tracking jump ends one). A
  splat looks right only from near this line. **It tells where somebody
  walked**, so a package is as personal as the walk itself; it holds no
  place on the earth, only metres in the recording's own frame.
- `stretches/01.ply`, `02.ply`, ...: one splat per stretch, in the common
  binary PLY layout, or as an SPZ (`01.spz`) in its place, about an
  eighth of the size and the same to the eye, wherever one can be made. Positions are metres in the recording's own frame, y
  up.
- `measurements`, in the manifest's stretch: the lines and areas measured with the Recorder in this
  part of the walk, where the splat shows what was measured, with their lengths and errors. Only
  there where something was measured. It raises no version: a page that does not know it opens the
  file and passes over it. The files for an editor do not have them.
- `poses.json`: the camera of every photo that was used, for other
  programs (`src/splat-live/poses-file.ts.md`).
- A file without splats says so (`placeholder: true`): the practice runs of
  earlier versions saved such ones. It is refused.
- The format is `version: 1`, and `version: 2` with an SPZ in it, which pages from before
  it refuse as too new. A file of version 0 opens too; it has no line.

`src/splat-view/read-splat-package.ts` is the one module that reads it;
`src/splat-view/splat-package-format.ts` holds the names and types it shares
with the writer. `src/splat-view/splat-layer.ts` draws its stretches with
Spark (`@sparkjsdev/spark`), loaded only when the first one is added. The
page below opens packages; `splat-view-check.html` is a test page.

## The page that makes a splat (`/splat/`)

It turns a recording from the Recorder app into a Gaussian splat on the device's own
graphics card, in a browser with WebGPU, on a phone or a computer; nothing is uploaded,
and the page loads nothing from another host. The start page of the site links to it. It
is built with this package and moved to its address by the site build
(`scripts/splat-pages-deploy.mjs`); the dev server has it at the same path, and the site
forwards the page's older addresses to it. In this package's docs it
is "the live page".

**The start page begins with the scan.** On a device with AR its main way is "Start scanning",
which opens the Recorder as a scan for a splat (`/recorder/?for=splat`) in the same tab;
"I have a recording or a splat" beside it opens a file. A phone that can scan but not
make the splat is told so before the scan. Without AR the main way is "Open a zip file", and
the page says where one can scan. A splat of an earlier visit that waits to be saved comes before all of this.

**A scan of this phone comes by itself.** "Continue" in the Recorder opens the page with
`?scan={id}`, and the splat starts without a tap and without a file dialog. The Recorder leaves a
copy of the recording in the browser's private storage for that, after it is safe in the
person's own file (`storage/scan-handover` of the framework).

- It starts by itself once: only for this address, only at the first try, and only where no
  splat of an earlier visit is there or may be there. Every other time it waits for "Make the splat".
- **A splat that was never saved comes first.** The card says that a new scan waits; it starts at a tap
  once the splat is saved, or at a tap that says it lets the splat go. Where the chosen file could
  not be written the splat counts as not saved, although a download was started instead.
- A visit without the address finds the scan too, also days later, with "Remove this scan". A
  browser that cannot make splats offers "Share the recording" instead.
- Where the copy is missing or damaged the page opens the person's own file again, by itself where the
  browser remembers it, else with the file dialog.
- **The copy goes in three cases:** the splats of all its pieces were saved, a newer scan is complete,
  or the person removed it. The file the person saved is never touched.
- A scan that never became a file waits in the Recorder; the start page says so.

It is one 3D view from the first moment: it opens on the recording's first photo, then shows the start splats, then the splat as it gets
sharper, and one can look round in it all the time; after a double tap on a thing one finger
turns round it. A splat takes 15,000 steps, about 12 minutes on a new phone,
and ends by itself. "Pause" holds it as long as one likes, then "Continue" goes on
and "Good enough" ends it for good after 300 more steps. At the end there is "Save"
(a splat package, above). A run of one splat that had to stop early
still saves the newest one it showed; that file says that it has no score.

- **"Make it sharper"** is a quiet button in the card once a splat is finished, also after "Good
  enough" (then "at least" so many), with its minutes at this device's own speed. It goes on to step 30,000 with the same
  photos; in one room that gave 1.5 dB more on photos it never saw.
  - **The first splat stays,** in memory and in the browser's storage, until both splats are saved.
    Saving one of them lets go of nothing: the page says that the other one is still here, and shows
    that one after a reload. One that is not stored has to be saved before the page is closed, and the
    page says so.
    A crash, a failed card, a full storage or a reload never leave less than that one.
    A sharper splat that cannot be read back just now, and either one that cannot be shown, is told of and stays, until a new longer run
    or another recording takes its place.
  - It can be paused and ended early like the first run. After a reload the page offers to go on,
    or the first splat. If it fails, the page says so and shows the first splat again.
  - At the end the sharper splat is shown only if it scored higher on the photos that neither run saw;
    else the first one stays shown, and the page says so. The buttons "First" and "Sharper" in the card
    turn the picture to either. "Save" and "Export splat" take the one that is shown and say which.
    The log has both scores.
  - It is not there while the first splat could neither be stored nor was saved: the page then says that it comes
    with the save. Nor for a walk of several splats (the page says so), nor where the photos are gone: after the save of a splat
    of an earlier visit.

- **A long walk becomes several splats,** one for each piece of up to 90 m, made one after the
  other by themselves, each with its own whole training, photo positions and score.
  - Once the recording is read the page says how many, and how long they take, from what this
    device took before, else from a guess, corrected after the first. "Make all" starts them,
    "Only the first" makes that one. Nothing is calculated before.
  - The ring and the minutes are those of the whole walk. The picture shows the splat that is
    being made and goes on to the next; finished ones do not stay in it.
  - "Good enough" ends the splat it is at and goes on with the next. "Save now", in the card
    while it is paused, saves those that are finished; the run goes on.
  - "Save" makes one zip with all of them, which the page opens whole. One that could not be
    made is left out, named in the zip and on the card, and the others go on.

- **One round control** shows a ring of progress and the minutes left, measured from
  the last minute of work. The words above it fade while it trains and come back at a
  tap on the picture: the page has to stay open and in front.

- **A line of the walk** through all that is finished stands above the control once the run is
  over, and while it is paused with a finished splat: the same as for a saved splat (below). It is
  gone while the page calculates; "Back to start" leads back to the first photo.

- **Lines measured with the Recorder** lie over the splat, each with its length, while it trains and in a
  saved one. They are drawn over whatever is in front, and move with the photos where these have corrected
  positions. "Hide measurements" in the card takes them out of the picture; it is only there when
  something was measured. Of a walk of several splats each shows the lines measured in its part.

- **"Export splat"** beside Save, once the run is over, also early: the splat as one file
  for an editor such as SuperSplat, an SPZ (small) or a PLY (full), named after the
  recording. Several splats become one, each thing from the splat that saw it best; above
  256 MB on a phone and 768 MB on a computer they stay one file each, in a zip. It is turned 180 degrees about z against the splat in the zip, because
  editors turn it back. It is not a save: that zip alone holds the walk, the poses and the
  log.
- Where no SPZ can be made, the zip holds the PLY, and the log says why.
- It trains with a changed copy of Splat.js in `src/splat-live/splat-js/`
  (`trainer.js.md` lists the changes).
- **Switches, everything on without them:** `discs=0` (the library's round start
  splats), `small=0` (full-size photos from the start), `steps=0` (usual step
  sizes), `round=0` (splats may get so flat that they draw lines from the side),
  `far=0` (leave out what is beyond the depth readings' reach), `early=0` (build
  the graphics programs only once the training begins, not as soon as a recording is chosen). `positions=recorded`
  trains on the positions as recorded, whatever is stored. The log names them.
  With `beside=ar`, a tap after the first step measures picture rate, tracking
  and training speed during five 90-second parts of an AR session and puts the results in the log. Its run
  goes on until "Good enough".
- **Who can make one:** a browser with WebGPU that gives the page a graphics
  adapter with memory for at least a few small photos. A phone, a tablet or a headset
  trains with smaller settings; the log says whose ran.
- **`trainer=phone`** gives the phone's settings to any device, and only with it these
  change them (a value outside its range counts as not given):
  - `steps`, training steps per piece: 500 to 30000, else the usual 15,000;
  - `splats`, most splats per piece: 50000 to 400000, default 250000;
  - `photomb`, memory for the photos in MB: 100 to 700, default 400;
  - `metres`, length of a piece trained at once: 10 to 180, default 90;
  - `photos`, most training photos per piece: 40 to 300, default 300. A
    piece with more is thinned evenly.

  What each default rests on: `src/splat-trainer/trainer-defaults.ts.md`. The rule that cuts
  a walk into pieces and its values are the framework's (`ar/walk-windows`,
  `ar/walk-window-settings`), so that other apps get the same pieces.

- **The photos' positions are corrected first,** and training starts once that is
  done. The page takes them from the first of these that has them for exactly these
  photos, and the log names it:
  - the recording's own `photo-positions/1.json`, which the Recorder can add;
  - what this browser calculated before for the same recording (the 20 used last are
    kept; the recording itself is never changed);
  - the calculation ("Lining up the photos"), which
    takes minutes on a phone.

  Where none can be used it trains on the recorded positions, and the log says why.
  A saved splat trained on corrected positions carries them in the same file, with
  the lens.

- Training rests while the view is moved: one graphics card does both.
- **A crash, a reload or a closed tab does not lose the run.** The photos it trains on and
  its newest splat are kept in the browser's private storage, the splat about once a
  minute, until it is saved. Before the first one is stored there is nothing to come back
  to. The next visit shows it at once:
  - Of a long walk every finished splat is there, the one in progress goes on, and those that
    were not begun are made from the recording, which is stored until then. "Save now" is
    there too.
  - "Go on" trains from there to the end of the plan; the recording is not asked for again.
  - "Good enough" keeps that splat as it is, without any calculation, and goes on with the
    next where there is one. It is the main button once
    the page stopped twice without a newer splat in between.
  - "Open another zip file" lets go of it once that is a recording with a splat of its own. A
    saved splat only covers it: "Back to start" brings it back. So does a recording chosen
    then: the run is shown first, and the next choice opens the recording.
  - A run that was over and never saved comes back with "Save".

  One run is kept, for one tab at a time. "Save" deletes it; an export does not. Where the
  browser cannot store it, the page says that a crash would lose it, and the log why
  (`src/splat-live/run-keeper.ts.md`).

- The last logs stay on the device too, for "Copy log", and so do the calculated
  positions of the photos.
- **It opens a saved splat too:** the one button on the start screen, or a dropped file, takes a
  recording or a splat package and tells them apart by itself. A saved splat needs no
  calculation and no WebGPU, only WebGL 2, and is loaded near the walker: at most 2 stretches at once on a phone and 5 on a
  computer, or N with `stretches=N`. How many a phone can hold was not measured yet. One finger looks round and, held still, goes ahead; two fingers move sideways and
  closer; a double tap turns round a spot. A line of the walk is at the bottom: its button goes along by itself, its slider goes to any
  place; a touch on the picture stops the walk and looks round freely from there. A file without a usable line has
  none and is seen from outside. A browser without WebGPU hears that it
  cannot make splats once a recording is chosen.

## What the transport does

- Accepts a pasted share link or direct URL to a hosted `.zip`, or a
  `?qr=<payload>` launch parameter (the full dispatch contract of the
  framework's `buildQrLaunchUrl`: raw, dictionary, GitHub-template, and
  bare-name forms).
- Normalizes provider share links to their raw-download forms
  (framework `storage/share-link`).
- Opens the archive with `openRemoteArchive`: range streaming where the host
  supports it, a fallback where it does not, a Cache API copy warmed in the
  background (LRU-bounded, revalidated by ETag/Last-Modified/size on the next
  visit), and offline serving from that copy.
- Uses `gps-plus-slam-app-framework/ar/tour-integrity` for links and files.
  When a manifest is present, the viewer checks the directory at open,
  hashes each entry it reads and checks complete copies before caching.
  Signed tours use the framework's default tour context.
- Renders a progressive gallery: the entry list appears as soon as the
  central directory streams in, and images follow as their bytes arrive. A
  live stats panel shows bytes fetched vs archive size, request count, and
  cache vs network.

### Provider support (verified 2026-08-25)

- **GitHub (raw.githubusercontent.com)** serves Range and CORS anonymously:
  works.
- **Dropbox / OneDrive:** the rewritten content-host URLs serve Range; see
  `../GpsPlusSlamJs_AppFramework/src/storage/share-link.ts.md` for forms and
  caveats.
- **Google Drive:** the keyless host answers browser fetches with 403
  (`Sec-Fetch-Site`), so the viewer routes Drive links through the site
  worker's CORS proxy (`/api/drive-proxy`, see `../GpsPlusSlamJs_SiteWorker/`)
  automatically. Public files stream with Range support, no key needed. An API
  key (`googleDriveApiKey`) remains a supported alternative for consumers
  without the proxy.

## Development

```bash
pnpm install
pnpm dev          # http://localhost:5187 (port registry: ../docs/dev-server-ports.md)
pnpm test         # full gate (format, lint, checks, typecheck, unit, e2e)
pnpm run test:unit
pnpm run test:e2e
```

### Module map

Every module has a sidecar `.md` next to it. In `src/`:

- `main.ts`: the composition root
- `mode.ts`: the split between the creator's and the visitor's page
- `wizard.ts`: the setup's steps
- `creator-setup.ts`: measure, place, finish. The ring uses
  `gps-plus-slam-app-framework/ar/mesh-surface`.
- `visitor-screen.ts`: the start page and its location request
- `scan-gate.ts` and `viewer-placement.ts`: the visitor's gate and placement
- `content-placement.ts`: the `tour.json` records and their rendering
- `tour-flow.ts`: the status line
- `editor/` and `editor3d/`: the desktop editor and its 3D view. They use the
  workspace's globe package (`gps-plus-slam-globe`). `app-bundle.test.ts`
  builds its editor blocks with Vite and fails if the build holds two copies
  of three.
- `characters/`: what the character maker (`theater-skeleton.html`) cuts, checks
  and keeps in its library on the device. `characters.html` only leads there. A character is handed on as one PNG that shows all its poses, with
  its record inside (`characters/character-exchange.ts` says in which forms).
  It takes a sheet of four drawings, of two rows of four, or one of
  4 x 4 (`characters/sheet-grid.ts`), whose last eight (strike to defeated)
  are kept but not played yet: `action` of `characters/character-library.ts`
  gives one of them. The maker and the theater share the framework's
  `utils/cut-background` for plain backgrounds.
- `theater-document.ts` and `theater/`: a scene that a person acts out with
  the phone, take by take, and `theater/scene-store.ts`, which keeps the
  scenes and their takes on the device: a scene is a `play.json`, in which
  takes are recordings and clips say what of them plays when
  (`theater/play-file.ts`), and a folder for each take. Every second goes
  from the scene to a recording and back in one place (`theater/clip-time.ts`).
  `theater/scene-export.ts` makes a file
  of a scene and `theater/scene-import.ts` a new scene of such a file.
  Who speaks when is found in the loudness of a take
  (`theater/speech-blocks.ts`). A speech can be moved with all that comes
  after it or only with its own character, or cropped (`theater/speech-moves.ts`, on the lanes of
  `theater/speech-lanes.ts`): only the clips change, never a recording. One
  tap makes all pauses short that are too long (`theater/pause-tidy.ts`). A rest
  that lasts another time is filled with the quiet of its own take
  (`theater/rest-sound.ts`), and its figure stands still in it
  (`theater/rest-motion.ts`). A finger does that on the open strip
  (`theater/timeline-strip.ts`, `theater/speech-editor.ts`), which has a zoomed
  view of its own (`theater/strip-view.ts`), and hears each change at once.
  `theater/start-page.ts` shows the scenes and goes from one to another
  (`theater/scene-cards.ts`). A figure stays on the stage from its first take to the
  end of the scene (`theater/actor-path.ts`). A person can put it elsewhere
  by hand at any moment of the scene (`theater/pins.ts` plays that,
  `theater/pin-editor.ts` sets it), with the gestures of `ar-edit/`
  (`theater/figure-hand.ts`). A picked take can be gone on from at the play head: what came
  after is acted anew, and the old take is only shortened, never written over
  (`theater/joint.ts`). `theater/voice/` makes a character's voice from a
  recorded one, in a worker (`voice-workshop.ts` is its entry), as it is
  chosen in the sheet of that character (`theater/character-sheet.ts`).
  Below it the strip shows who speaks when (`theater/sound-shape.ts`), to jump
  there and to mute others (`theater/mutes.ts`). A scene with takes is put down
  by its ghosts (`theater/stage-aim.ts`).
  A take can keep the way of a small figure that was led like a puppet
  (`theater/puppet-walk.ts`, in the mesh of `theater/room-mesh.ts`) beside that
  of the phone: `theater/led-track.ts` has its files, `theater/led-figure.ts`
  plays it. Whoever records a figure below 1 m on the theater page leads it with
  the phone while they speak (`theater/figure-lead.ts`), and sees it walk, duck
  and jump onto the furniture. The phone's depth gives the mesh of the room
  (`theater/room-depth.ts`); without it the figure stands on what the hit test
  sees below the hand, or on the floor (`theater/room-around.ts`).
  A play can have figures of its own (`theater/own-figure.ts`): each has a
  height, a crown and a neck in the `play.json`, and its picture in the folder
  of the scene, which never changes. `theater/add-actor.ts` adds one from a
  picture or from the character maker's library, with the back that was drawn
  there. The page on
  which a person puts a play's cast together before AR is
  `theater/cast-page.ts`, with its rules in `theater/cast-editor.ts` and its
  words in `theater/cast-view.ts`. Whoever has only one picture nods and
  stretches with the voice (`theater/talk-motion.ts`), and one whose picture is
  lost is an outline with its name (`theater/own-looks.ts`).
  A play can have a text, which is typed or pasted on that same page
  (`theater/text-page.ts`, `theater/text-editor.ts`); names that nobody has are
  settled by `theater/text-speakers.ts`. A take runs along with it on a page of
  the script (`theater/script-page.ts`). The others speak when their line comes
  (`theater/script-voices.ts`, `theater/script-stage.ts`), and keeping the take
  moves them to those times (`theater/script-times.ts`). Who was recorded
  before the text came is told before the take (`theater/script-ready.ts`).
  `theater/script-text.ts` reads the text, `theater/script-ids.ts` keeps the
  lines' ids over an edit, `theater/script-turns.ts` says whose turn it is
  (with `theater/script-pace.ts`, `theater/script-follow.ts` and
  `theater/voice-span.ts`), and `theater/script-take.ts` says what a take
  stores of it.
  `theater.html` (`/tour/theater.html`) is the page,
  `theater/theater-director.ts` runs it.
- `checks/character-try-out/`: `character-try-out.html`
  (`/tour/character-try-out.html`, linked from nothing), a prototype page on which
  a person sees how a character of this device looks and moves in the theater,
  with a finger, with the phone or in a small play. Its `NOTES.md` compares the
  three. With `?play=skeleton` it plays the small play with figures that their
  skeleton bends (`theater/figure-acting.ts`, `theater/walked-way.ts`), and a
  switch draws them as the theater does now.
- `checks/theater-puppet/`: `theater-puppet.html`
  (`/tour/theater-puppet.html`, linked from nothing), a page to feel how it is
  to lead a small figure through the room like a puppet.
- `checks/theater-skeleton/`: `theater-skeleton.html`
  (`/tour/theater-skeleton.html`), the character maker, which the Tour Editor
  opens in a dialog (`characters/maker-frame.ts`). On it a person puts the points of a figure's rough skeleton where they belong, while
  copies of it walk, talk, strike and turn beside it. It opens a drawn
  sheet with all its drawings, saves it at once as a character of the
  device, holds the library of those characters, and bends those that have the stance of
  the first one (`theater/stance.ts`). A drawing that came out badly can be left
  out of the character and taken in again, and while the picture is open it can be
  cut with other settings. What it rests on is made to last:
  `theater/skeleton.ts` has the points and their rules,
  `theater/skeleton-guess.ts` makes the first one, `theater/held-guess.ts` finds
  what its hands hold, which stays stiff and moves with the hand,
  `theater/kept-skeleton.ts` keeps them, `theater/figure-skin.ts` lays one connected mesh over the picture,
  `theater/figure-bend.ts` bends it, `theater/figure-poses.ts` is the table of
  movements, `theater/figure-walk.ts` makes the walk from its feet with the rhythm
  of `theater/figure-gait.ts`, `theater/step-guess.ts` and `theater/step-skin.ts`
  make the sheet's drawing of a step walk where it is seen from the side, `theater/figure-player.ts` plays them as far as the figure bears
  it, and `theater/posed-figure.ts` draws it. The theater does not use them yet.
- `theater/soft-cut.ts` lets a figure go over a cut in its recording unseen;
  `soft-cut.html` (`/tour/soft-cut.html`, linked from nothing) shows it, to be
  judged by eye.
- `splat-live/`: the page that makes a splat, with a changed copy of Splat.js's trainer.
- `splat-trainer/`, `splat-view/` and `splat-viewer/`: its parts that read a
  recording and prepare a run, read and draw a saved splat, and walk through it

### Third-party licences

The build serves the licence of every third-party package it bundles, workers
included, from `third-party-licenses/`: `<name>-LICENSE.txt`,
`<name>-NOTICE.txt` where the package has a NOTICE, and `NOTICE.txt`, this
package's `NOTICE` followed by the list of libraries. All of it is generated
from the bundle by the plugin every app shares (`scripts/third-party-licences.mjs`
at the repository root), which fails the build for a package without a licence
file. `src/app-bundle.test.ts` compares the served files with the packages in
the app's chunks.

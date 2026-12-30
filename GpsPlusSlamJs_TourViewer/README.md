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
       well as a pin, which keeps facing the way it faced - and "Delete".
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

A **splat package** is the zip the splat pages (`splat/index.html`, `splat/old/index.html`)
save: a walk as Gaussian splats, one per piece ("stretch") that was trained at
once. A walk of up to 90 m is one piece, unless the
phone's tracking jumped on the way.

- `splat-package.json`, the manifest: the format's name and version, who
  trained it, the walk's numbers, and per stretch its place along the walk,
  its verdict and its file. Each saved splat lists its version (first or
  sharper) and the positions it trained on (recorded or corrected); a sharper
  one whose positions were not noted leaves `positions` out.
- `run-log.txt` holds the current run's log when saving begins, in UTF-8.
  It also describes the device, its browser and graphics card, and when the
  training ran; the save dialog says so. Practice runs have no log.
- `line`, in the manifest: where the camera went and which way it looked,
  about a point per metre, in unbroken pieces (a tracking jump ends one). A
  splat looks right only from near this line. **It tells where somebody
  walked**, so a package is as personal as the walk itself; it holds no
  place on the earth, only metres in the recording's own frame.
- `stretches/01.ply`, `02.ply`, ...: one splat per stretch, in the common
  binary PLY layout. The live page saves an SPZ (`01.spz`) in its place, about an
  eighth of the size and the same to the eye. Positions are metres in the recording's own frame, y
  up.
- `poses.json`, from the live page: the camera of every photo that was used, for other
  programs (`src/splat-live/poses-file.ts.md`).
- A practice run saves the same zip without splats; it says so
  (`placeholder: true`) and a viewer refuses it.
- The format is `version: 1`, and `version: 2` with an SPZ in it, which pages from before
  it refuse as too new. A file of version 0 opens too; it has no line.

`src/splat-view/read-splat-package.ts` is the one module that reads it;
`src/splat-view/splat-package-format.ts` holds the names and types it shares
with the writer. `src/splat-view/splat-layer.ts` draws its stretches with
Spark (`@sparkjsdev/spark`), loaded only when the first one is added. The
viewer page below opens packages; `splat-view-check.html` is a test page.

## The page that makes a splat (`/splat/`)

It turns a recording from the Recorder app into a Gaussian splat on the device's own
graphics card, in a browser with WebGPU, on a phone or a computer; nothing is uploaded,
and the page loads nothing from another host. The start page of the site links to it. It
is built with this package and moved to its address by the site build
(`scripts/splat-pages-deploy.mjs`); the dev server has it at the same path, and the site
forwards `/splat/live/` and the addresses under `/tour/` to it. In this package's docs it
is "the live page".

It is one 3D view from the first moment: it opens on the recording's first photo, then shows the start splats, then the splat as it gets
sharper, and one can look round in it all the time; after a double tap on a thing one finger
turns round it. A splat takes 15,000 steps, about 12 minutes on a new phone,
and ends by itself. "Pause" holds it as long as one likes, then "Continue" goes on
and "Good enough" ends it for good after 300 more steps. At the end there is "Save"
(the trainer page's package, with a smaller splat file). A run of one splat that had to stop early
still saves the newest one it showed; that file says that it has no score.

- **A long walk becomes several splats,** one for each piece of up to 90 m, made one after the
  other by themselves, each with its own whole training, photo positions and score.
  - Once the recording is read the page says how many, and how long they take, from what this
    device took before, else from a guess, corrected after the first. "Make all" starts them,
    "Only the first" makes that one. Nothing is calculated before.
  - The ring and the minutes are those of the whole walk. The picture shows the splat that is
    being made and goes on to the next; finished ones do not stay in it.
  - "Good enough" ends the splat it is at and goes on with the next. "Save now", in the card
    while it is paused, saves those that are finished; the run goes on.
  - "Save" makes one zip with all of them, which the viewer opens whole. One that could not be
    made is left out, named in the zip and on the card, and the others go on.

- **One round control** shows a ring of progress and the minutes left, measured from
  the last minute of work. The words above it fade while it trains and come back at a
  tap on the picture: the page has to stay open and in front.

- **A line of the walk** through all that is finished stands above the control once the run is
  over, and while it is paused with a finished splat: the same as for a saved splat (below). It is
  gone while the page calculates; "Back to start" leads back to the first photo.

- **"Export splat"** beside Save, once the run is over, also early: the splat as one file
  for an editor such as SuperSplat, an SPZ (small) or a PLY (full), named after the
  recording. Several splats become one, each thing from the splat that saw it best; above
  256 MB on a phone and 768 MB on a computer they stay one file each, in a zip. It is turned 180 degrees about z against the splat in the zip, because
  editors turn it back. It is not a save: that zip alone holds the walk, the poses and the
  log.
- Where no SPZ can be made, the zip holds the PLY, and the log says why.
- It trains with a changed copy of Splat.js in `src/splat-live/splat-js/`
  (`trainer.js.md` lists the changes); the older page keeps the original.
- **Switches, everything on without them:** `discs=0` (the library's round start
  splats), `small=0` (full-size photos from the start), `steps=0` (usual step
  sizes), `round=0` (splats may get so flat that they draw lines from the side),
  `far=0` (leave out what is beyond the depth readings' reach), `early=0` (build
  the graphics programs only once the training begins, not as soon as a recording is chosen). `positions=recorded`
  trains on the positions as recorded, whatever is stored. With `trainer=phone` the trainer page's
  limits work too, `steps=` for a shorter or longer run among them. The log names them.
  With `beside=ar`, a tap after the first step measures picture rate, tracking
  and training speed during five 90-second parts of an AR session and puts the results in the log. Its run
  goes on until "Good enough".
- **The photos' positions are corrected first,** and training starts once that is
  done. The page takes them from the first of these that has them for exactly these
  photos, and the log names it:
  - the recording's own `photo-positions/1.json`, which the Recorder can add;
  - what this browser calculated before for the same recording (the 20 used last are
    kept; the recording itself is never changed);
  - the calculation ("Lining up the photos", the same as on the trainer page), which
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
  calculation and no WebGPU, only WebGL 2, and is loaded near the walker as on the viewer page
  (`stretches=N` works here too). One finger looks round and, held still, goes ahead; two fingers move sideways and
  closer; a double tap turns round a spot. A line of the walk is at the bottom: its button goes along by itself, its slider goes to any
  place; a touch on the picture stops the walk and looks round freely from there. A file without a usable line has
  none and is seen from outside. A browser without WebGPU hears that it
  cannot make splats once a recording is chosen.

## The older splat page (`/splat/old/`)

It turns a recording from the recorder app into one Gaussian splat of the walk,
on the device's own graphics card; the recording is
never uploaded. Only the start screen of the page above links to it,
and it is not for search engines. It loads Splat.js from jsDelivr. In this package's docs
"the trainer page" is this one.

- **Who can use it:** a browser with WebGPU that gives the page a graphics
  adapter. Nothing else is refused beforehand but an adapter that allows too little
  memory for even a few small photos. How much graphics memory
  is free no browser tells: when it runs out,
  the page tries that place once more with less (see below).
- **On a phone, a tablet or a headset** it trains with smaller settings. The
  log says which ran ("settings: phone" or "settings: computer").
- **To try other settings:** `/splat/old/?trainer=phone` gives the phone's
  settings to any device. Added to that address, these change them
  (a value outside its range counts as not given):
  - `steps`, training steps of the first version, per piece: 500 to 30000, default 3000;
  - `splats`, most splats per piece: 50000 to 400000, default 250000.
    With fewer than about 3400 steps a piece gets no splats beyond those
    it starts with, so this only limits the start;
  - `photomb`, memory for the photos in MB: 100 to 700, default 400;
  - `metres`, length of a piece trained at once: 10 to 180, default 90;
  - `photos`, most training photos per piece: 40 to 300, default 300. A
    piece with more is thinned evenly. Many photos in little memory are made
    smaller, and where even that is not enough, fewer are taken.
- **One recording gives one splat.** A longer walk is trained in pieces of up to
  90 m, one after the other, and cut where the phone's tracking jumped: longer
  pieces have to share the memory among more photos and come out softer. The page
  still shows one picture, one verdict, one time left and one file, and names a
  part of the walk by its metres only. The verdict is that of all held-out photos
  together; a part that is a class below it is said to be softer.
- **When a piece fails** (out of memory, the graphics card lost, a crash) it is tried once more by itself, with half the memory for photos, half
  the splats and at most 150 photos. If that fails too, the rest is the splat,
  the missing part is dotted on the walked line, and a button tries it again.
  One that reaches the time limit keeps the splat it has by then, at best as weak.
- **A first version soon, a sharper one on request:** every piece first trains
  3000 steps, on a phone and on a computer. When all are done the page offers
  "Make it sharper" for the whole walk, with the minutes it will take, worked out
  from what the first version took on this device. It trains from the start again
  with 8000 steps a piece on a phone, and with 150 per photo (8000 to 30000) on a
  computer. The first version stays to look at and to save; a slider compares the
  two, and until one is chosen the first one goes into the file. A sharper run
  that is stopped, fails or runs out of time or memory changes nothing about it,
  and where only a part of it fails, the first version stands in there. The gain
  is small and often not visible. A walk that came out not good enough is trained
  again instead, after a question. With `steps` of 8000 or more nothing sharper is
  offered.
- **On trial, corrected positions:** `/splat/old/?positions=exact` (with `trainer=phone`
  or without) corrects where the photos were taken, and the bend of the lens, before
  a sharper version trains: the stage "Lining up the photos". The first version never
  waits for it. It takes seconds to minutes, at most 3 minutes or 3 s per photo, and
  the page tells no time left that would leave it out. Where the result cannot be
  used the piece trains on the recorded positions, and the log says why.
- **What a trial brings back:** "Copy log" at the top of the page copies
  what the run did as text: the settings, the graphics card, the times, the
  speed for each half minute, the sharpness, the saving and why anything
  stopped. It starts with the local date, time, UTC offset and trainer
  switches. It names no file, photo or place. The same button includes up
  to five logs stored when the page opened, newest first. Before a run
  it copies those alone, so a log can be recovered after a crash. On a
  refused device its browser and graphics card lines come first.
- **Without a graphics card:** `/splat/old/?trainer=practice` runs a
  scripted practice trainer that draws pictures instead. `memory=<n>` lets piece
  n fail twice, `sharpermemory=<n>` its sharper version, `lost=<n>` once,
  `poor=1` makes the walk not good enough, and `positions=exact` shows the stage that
  lines up the photos.
- The code is in `src/splat-trainer/`; the settings and what each rests on
  are in `src/splat-trainer/trainer-defaults.ts.md`. The rule that cuts a walk
  into pieces and its values are the framework's (`ar/walk-windows`,
  `ar/walk-window-settings`), so that other apps get the same pieces.

## The splat viewer page (`/splat/view/`)

It opens a saved splat package (chosen or dropped, never uploaded) and lets a
person walk through it: along the recorded line, at the recorded height,
looking where the camera looked. It runs on phones and computers.

- **Moving:** the main button walks by itself; a swipe up or the wheel walks, a
  drag sideways looks round, a tap on the line at the bottom goes there. Every
  way to move is in `src/splat-viewer/viewer-hands.ts.md`.
- **Moving freely:** "Move freely" at the top leaves the line, in one of three
  ways: two thumbs (a stick and a look), one finger, or turning the place in the
  hand. A double tap goes to what was tapped; "Back to the walk" returns to the
  nearest place on it. See `src/splat-viewer/free-hands.ts.md`.
- **Gaps** where the tracking jumped or a stretch is missing are crossed by a
  blink, never by a guessed way. A file without a line, or with a damaged one,
  shows each stretch from outside instead.
- **The page that makes a splat links to it,** and it links back.
- **The older page links to it** too ("Look at it") for the walk, saved or not. The walk is handed over between the two tabs
  without a file and without a copy, for as long as the trainer page is open.
- **From a comparison** the walk opens in the viewer in either version, at the place
  that was compared
  (`&version=first` or `&version=sharper` in the link).
- **`/splat/view/?stretches=N`** holds at most N stretches at once instead
  of 2 on a phone and 5 on a computer. How many a phone can hold was not
  measured yet. A walk handed over by the trainer page, which may still be
  training, is held with 2 at most.
- **When something is wrong on a device:** "Copy log" at the top right copies
  what was opened, the times, the frames per second for each half minute and
  every error, without the file's name, and the same of the last visits and
  other tabs. After a crash, open the page again and
  copy it before opening a file.
- The code is in `src/splat-viewer/`.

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
- `characters/`: the character maker (`characters.html`) and its library on the
  device. A character is handed on as one PNG that shows all its poses, with
  its record inside (`characters/character-exchange.ts` says in which forms).
  It takes a sheet of four drawings, of two rows of four, or one of
  4 x 4 (`characters/sheet-grid.ts`), whose last eight (strike to defeated)
  are kept but not played yet: `action` of `characters/character-library.ts`
  gives one of them.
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
  three.
- `checks/theater-puppet/`: `theater-puppet.html`
  (`/tour/theater-puppet.html`, linked from nothing), a page to feel how it is
  to lead a small figure through the room like a puppet.
- `checks/theater-skeleton/`: `theater-skeleton.html`
  (`/tour/theater-skeleton.html`, linked from nothing), a page on which a
  person puts the points of a figure's rough skeleton where they belong, while
  copies of it walk, talk, strike and turn beside it. It opens a sheet of the
  character maker with all its drawings, and bends those that have the stance of
  the first one (`theater/stance.ts`). What it rests on is made to last:
  `theater/skeleton.ts` has the points and their rules,
  `theater/skeleton-guess.ts` makes the first one, `theater/held-guess.ts` finds
  what its hands hold, which stays stiff and moves with the hand,
  `theater/kept-skeleton.ts` keeps them, `theater/figure-skin.ts` lays one connected mesh over the picture,
  `theater/figure-bend.ts` bends it, `theater/figure-poses.ts` is the table of
  movements, `theater/figure-player.ts` plays them as far as the figure bears
  it, and `theater/posed-figure.ts` draws it. The theater does not use them yet.
- `theater/soft-cut.ts` lets a figure go over a cut in its recording unseen;
  `soft-cut.html` (`/tour/soft-cut.html`, linked from nothing) shows it, to be
  judged by eye.
- `splat-live/`: the page that makes a splat, with a changed copy of Splat.js's trainer.
- `splat-trainer/`, `splat-view/` and `splat-viewer/`: making a splat from a
  recording, reading and drawing a saved one, and the page that walks through it

### Third-party licences

The build serves the licence of every third-party package it bundles, workers
included, from `third-party-licenses/`: `<name>-LICENSE.txt`,
`<name>-NOTICE.txt` where the package has a NOTICE, and `NOTICE.txt`, this
package's `NOTICE` followed by the list of libraries. All of it is generated
from the bundle by the plugin every app shares (`scripts/third-party-licences.mjs`
at the repository root), which fails the build for a package without a licence
file. `src/app-bundle.test.ts` compares the served files with the packages in
the app's chunks.

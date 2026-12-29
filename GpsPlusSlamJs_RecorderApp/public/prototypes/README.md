# Recorder design prototypes (inspiration gallery)

Standalone HTML drafts made to choose a direction between them. They are
served at `/recorder/prototypes/`, linked from nothing in the app, and NOT
wired into its logic: every interaction is faked. Every variant stays here,
the chosen one and the others, as inspiration for later work.

- `index.html` - the list of rounds and variants.
- `hud-overflow-menu-1-corner/`, `hud-overflow-menu-2-sheet/`,
  `hud-overflow-menu-3-pill/` - three directions for an overflow menu that
  keeps the recording HUD lean (Copy log, alignment debug panel).
- `unfinished-zip-1-alert-sheet/`, `unfinished-zip-2-guided/`,
  `unfinished-zip-3-locked-setup/` - three directions for the screen that
  stops a new recording while an earlier recording's zip on the phone is
  missing data the browser still holds (complete it, save a complete copy,
  or accept the loss on purpose).
- `result-3d-a/` - the screen after a recording stops, showing the walk in
  3D (path, point cloud, photo spots, tracking gap, loop closures) as an
  orbit view under a compact summary card; `screenshots/` holds its look at
  phone portrait, phone landscape and desktop sizes.
- `result-3d-b/` - the result screen after a recording stops, shown in 3D:
  it opens on the 2D map of the walk and tilts into 3D with a swipe up.
- `result-3d-c/` - the same screen as a replay: the camera flies along the
  walk, a timeline scrubs it, and the point cloud, photo spots, the gap and
  the loop closures appear as the walk passes them, ending in an overview;
  `screenshots/` holds its look at phone portrait, phone landscape and
  desktop sizes.
- `measure-shared/` - no variant but the common base of the measuring
  prototypes: rays along a crosshair meet in a point, points form lines and
  areas. Real AR on a phone, a simulated room elsewhere. Its `index.html` is a
  bare check page, `NOTES.md` its interface; its maths has tests
  (`node --test` in the folder, no gate runs them).
- `measure-1-shutter/`, `measure-2-hold-still/`, `measure-3-line-first/` -
  three directions for measuring lengths, lines and areas on that base: a
  camera-like shutter, views taken by holding still, and a measuring tape at
  the lower edge that shows the current line.

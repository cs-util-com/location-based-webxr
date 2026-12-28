# `map-picture.mjs`

**Purpose:** take pictures of the 3D map demo (`GpsPlusSlamJs_OsmDemo`)
without a window, one PNG per address, also on a machine without a graphics
card.

## Usage

```bash
# in GpsPlusSlamJs_OsmDemo: pnpm run dev
node scripts/map-picture/map-picture.mjs out \
  "altstadt|?site=heidelberg-altstadt&cyaw=250&cpitch=38" \
  "evening|?site=heidelberg-altstadt&date=2026-06-21&time=20:30&cityShadows=high"
```

- First the out folder (made when missing), then one `name|?query` per
  picture. The picture is `<out folder>/<name>.png`.
- `--base=<url>`: the page the queries are put to, default the dev server,
  `http://127.0.0.1:5186/`. The script starts no server.
- `--gpu=software|card`: `software` (default) draws with SwiftShader on the
  processor, `card` lets Chromium use the machine's graphics card. The first
  line of the output names the renderer that was really used.
- `--size=<width>x<height>`: the window, default `1100x760`.
- `--map-file=<json>`: a saved Overpass reply, or a file with one under
  `payload` as in `GpsPlusSlamJs_Osm/src/testdata/sites/`. It answers every map
  request, and heights come from the open AWS elevation tiles, for a network
  that refuses the map hosts. The address has to stand at the file's place:
  everywhere else the map is empty.
- `--timeout=<seconds>`: the longest wait per step of a picture, default 300.

Each picture prints one line: its file, the seconds from opening the address
to the saved picture, and what is wrong with it, if anything.

## Errors

- A wrong argument is refused before a browser starts: the message says which,
  exit code 1.
- An entry that fails does not stop the others. The exit code is 1 when one
  failed or when a picture was saved with a complaint: the globe did not load,
  no map data for this place (refused, or `--map-file` holds another place: the
  picture then shows an empty field), or the picture never came to rest.

## Invariants and assumptions

- **A picture is taken when the page says it is complete**, never after a fixed
  time: `data-world`, `data-ring` and `data-forests` on `#scene` and the status
  line, the same signs the e2e suite waits for. A part the address switches off
  has no attribute and is not waited for.
- **Then it has to stand still:** two pictures at least two frames and 300 ms
  apart are the same but for the clouds' grain, with no request under way. No
  attribute tells when the city has faded into the globe, so the picture is
  asked. After 20 tries it is saved with a complaint; a view with
  `cloudshadow` can end there, because its clouds drift.
- With the globe the page draws without end. Its frames are stopped before the
  screenshot, which otherwise waits for several.
- One browser and one context serve all entries, so a second view of a place
  reuses the map cells of the first and asks the volunteer-run servers nothing.
- The browser is the demo's own `@playwright/test`; it is always headless.
- `--gpu=card` was not tried on a machine with a card. Read the renderer line.

## Tests

`map-picture.test.mjs` (root vitest): the arguments, their defaults and each
refusal. The drawing itself has no test: it needs a browser and a server.

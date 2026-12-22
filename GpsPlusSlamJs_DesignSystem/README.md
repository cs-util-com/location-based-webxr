# GpsPlusSlamJs_DesignSystem

The HUD design system for the AR apps in this workspace, plus the no-build 3D
pages where the demos' scene look is developed.

The HUD part is vanilla HTML + CSS: open `index.html` in a browser, react, edit,
refresh. No build, no framework, no dependencies at runtime.

## What is in it

Two stylesheets, split on purpose:

- **`design.css`** - the design system: `@layer reset, tokens, base, atoms, screen`.
  This is what an app vendors, verbatim. It styles no page ground and never
  uppercases `body`: the voice is applied at the atom boundary, so a host page's
  own prose is untouched. A bare page that loads only this file gets the type,
  the colour, the atoms and the composed HUD layouts.
- **`catalog.css`** - the catalog's own chrome: page layout, the phone frame, the
  camera stand-ins, the switcher, and the fake-phone placement of
  annotations/radar/toast. **Never vendor this.**

The catalog page (`index.html`) shows:

- **A token layer** (CSS custom properties): translucent dark slate surfaces, one
  orange accent, raised neumorphic dual shadows, a rounded system font stack,
  spacing/shape/motion tokens.
- **An atoms column**: plate, button (incl. rounded-square icon buttons), toggle,
  slider, switch, select, progress-with-tones, readout lines, toast, world
  annotations (diamond marker, leader-line callout), radar.
- **Mock screens** inside one phone frame, switchable: the OsmDemo AR HUD steady
  state, its experiments panel, the AnchorStarter placement flow and its start
  card. All use **real strings from the shipped apps**, not lorem.
- **Camera stand-in backgrounds** (foliage, white wall, blown sky, night street,
  all textured, plus a live `getUserMedia` mode), because the design's central
  problem is legibility over an arbitrary camera feed. Background and screen
  selection persist in the URL hash.

`hud-design-brief.md` is the companion **paste-anywhere prompt**: give it to any
LLM chat to generate independent HUD mockup variants of the same screens, then
feed the keepers back into `design.css`.

## Hard constraint: no `backdrop-filter`

`backdrop-filter` is banned in anything meant for the immersive path; translucency
here is plain alpha only. In a real WebXR DOM overlay the HUD is composited as a
separate surface in front of the camera and cannot read the pixels behind it, so
frosted glass works on a desktop and silently does nothing on the device. The
[WebXR DOM Overlays spec](https://www.w3.org/TR/webxr-dom-overlays-1/) states that
backdrop filter effects "do not modify the AR camera image".

## Working on the HUD

Edit `design.css` (or `index.html`), refresh the browser. One change-set per
reaction.

### Screenshots

```bash
pnpm run shoot                      # the phone, every screen, foliage
pnpm run shoot -- --bg=sky          # ...over the blown-sky background
pnpm run shoot -- --screen=hud      # one screen only
pnpm run shoot -- --sel=".radar"    # 3x close-up of one element
pnpm run shoot -- --page            # whole page including the atoms
```

Headless Chromium screenshots land in `shots/` (gitignored), for a quick look and
for agents that would otherwise edit CSS blind. It is an eyeball tool, not a gate:
golden-image assertions are deliberately rejected because headless-GPU output
differs per machine. One exception: console/page errors fail the run. That includes
the page's own atom-drift assertion, which checks that the atoms column and the
screens still show identical markup for the duplicated atoms (radar, annotations).

### On a phone

```bash
pnpm run serve   # then open the printed http://<lan-ip>:4173/ on the phone
```

Plain HTTP on the LAN gives refresh-speed iteration on a real device. The accepted
cost: Android blocks `getUserMedia` without HTTPS, so the live camera background
shows its error toast there; every other background works.

## Vendoring into an app

Apps do not depend on this package. Each adopting app holds a **verbatim copy** of
`design.css` next to its `index.html` and links it before its own `<style>`.

1. **Measure first** what the sheet would change on the app as it is:
   `pnpm run leaks -- <app url>` (dev server up) prints every computed-style
   difference, element by element. Linking the sheet is **not automatically
   invisible**: its `reset` and `base` layers land wherever an app left a browser
   default (for example `box-sizing`, body `font-weight`, `h1` weight).
2. **Pin what must not change** in the app's own CSS, or decide not to; the list
   says what there is to pin. The restyle removes the pins as it adopts the atoms.
3. **Copy:**

   ```bash
   pnpm run vendor                     # refresh every app that holds a copy
   pnpm run vendor -- <app-folder>     # add an app, then refresh all
   ```

It is a copy rather than a workspace dependency because `test:changed` runs a
package plus its dependents: with a dependency, every taste tweak here would run
every consuming app's gate.

`tests/repo-config/design-css-copies.test.js` makes the copies safe: each is
byte-identical to this file, every linker holds a copy, every copy is linked, and
the link precedes the app's `<style>` so the `@layer` order is fixed first. The app
list is the filesystem (every `GpsPlusSlamJs_*/design.css`), so neither the script
nor the guard hard-codes it.

## The 3D pages (`3d/` and `labs/`)

The look-dev page `3d/` shows a physical sky and atmosphere (the framework's
`SkyAtmosphere`, which OsmDemo's desktop view also runs) over a stand-in city, with
presets, a tone-map A/B, the sky-matched haze and a cloud layer. Details:
`3d/README.md`. Each folder in `labs/` is a page for one question: `globe`,
`terrain`, `ar-shadows`, `building-geometry` and `city-look`.

They stay no-build: `serve.mjs` serves the framework's TypeScript source with the
types stripped, and three from the framework's lockfile-pinned copy.

```bash
pnpm run serve            # then open /3d/ or /labs/<name>/
pnpm run shoot:3d         # screenshots of the look-dev page
pnpm run measure:globe    # the globe lab's memory and download table
pnpm run measure:city     # a city's load time, globe lab against OsmDemo (live network)
```

## Tests

`pnpm test` runs, in this order:

- `format`;
- `lint:css`: stylelint over the sheets (`config/stylelint.config.mjs`, with the
  language's own conventions - decimal alphas, BEM modifiers - written in as
  reasons);
- `lint`: scope checks on the globe lab's page modules;
- `check:tokens`: fails on a colour literal outside the tokens layer or a token the
  brief names that the CSS lost;
- `test:unit`: the dev server's routes and the labs' pure modules;
- `test:e2e`: the browser tests' fast tier, about 5 minutes. The stages before it
  are quick on purpose: this is a taste instrument.

### The browser tests: a fast tier and on-demand measurements

**The fast tier** (`3d/pages.fast.spec.mjs`) is what `pnpm run test:e2e` runs: every
deployable page opens, reaches its ready signal, compiles the shader variants its
switches select and draws, with no page error, console error, missing file or
network request.

**The measurements** (every `*.smoke.spec.mjs`: looks, costs, sweeps, hours on a CPU
rasteriser) run on demand:

```bash
DS_E2E_TIER=full pnpm run test:e2e                                  # all of them
pnpm run test:e2e labs/globe/globe-relief.smoke.spec.mjs            # one
```

- The globe lab has most of them: run them when a change targets its look or cost,
  and before a look decision.
- `labs/building-geometry/` and `labs/city-look/` have one each, which opens every
  view of the lab.
- The look-dev page, `labs/terrain/` and `labs/ar-shadows/` have only the fast tier.
  Before a look change there, restore their specs from git history, as
  `3d/README.md` says.

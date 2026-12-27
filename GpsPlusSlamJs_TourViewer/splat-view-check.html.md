# splat-view-check.html

## Purpose

A test page, not a viewer: it checks that a splat package can be read and
drawn. A build entry linked from nothing (`/tour/splat-view-check.html` on
the site).

## What it does

- "Open a tiny made-up file" builds a package in the page and draws it;
  "Open three long thin splats" does so with a lying, an upright and a
  slanting splat;
  "Open a file" takes a saved one. Nothing is sent anywhere.
- A checkbox per stretch shows or hides it; the text below says what became
  of the file and of each stretch, and the layer's numbers.
- **Can a phone show a whole walk?** Open the page with `?turn=1`, pick a
  file, wait until all its stretches are in the picture, let it turn once
  round (24 s) and press "Copy the numbers". `?stretches=2&turn=1` loads only
  the first two stretches: the way to find how many a phone can take. A
  walk that is too large may end in a reload of the page, which also is an
  answer.

## The content security policy

The page carries what a page with Spark needs, tried in Chromium: beside
`'self'`,

- `script-src 'wasm-unsafe-eval'`: Spark compiles its WebAssembly from its
  own script (no request for a `.wasm` file);
- `worker-src blob:`: it starts its workers from its own script too.

Without the first the page says that a stretch could not be drawn; without
the second a stretch stays loading for ever. No other host and no
`'unsafe-eval'` is needed. `style-src 'unsafe-inline'` is for this page's own
styles, not for Spark. The splat trainer page's policy has the workers but
not `'wasm-unsafe-eval'`, so it cannot draw a splat with Spark as it is.

## Code and tests

`src/checks/splat-view/splat-view-check.ts`;
`playwright-tests/splat-view-check.spec.js` opens it under this policy and
fails on any refusal, and once under a policy without WebAssembly.

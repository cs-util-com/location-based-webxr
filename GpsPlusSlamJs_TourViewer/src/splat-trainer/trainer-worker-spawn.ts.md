# trainer-worker-spawn.ts

## Purpose

Starts the splat trainer's worker so that its request for Splat.js names
no page, and so that it still starts after the site was updated.

## Public API

- `workerShimSource(url) -> string` - the `blob:` start module: it first
  sets `globalThis[SHIM_IMPORT_KEY] = (u) => import(u);`, then
  `import "<url>";`, the address as one JSON string.
- `keepScript(url) -> Promise<string | null>` - fetches the script and gives
  a `blob:` address for the copy; null for a missing file, an answer that is
  no script, or no connection. Never rejects.
- `startAddress(own, kept) -> () => string` - the script's own address until
  `kept` gives one, then that.
- `trainerWorkerSpawner() -> () => WorkerLike` - called once when the page
  opens: keeps the built worker script
  (`splat-trainer.worker.ts?worker&url`) and returns what starts a module
  worker from the `blob:` start module, which imports the kept copy, or the
  script's own address until and unless there is one.

## Why the page keeps the script

An update of the site removes the files of the version before. A page that
stayed open, for example through a long first training, then could not start
another worker: the browser reports an error without a message, and every
"Make it sharper" and every second try failed at once. The copy needs a
script that is one file without imports, which the build makes of a worker;
the dev server's is not, so it is used by its address there.

## Why the shim

A worker created from a `blob:` address inherits the creating page's
referrer policy, and `splat/old/index.html` sets `no-referrer`. But an
`import()` takes its referrer policy from the module it is written in:
the worker script itself is served by this site under the default policy,
so an `import()` written there sent this page's address to the CDN as the Referer (seen in
the browser test). The importer is therefore written in the `blob:`
module, and the worker loads Splat.js only through it. Splat.js's own
imports of its sibling files then name only that CDN file.

The importer is set before the worker script's message handler can run
(static imports evaluate first, but the worker reads the importer only
when a stretch starts). The `blob:` address is released when the worker
is terminated (revoking it at once could race the worker's load).

## Tests

`trainer-worker-spawn.test.ts`: what is kept and when nothing is, and which address a worker then starts
from; the shim imports exactly the given
address, a quote staying inside the string, and its first line leaves an
`import()` under the shared key. The e2e
`playwright-tests/splat-trainer-gpu.spec.js` asserts the CDN request
carries no Referer.

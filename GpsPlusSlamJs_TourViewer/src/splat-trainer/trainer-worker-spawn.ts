/**
 * Starts the splat trainer's worker so that its request for Splat.js names
 * no page. The worker is created from a small `blob:` module, which
 * inherits the page's referrer policy (`no-referrer`, set in
 * `splat/old/index.html`). That module leaves an importer under
 * {@link SHIM_IMPORT_KEY} and then imports the built worker script by its
 * absolute address; the worker loads Splat.js only through that importer,
 * because an `import()` written in a module served by this site would
 * send this page's address as the Referer. The `blob:` address is released when the worker
 * is ended.
 *
 * The page keeps a copy of the worker script from the moment it opens: an
 * update of the site removes the script's address, and a page that stayed
 * open would then start no further training.
 *
 * @see trainer-worker-spawn.ts.md
 */

import workerUrl from "./splat-trainer.worker.ts?worker&url";

import type { WorkerLike } from "./gpu-trainer.js";
import { SHIM_IMPORT_KEY } from "./splat-js.js";

/**
 * The source of the `blob:` module that leaves its importer and loads the
 * worker at `url`. The worker reads the importer only when a stretch
 * starts, after this module's body has run.
 */
export function workerShimSource(url: string): string {
  return (
    `globalThis[${JSON.stringify(SHIM_IMPORT_KEY)}] = (u) => import(u);\n` +
    `import ${JSON.stringify(url)};\n`
  );
}

/**
 * Fetches the script at `url` and gives an address of its own for the copy,
 * or null when it could not be had: the caller then uses `url` itself.
 * Never rejects. The copy lives as long as the page.
 */
export async function keepScript(
  url: string,
  fetchIt: (url: string) => Promise<Response> = (u) => fetch(u),
  addressOf: (b: Blob) => string = (b) => URL.createObjectURL(b),
): Promise<string | null> {
  try {
    const answer = await fetchIt(url);
    // A site can answer a removed address with a page of its own.
    const type = answer.headers.get("content-type") ?? "";
    if (!answer.ok || !type.includes("javascript")) return null;
    return addressOf(
      new Blob([await answer.text()], { type: "text/javascript" }),
    );
  } catch {
    return null;
  }
}

/** What says where to start from: `own` until `kept` gives an address. */
export function startAddress(
  own: string,
  kept: Promise<string | null>,
): () => string {
  let from = own;
  void kept.then((address) => {
    from = address ?? own;
  });
  return () => from;
}

/** Keeps the worker script and returns what starts a worker from it. */
export function trainerWorkerSpawner(): () => WorkerLike {
  const own = new URL(workerUrl, location.href).href;
  // The dev server's script imports its modules by address, which a copy
  // under a `blob:` address could not resolve; the built one is one file.
  const kept = import.meta.env.PROD ? keepScript(own) : Promise.resolve(null);
  const address = startAddress(own, kept);
  return () => spawnFrom(address());
}

function spawnFrom(script: string): WorkerLike {
  const shim = URL.createObjectURL(
    new Blob([workerShimSource(script)], { type: "text/javascript" }),
  );
  const worker = new Worker(shim, { type: "module" });
  const terminate = worker.terminate.bind(worker);
  worker.terminate = () => {
    terminate();
    URL.revokeObjectURL(shim);
  };
  return worker as unknown as WorkerLike;
}

/**
 * The worker's start on a weak line: a request for its file that hangs is
 * overtaken by a second one.
 *
 * WHY. Nothing limits how long a browser waits for a worker's file. Without an
 * answer the page has no worker and no word about it, for as long as the
 * connection takes to die.
 *
 * THE FIRST REQUEST GOES ON beside the second, and whichever worker reports
 * first is used: on a line that is only slow the first may be nearly there, and
 * stopping it would make the wait longer. Once only, for a line that lost two
 * requests is no better for a third.
 *
 * @see worker-start.ts.md
 */

import type { Transport } from "./rpc-client.js";

/** How long the worker may be silent before its file is asked for again, ms. */
export const ASK_AGAIN_MS = 10_000;

/** The part of a `Worker` this needs. */
export type StartingWorker = Pick<
  Worker,
  "postMessage" | "addEventListener" | "terminate"
>;

/** What the worker posts first, before it reads any message. */
export const WORKER_STARTED = { notice: "workerStarted" } as const;

const isStarted = (data: unknown): boolean =>
  typeof data === "object" &&
  data !== null &&
  (data as { notice?: unknown }).notice === WORKER_STARTED.notice;

/**
 * A {@link Transport} over the first worker that starts.
 *
 * `onFatal` receives a worker-level failure: a file that did not load in either
 * request, a syntax error in its module graph, an OOM. The worker then never
 * replies, so EVERY PENDING CALL HANGS, and no id says which call to reject:
 * the caller has to surface it some other way. It is required because the
 * default anybody would reach for is silence, which cannot be told from a slow
 * fetch.
 */
export function startWorker(
  /** Makes a worker; `again` for the second request, past the first's. */
  create: (again: boolean) => StartingWorker,
  onFatal: (message: string) => void,
): Transport {
  let started: StartingWorker | undefined;
  let ended = false;
  let hasAskedAgain = false;
  /** The workers whose file is still on its way. */
  const awaited = new Set<StartingWorker>();
  /** What was posted before a worker started. */
  const waiting: Parameters<Transport["post"]>[0][] = [];
  let handler: ((data: unknown) => void) | undefined;

  const use = (worker: StartingWorker): void => {
    started = worker;
    clearTimeout(timer);
    for (const other of awaited) if (other !== worker) other.terminate();
    awaited.clear();
    for (const message of waiting.splice(0)) worker.postMessage(message);
  };

  const ask = (again: boolean): void => {
    const worker = create(again);
    awaited.add(worker);
    worker.addEventListener("message", (event) => {
      const { data } = event as MessageEvent<unknown>;
      if (ended) return;
      if (isStarted(data)) {
        if (started === undefined) use(worker);
      } else if (worker === started) handler?.(data);
    });
    worker.addEventListener("error", (event) => {
      if (ended || (started !== undefined && worker !== started)) return;
      awaited.delete(worker);
      if (started === undefined) {
        askAgain();
        if (awaited.size > 0) return;
      }
      // EMPTY when the file itself did not load.
      const { message } = event as Partial<ErrorEvent>;
      onFatal(message ?? "its file did not load");
    });
  };

  function askAgain(): void {
    if (hasAskedAgain) return;
    hasAskedAgain = true;
    clearTimeout(timer);
    ask(true);
  }

  const timer = setTimeout(askAgain, ASK_AGAIN_MS);
  ask(false);

  return {
    post(message) {
      if (started === undefined) waiting.push(message);
      else started.postMessage(message);
    },
    listen(listener) {
      handler = listener;
    },
    terminate() {
      ended = true;
      clearTimeout(timer);
      started?.terminate();
      for (const worker of awaited) worker.terminate();
    },
  };
}

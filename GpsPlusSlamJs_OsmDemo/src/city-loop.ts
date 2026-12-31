/**
 * Asks the worker for the city's owed cells, one at a time, while no refresh
 * runs.
 *
 * A REFRESH ALWAYS COMES FIRST. It answers something the user did, so it cuts
 * the call in flight off and the loop waits for its end. Nothing is lost by
 * that: each request names the parts the page draws, and the worker offers
 * again whatever is not among them.
 *
 * EVERY REFRESH IS FOLLOWED BY ONE QUESTION, also when its last reply owed
 * nothing. A reply the page dropped, and heights that came during the last
 * pass, are seen only by asking, and an answer that owes nothing builds
 * nothing.
 *
 * @see city-loop.ts.md
 */

import type { CityPartReply } from "./worker/protocol.js";

type BuiltReply = Extract<CityPartReply, { kind: "built" }>;

/**
 * How long to wait when the worker is busy though this page runs no refresh:
 * a pass the page gave up can outlast the one that replaced it.
 */
const BUSY_RETRY_MS = 500;

export interface CityLoop {
  /** The city may lack a cell: asks now, or as soon as it may. */
  wanted(): void;
  /** A refresh started (true) or ended (false). */
  busyChanged(busy: boolean): void;
}

export function createCityLoop(options: {
  /** Asks the worker for the next owed cell. */
  readonly ask: (signal: AbortSignal) => Promise<CityPartReply>;
  /** False while a refresh runs or nothing is shown. */
  readonly mayAsk: () => boolean;
  /** Draws a reply. */
  readonly onBuilt: (reply: BuiltReply) => void;
  /** The call itself failed; the loop rests until something new is wanted. */
  readonly onFailed: (error: unknown) => void;
}): CityLoop {
  let due = false;
  let inFlight: AbortController | undefined;

  const askNext = async (call: AbortController): Promise<void> => {
    try {
      const reply = await options.ask(call.signal);
      if (call.signal.aborted) return;
      inFlight = undefined;
      if (reply.kind === "busy") {
        setTimeout(wanted, BUSY_RETRY_MS);
        return;
      }
      // NOT OR-ED WITH WHAT WAS WANTED MEANWHILE: a reply counts whatever came
      // to the worker while it was built as owed (`city-builder.ts`).
      due = reply.city.owed > 0;
      options.onBuilt(reply);
      next();
    } catch (error) {
      if (call.signal.aborted) return;
      inFlight = undefined;
      options.onFailed(error);
    }
  };

  function next(): void {
    if (!due || inFlight !== undefined || !options.mayAsk()) return;
    due = false;
    inFlight = new AbortController();
    void askNext(inFlight);
  }

  function wanted(): void {
    due = true;
    next();
  }

  return {
    wanted,
    busyChanged(busy): void {
      if (busy) {
        inFlight?.abort();
        inFlight = undefined;
      } else wanted();
    },
  };
}

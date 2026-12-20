/**
 * The `osm-tiles` Worker entry (wrangler.toml `main`): the HTTP routes and
 * the serial queue consumer that fills tiles.
 *
 * @see osm-tiles-worker.ts.md
 */

import { DEFAULT_OVERPASS_ENDPOINTS } from "osm-h3/source/overpass-source";
import type { FillMessage, OsmTilesEnv } from "./bindings";
import {
  clearPending,
  clearVerifying,
  clearVerifyingIf,
  listPending,
  markPending,
  readBusyUntil,
  sweepPending,
  sweepVerifying,
} from "./fill-state";
import { fillTile, RETRY_SLACK_S } from "./fill-tile";
import {
  dailyReplaceCap,
  dailyUpstreamCap,
  dailyVerifyCap,
  handleRequest,
  maxPendingFills,
  recordRequestError,
} from "./routes";
import { parseTileCell } from "./tile-cell";
import { verifyTile } from "./verify-tile";

/** Sent to the operators when the `USER_AGENT` var is unset. */
const DEFAULT_USER_AGENT =
  "gps-plus-slam osm-tiles (+https://github.com/cs-util-com/location-based-webxr)";

export interface QueueBatch {
  readonly messages: readonly {
    readonly body: FillMessage;
    ack(): void;
  }[];
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * A verify reads and may delete the stored tile; it is no fill, so it
 * neither marks nor clears the cell's pending marker (a fill of the same
 * cell may be queued behind it). It clears its own verifying marker when it
 * ends, and sweeps the stale ones a lost or killed run left.
 */
async function verifyOne(
  cell: string,
  body: FillMessage,
  env: OsmTilesEnv,
): Promise<void> {
  try {
    await sweepVerifying(env.TILES, Date.now());
    const outcome = await verifyTile(
      {
        cell,
        kind: "verify",
        at: body.at,
        ...(typeof body.etag === "string" ? { etag: body.etag } : {}),
      },
      {
        bucket: env.TILES,
        now: () => Date.now(),
        dailyVerifyCap: dailyVerifyCap(env),
      },
    );
    console.log(JSON.stringify({ verify: outcome }));
  } catch (error) {
    console.log(
      JSON.stringify({ verify: "error", cell, error: describeError(error) }),
    );
  } finally {
    // Only this message's marker: a report of a newer object of the cell
    // may have written its own meanwhile, and that one must stay.
    const done =
      typeof body.etag === "string"
        ? clearVerifyingIf(env.TILES, cell, body.etag)
        : clearVerifying(env.TILES, cell);
    await done.catch(() => undefined);
  }
}

/**
 * How long a message may wait for busy servers before it is dropped: held, it
 * uses up no round, so this is what ends it. The next GET asks again.
 */
const MAX_HELD_MS = 86_400_000;

/**
 * During a hold for busy servers, possibly alongside standing refusals,
 * sends the message again for when the hold has passed, asking no server.
 * Its marker stays, so a GET queues no second one and the backlog counts it.
 * `free` means the fill may run.
 */
async function holdWhileBusy(
  message: FillMessage,
  env: OsmTilesEnv,
): Promise<"free" | "waits" | "dropped"> {
  const now = Date.now();
  const until = await readBusyUntil(env.TILES, now);
  if (until === undefined) return "free";
  const { cell, kind, at } = message;
  const others = (await listPending(env.TILES, now)).filter(
    (p) => p.cell !== cell,
  );
  // An `at` that is no number fails the comparison and is dropped as well.
  if (!(now - at <= MAX_HELD_MS) || others.length >= maxPendingFills(env)) {
    console.log(JSON.stringify({ fill: "dropped-busy", cell, kind }));
    return "dropped";
  }
  const delaySeconds = Math.ceil((until - now) / 1000) + RETRY_SLACK_S;
  await markPending(env.TILES, cell, now);
  await env.FILL_QUEUE.send({ cell, kind, at }, { delaySeconds });
  console.log(JSON.stringify({ fill: "held", cell, kind, delaySeconds }));
  return "waits";
}

async function consumeOne(body: FillMessage, env: OsmTilesEnv): Promise<void> {
  const cell = parseTileCell(String(body.cell));
  const kind = body.kind;
  if (
    cell === undefined ||
    (kind !== "fill" &&
      kind !== "refresh" &&
      kind !== "verify" &&
      kind !== "replace")
  ) {
    console.log(JSON.stringify({ fill: "invalid-message", body }));
    return;
  }
  if (kind === "verify") {
    await verifyOne(cell, body, env);
    return;
  }
  let waits = false;
  try {
    // Serial consumer: markers still flagged running belong to killed runs.
    await sweepPending(env.TILES, Date.now());
    const hold = await holdWhileBusy({ cell, kind, at: body.at }, env);
    waits = hold === "waits";
    if (hold !== "free") return;
    await markPending(env.TILES, cell, Date.now(), true);
    const outcome = await fillTile(
      { cell, kind, at: body.at },
      {
        bucket: env.TILES,
        fetchImpl: (input, init) => fetch(input, init),
        now: () => Date.now(),
        userAgent: env.USER_AGENT ?? DEFAULT_USER_AGENT,
        endpoints: DEFAULT_OVERPASS_ENDPOINTS,
        dailyUpstreamCap: dailyUpstreamCap(env),
        dailyReplaceCap: dailyReplaceCap(env),
      },
    );
    // One line per fill: what `wrangler tail` and the dashboard logs show.
    console.log(JSON.stringify({ fill: outcome }));
    // A busy operator: the same message again later. It needs no pending
    // marker, as the cell's failure record holds other fills off until then.
    if (outcome.retryInS !== undefined) {
      await env.FILL_QUEUE.send(
        { cell, kind, at: body.at },
        { delaySeconds: outcome.retryInS },
      );
    }
  } catch (error) {
    console.log(
      JSON.stringify({ fill: "error", cell, error: describeError(error) }),
    );
  } finally {
    if (!waits) await clearPending(env.TILES, cell).catch(() => undefined);
  }
}

/** Settle before the runtime logs a cancellation at 30 seconds. */
async function bounded(work: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, 25_000);
  });
  try {
    await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export default {
  async fetch(
    request: Request,
    env: OsmTilesEnv,
    ctx: { waitUntil(work: Promise<unknown>): void },
  ): Promise<Response> {
    const now = () => Date.now();
    try {
      return await handleRequest(request, {
        env,
        now,
        waitUntil: (work) =>
          ctx.waitUntil(
            bounded(
              work.catch((error) =>
                recordRequestError(env, now, "background", error),
              ),
            ),
          ),
      });
    } catch (error) {
      try {
        ctx.waitUntil(bounded(recordRequestError(env, now, "fetch", error)));
      } catch {
        // Even a runtime that refuses background work must get the response.
      }
      return new Response(null, {
        status: 500,
        headers: {
          "access-control-allow-origin": "*",
          "cache-control": "no-store",
        },
      });
    }
  },

  /**
   * Serial by configuration (`max_batch_size = 1`, `max_concurrency = 1`),
   * and every message is acknowledged: a failed tile is tried again only
   * after its failure record's wait, never by the queue's own retries.
   */
  async queue(batch: QueueBatch, env: OsmTilesEnv): Promise<void> {
    for (const message of batch.messages) {
      await consumeOne(message.body, env);
      message.ack();
    }
  },
};

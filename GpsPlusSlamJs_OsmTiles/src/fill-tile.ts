/**
 * One tile fill, as the serial queue consumer runs it: re-check the store,
 * the failure record and the daily cap; fetch the client's exact query from
 * the operators in turn, asking for gzip; keep the bytes as sent; refuse a
 * bad answer (the head of a gzip one, head and tail of an uncompressed
 * one); never replace a newer tile with an older one; store. Nothing is
 * compressed or fully decompressed here (CPU).
 *
 * @see fill-tile.ts.md
 */

import {
  buildTileQuery,
  cellToBoundingBox,
  OVERPASS_SELECT_KEYS,
} from "osm-h3/source/overpass-query";
import type { FillMessage, TileBucket } from "./bindings";
import {
  gzipDecodedSize,
  hasGzipMagic,
  inflateHead,
  MAX_TILE_DECODED_BYTES,
  MAX_TILE_GZIP_BYTES,
} from "./body-window";
import {
  BODY_HEAD_BYTES,
  checkOverpassBody,
  checkOverpassHead,
} from "./overpass-body-check";
import {
  BUSY_HOLD_MS,
  BUSY_RETRIES,
  busyBackoffMs,
  clearFailure,
  clearVerified,
  deferRefresh,
  readDaily,
  readFailure,
  readLastReplace,
  recordFailure,
  REPLACE_MIN_GAP_MS,
  writeBusyUntil,
  writeDaily,
  writeFailure,
  writeLastReplace,
  type DailyState,
} from "./fill-state";
import { tileObjectKey } from "./tile-cell";

/** The client's own `[timeout:]`, so the stored bytes are its answer. */
const QUERY_TIMEOUT_SECONDS = 180;

/** Per-attempt transport deadline: the query's own limit plus the transfer. */
const DEFAULT_ATTEMPT_TIMEOUT_MS = 200_000;

/**
 * No attempt may run past this much wall time from the fill's start: an
 * attempt is started only when its whole timeout still fits. A consumer
 * invocation has 15 minutes; one minute is left for storing the tile.
 */
const DEFAULT_WALL_LIMIT_MS = 14 * 60_000;

/** The replace share of a day's upstream budget unless configured: a third. */
export function defaultReplaceCap(dailyUpstreamCap: number): number {
  return Math.floor(dailyUpstreamCap / 3);
}

function replaceCapOf(deps: FillDeps): number {
  return deps.dailyReplaceCap ?? defaultReplaceCap(deps.dailyUpstreamCap);
}

/** Whether today's budget, or a replace's share of it, is spent. */
function budgetSpent(
  day: DailyState,
  deps: FillDeps,
  replace: boolean,
): boolean {
  return (
    day.upstreamRequests >= deps.dailyUpstreamCap ||
    (replace && day.replaceRequests >= replaceCapOf(deps))
  );
}

/** A stored tile older than this (by its data age) is refreshed on request. */
export const REFRESH_AGE_MS = 30 * 86_400_000;

/** How long an edge or browser may keep a tile before asking again. */
const TILE_CACHE_CONTROL = "public, max-age=86400";

export interface FillDeps {
  readonly bucket: TileBucket;
  readonly fetchImpl: typeof fetch;
  readonly now: () => number;
  readonly userAgent: string;
  readonly endpoints: readonly string[];
  readonly dailyUpstreamCap: number;
  /**
   * Of `dailyUpstreamCap`, the requests replaces may send in one day;
   * {@link defaultReplaceCap} when absent.
   */
  readonly dailyReplaceCap?: number;
  readonly attemptTimeoutMs?: number;
  readonly wallLimitMs?: number;
}

interface FillAttempt {
  readonly endpoint: string;
  readonly status?: number;
  readonly result:
    | "ok"
    | "status"
    | "error"
    | "encoding"
    | "error-page"
    | "not-json"
    | "no-timestamp"
    | "future-timestamp"
    | "remark"
    | "incomplete"
    | "too-large";
  readonly ms: number;
  readonly bytes?: number;
}

export interface FillOutcome {
  readonly cell: string;
  readonly kind: FillMessage["kind"];
  readonly outcome:
    | "filled"
    | "present"
    | "fresh"
    | "backoff"
    | "cap"
    /** A replace within {@link REPLACE_MIN_GAP_MS} of the cell's last one. */
    | "too-soon"
    | "failed"
    | "kept-newer"
    | "missing";
  readonly attempts: readonly FillAttempt[];
  readonly endpoint?: string;
  readonly osmBase?: string;
  /** Decoded size: the length of a raw answer, the gzip trailer's ISIZE. */
  readonly rawBytes?: number;
  readonly storedBytes?: number;
  /** A busy failure the store tries again by itself: seconds from now. */
  readonly retryInS?: number;
  readonly wallMs: number;
}

/**
 * The operator an endpoint belongs to: its registrable domain. The FOSSGIS
 * entries (`lz4.`, `z.` and bare `overpass-api.de`) are one operator with
 * one quota, so a busy answer from one of them skips the others.
 */
function operatorOf(endpoint: string): string {
  return new URL(endpoint).hostname.split(".").slice(-2).join(".");
}

interface Fetched {
  /** The body as the operator sent it, gzip or not. */
  readonly bytes: Uint8Array;
  readonly gzip: boolean;
  readonly osmBase: string;
  readonly endpoint: string;
  /** Decoded size: the raw length, or the gzip trailer's ISIZE. */
  readonly rawBytes: number;
}

type AnswerCheck =
  | {
      readonly ok: true;
      readonly osmBase: string;
      readonly gzip: boolean;
      readonly rawBytes: number;
    }
  | { readonly ok: false; readonly reason: FillAttempt["result"] };

/** An operator can send an HTML or XML error page with HTTP 200. */
function answerHead(bytes: Uint8Array): string {
  return new TextDecoder()
    .decode(bytes.subarray(0, BODY_HEAD_BYTES))
    .trimStart();
}

/** The full head and tail check of an answer held uncompressed. */
function checkRaw(bytes: Uint8Array, now: number): AnswerCheck {
  if (bytes.length > MAX_TILE_DECODED_BYTES) {
    return { ok: false, reason: "too-large" };
  }
  const check = checkOverpassBody(bytes, now);
  if (
    !check.ok &&
    check.reason === "not-json" &&
    answerHead(bytes).startsWith("<")
  ) {
    return { ok: false, reason: "error-page" };
  }
  return check.ok ? { ...check, gzip: false, rawBytes: bytes.length } : check;
}

/**
 * An uncompressed answer gets the full head and tail check; a gzip one
 * only its inflated head (a bounded cost), as its tail is reached only by
 * inflating the whole tile, plus the size bounds its length and trailer
 * give for free. A body labelled gzip that is plain JSON (a hop decoded it
 * and kept the header) is checked and stored as raw. Any other encoding
 * was never asked for.
 */
async function checkAnswer(
  bytes: Uint8Array,
  contentEncoding: string | null,
  now: number,
): Promise<AnswerCheck> {
  const encoding = (contentEncoding ?? "").trim().toLowerCase();
  if (encoding === "" || encoding === "identity") return checkRaw(bytes, now);
  if (encoding !== "gzip") return { ok: false, reason: "encoding" };
  if (!hasGzipMagic(bytes)) {
    const head = answerHead(bytes);
    return head.startsWith("{") || head.startsWith("<")
      ? checkRaw(bytes, now)
      : { ok: false, reason: "encoding" };
  }
  const rawBytes = gzipDecodedSize(bytes);
  if (rawBytes === undefined) return { ok: false, reason: "encoding" };
  if (bytes.length > MAX_TILE_GZIP_BYTES || rawBytes > MAX_TILE_DECODED_BYTES) {
    return { ok: false, reason: "too-large" };
  }
  let head: Uint8Array;
  try {
    head = await inflateHead(bytes, BODY_HEAD_BYTES);
  } catch {
    return { ok: false, reason: "encoding" };
  }
  const text = answerHead(head);
  if (text.startsWith("<")) return { ok: false, reason: "error-page" };
  const check = checkOverpassHead(text, now);
  return check.ok ? { ...check, gzip: true, rawBytes } : check;
}

/** What the store says about the tile before any request is sent. */
async function precheck(
  message: FillMessage,
  deps: FillDeps,
  now: number,
): Promise<{
  outcome?: FillOutcome["outcome"];
  existingBase?: string;
  /** No failure on record says anything against the cell itself. */
  unblamed?: boolean;
}> {
  const existing = await deps.bucket.head(tileObjectKey(message.cell));
  const existingBase = existing?.customMetadata?.["osmBase"];
  if (existing !== null && message.kind === "fill")
    return { outcome: "present" };
  // A replace refetches a stored tile whatever its age; with none stored
  // there is nothing to replace (an ordinary fill brings it).
  if (message.kind === "replace" && existing === null) {
    return { outcome: "missing" };
  }
  if (
    message.kind !== "replace" &&
    existing !== null &&
    existingBase !== undefined
  ) {
    const age = now - Date.parse(existingBase);
    if (age < REFRESH_AGE_MS) return { outcome: "fresh" };
  }
  const failure = await readFailure(deps.bucket, message.cell);
  if (failure !== undefined && failure.retryAt > now) {
    return { outcome: "backoff" };
  }
  if (message.kind === "replace") {
    const last = await readLastReplace(deps.bucket, message.cell);
    if (last !== undefined && now - last < REPLACE_MIN_GAP_MS) {
      return { outcome: "too-soon" };
    }
  }
  const daily = await readDaily(deps.bucket, now);
  if (budgetSpent(daily, deps, message.kind === "replace")) {
    return { outcome: "cap" };
  }
  const unblamed =
    failure === undefined || failure.count === 0 || failure.busy === true;
  return { unblamed, ...(existingBase === undefined ? {} : { existingBase }) };
}

async function attemptOnce(
  endpoint: string,
  query: string,
  deps: FillDeps,
): Promise<{ attempt: FillAttempt; fetched?: Fetched }> {
  const started = deps.now();
  const elapsed = (): number => Math.max(0, deps.now() - started);
  // `encodeResponseBody: "manual"` (workerd; Node ignores it) hands over
  // the body as the operator encoded it, so a gzip answer is stored as is.
  const init = {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "Accept-Encoding": "gzip",
      "User-Agent": deps.userAgent,
    },
    body: new URLSearchParams({ data: query }).toString(),
    signal: AbortSignal.timeout(
      deps.attemptTimeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS,
    ),
    encodeResponseBody: "manual",
  } as RequestInit;
  try {
    const response = await deps.fetchImpl(endpoint, init);
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      return {
        attempt: {
          endpoint,
          status: response.status,
          result: "status",
          ms: elapsed(),
        },
      };
    }
    // The bytes as sent: no JSON.parse (CPU), only the bounded checks.
    const bytes = new Uint8Array(await response.arrayBuffer());
    const check = await checkAnswer(
      bytes,
      response.headers.get("content-encoding"),
      deps.now(),
    );
    const base = { endpoint, status: 200, ms: elapsed(), bytes: bytes.length };
    if (!check.ok) return { attempt: { ...base, result: check.reason } };
    return {
      attempt: { ...base, result: "ok" },
      fetched: {
        bytes,
        gzip: check.gzip,
        osmBase: check.osmBase,
        endpoint,
        rawBytes: check.rawBytes,
      },
    };
  } catch {
    return { attempt: { endpoint, result: "error", ms: elapsed() } };
  }
}

/** An answer that says the server has too much to do, whatever the cell. */
function isBusyStatus(status: number | undefined): boolean {
  return (
    status === 408 || status === 429 || (status !== undefined && status >= 500)
  );
}

/** A busy answer, a server error page, or no answer at all. */
function metBusy({ status, result }: FillAttempt): boolean {
  return (
    status === undefined || isBusyStatus(status) || result === "error-page"
  );
}

function operatorRefused(status: number | undefined): boolean {
  return status === 401 || status === 403 || status === 451;
}

/**
 * Runs a write of the fill's bookkeeping; false, and one log line, when it
 * failed for good. It must not turn a fill that did its work into an error.
 */
async function booked(cell: string, work: Promise<unknown>): Promise<boolean> {
  try {
    await work;
    return true;
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    console.log(JSON.stringify({ state: "write-failed", cell, error: text }));
    return false;
  }
}

/**
 * The operators in turn, never in parallel. Each request is counted in the
 * daily state BEFORE it is sent, so a fill the runtime kills mid-way still
 * counts against the cap; a replace's request counts in its share too. A
 * request that cannot be counted is not sent.
 */
async function fetchFromOperators(
  cell: string,
  deps: FillDeps,
  started: number,
  replace: boolean,
): Promise<{ attempts: FillAttempt[]; fetched?: Fetched }> {
  const query = buildTileQuery(
    cellToBoundingBox(cell),
    QUERY_TIMEOUT_SECONDS,
    OVERPASS_SELECT_KEYS,
  );
  const attempts: FillAttempt[] = [];
  const refused = new Set<string>();
  const limit = deps.wallLimitMs ?? DEFAULT_WALL_LIMIT_MS;
  const attemptMs = deps.attemptTimeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS;
  for (const endpoint of deps.endpoints) {
    if (refused.has(operatorOf(endpoint))) continue;
    const now = deps.now();
    if (now - started + attemptMs > limit) break;
    const daily = await readDaily(deps.bucket, now);
    if (budgetSpent(daily, deps, replace)) break;
    const counted = writeDaily(deps.bucket, now, {
      ...daily,
      upstreamRequests: daily.upstreamRequests + 1,
      replaceRequests: daily.replaceRequests + (replace ? 1 : 0),
    });
    if (!(await booked(cell, counted))) break;
    const { attempt, fetched } = await attemptOnce(endpoint, query, deps);
    attempts.push(attempt);
    if (fetched !== undefined) return { attempts, fetched };
    if (
      isBusyStatus(attempt.status) ||
      operatorRefused(attempt.status) ||
      attempt.result === "error-page"
    )
      refused.add(operatorOf(endpoint));
  }
  return { attempts };
}

async function bumpDaily(
  deps: FillDeps,
  change: (day: DailyState) => DailyState,
): Promise<void> {
  const now = deps.now();
  await writeDaily(deps.bucket, now, change(await readDaily(deps.bucket, now)));
}

async function store(
  cell: string,
  fetched: Fetched,
  deps: FillDeps,
): Promise<void> {
  const { gzip, bytes } = fetched;
  await deps.bucket.put(tileObjectKey(cell), bytes, {
    httpMetadata: {
      contentType: "application/json",
      ...(gzip ? { contentEncoding: "gzip" } : {}),
      cacheControl: TILE_CACHE_CONTROL,
    },
    customMetadata: {
      osmBase: fetched.osmBase,
      filledAt: new Date(deps.now()).toISOString(),
      endpoint: new URL(fetched.endpoint).hostname,
      // `checked: head` - the tail of a gzip answer is the reader's check
      // (a viewer's report and the verify job), see fill-tile.ts.md.
      storedAs: gzip ? "upstream-gzip" : "raw",
      checked: gzip ? "head" : "full",
      rawBytes: String(fetched.rawBytes),
    },
  });
}

/** Past the failure record's time, so the retry does not meet the backoff. */
export const RETRY_SLACK_S = 30;

/** A standing refusal leaves the other servers to handle all traffic. */
function allowsHold(attempt: FillAttempt): boolean {
  const { status } = attempt;
  return (
    metBusy(attempt) ||
    operatorRefused(status) ||
    status === 404 ||
    status === 406 ||
    status === 410
  );
}

export async function fillTile(
  message: FillMessage,
  deps: FillDeps,
): Promise<FillOutcome> {
  const started = deps.now();
  const done = (
    outcome: FillOutcome["outcome"],
    extra: Partial<FillOutcome> = {},
  ): FillOutcome => ({
    cell: message.cell,
    kind: message.kind,
    outcome,
    attempts: [],
    wallMs: Math.max(0, deps.now() - started),
    ...extra,
  });

  const pre = await precheck(message, deps, started);
  if (pre.outcome !== undefined) return done(pre.outcome);

  // The failure is recorded BEFORE the first attempt and cleared on success:
  // the runtime can kill a fill mid-way (CPU or wall limit), the queue does
  // not retry it, and only a record written up front turns that kill into
  // backoff instead of a fresh download on the next request.
  // A replace is bounded by its own gap and budget share, not by the bad
  // count: a report is no evidence the tile is bad, so it must not lengthen
  // the backoff a genuine bad tile of the cell earns later. The gap is
  // written up front, so a replace the runtime kills still counts.
  const replace = message.kind === "replace";
  if (replace) await writeLastReplace(deps.bucket, message.cell, started);
  const pending = await recordFailure(
    deps.bucket,
    message.cell,
    started,
    "unfinished",
  );
  const { attempts, fetched } = await fetchFromOperators(
    message.cell,
    deps,
    started,
    replace,
  );
  if (fetched === undefined) {
    const reason = attempts.at(-1)?.result ?? "no-request";
    const now = deps.now();
    // A query refusal such as 400 leaves other cells free to fill.
    const busy = attempts.some(metBusy);
    if (busy && attempts.every(allowsHold)) {
      await booked(
        message.cell,
        writeBusyUntil(deps.bucket, now + BUSY_HOLD_MS),
      );
    }
    // A cell that once failed for itself keeps the long backoff: that the
    // operators are busy now says nothing new about it.
    // A busy server can still serve a query another refused. An invalid
    // tile body is evidence against the cell even alongside a busy server.
    const retryable =
      attempts.length === 0 ||
      (busy &&
        attempts.every(
          (a) => metBusy(a) || (a.status !== undefined && a.status >= 400),
        ));
    const wait =
      pre.unblamed === true && retryable
        ? busyBackoffMs(pending.count)
        : undefined;
    const recorded = await booked(
      message.cell,
      writeFailure(deps.bucket, message.cell, {
        ...pending,
        reason,
        // The count stops climbing too: it is what a failure of the cell
        // itself, or a killed run, would take its wait from.
        ...(wait === undefined
          ? {}
          : {
              count: Math.min(pending.count, BUSY_RETRIES + 1),
              retryAt: now + wait,
              busy: true,
            }),
      }),
    );
    await booked(
      message.cell,
      bumpDaily(deps, (d) => ({ ...d, failures: d.failures + 1 })),
    );
    // A replace has its own gap of a day, so it is not tried again here; nor
    // is a fill whose short wait was not recorded, as it would meet the long
    // one written up front.
    const retries =
      wait !== undefined &&
      recorded &&
      !replace &&
      pending.count <= BUSY_RETRIES;
    return done("failed", {
      attempts,
      ...(retries ? { retryInS: wait / 1000 + RETRY_SLACK_S } : {}),
    });
  }
  const { rawBytes } = fetched;
  const facts = {
    attempts,
    endpoint: new URL(fetched.endpoint).hostname,
    osmBase: fetched.osmBase,
    rawBytes,
  };
  // ISO-8601 UTC strings of one format compare correctly as text. A
  // replace stores the answer even when it is not newer: the stored tile
  // is the one a viewer could not use.
  if (
    !replace &&
    pre.existingBase !== undefined &&
    fetched.osmBase <= pre.existingBase
  ) {
    await booked(
      message.cell,
      deferRefresh(deps.bucket, message.cell, deps.now()),
    );
    return done("kept-newer", facts);
  }
  await store(message.cell, fetched, deps);
  const storedBytes = fetched.bytes.length;
  await booked(message.cell, clearFailure(deps.bucket, message.cell));
  if (replace) {
    await booked(message.cell, clearVerified(deps.bucket, message.cell));
  }
  await booked(
    message.cell,
    bumpDaily(deps, (d) => ({
      ...d,
      fills: d.fills + 1,
      rawBytes: d.rawBytes + rawBytes,
      storedBytes: d.storedBytes + storedBytes,
    })),
  );
  return done("filled", { ...facts, storedBytes });
}

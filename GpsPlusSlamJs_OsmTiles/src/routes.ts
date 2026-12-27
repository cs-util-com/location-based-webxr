/**
 * The Worker's HTTP surface: open GETs of stored tiles, where an app's GET
 * of a missing tile also queues its fill, and the guarded report endpoint
 * that enqueues a verify of a tile a viewer found bad. There is
 * deliberately no list of stored tiles (see routes.ts.md, "No list of
 * stored tiles").
 *
 * @see routes.ts.md
 */

import type {
  FillMessage,
  OsmTilesEnv,
  TileObjectBody,
  TileObjectHead,
} from "./bindings";
import { acceptsBrotli, isTwinOf, twinObjectKey } from "./brotli-twin";
import {
  clearPending,
  clearVerifying,
  LAST_REQUEST_ERROR_KEY,
  listPending,
  listVerifying,
  markPending,
  markVerifying,
  msUntilNextUtcDay,
  readDaily,
  readFailure,
  readLastReplace,
  REPLACE_MIN_GAP_MS,
  PENDING_STALE_MS,
  readVerified,
  readVerifying,
  VERIFIED_TTL_MS,
} from "./fill-state";
import { defaultReplaceCap, REFRESH_AGE_MS } from "./fill-tile";
import {
  REPORT_PREFIX,
  TILE_FILE_SUFFIX,
  TILE_PREFIX,
} from "osm-h3/source/osm-tiles-routes";
import { parseTileCell, tileObjectKey } from "./tile-cell";
import { strongEtag } from "./verify-tile";

export interface RouteDeps {
  readonly env: OsmTilesEnv;
  readonly now: () => number;
  /** Keeps `work` running after the answer is sent (the runtime's own). */
  readonly waitUntil: (work: Promise<unknown>) => void;
}

/** Upstream requests a UTC day may spend when the var is unset or invalid. */
const DEFAULT_DAILY_UPSTREAM_CAP = 300;

/**
 * Verifies of reported tiles a UTC day may run when the var is unset or
 * invalid. A verify costs CPU only (no upstream request); a dense tile's
 * inflate leans on the Free plan's burst budget, so the day is bounded.
 */
const DEFAULT_DAILY_VERIFY_CAP = 50;

/**
 * The limiter key every report shares besides its per-IP one. The per-cell
 * bounds below are check-then-act, so a burst of reports from many
 * addresses can pass them all before any marker exists; this one budget
 * (the limiter binding's rate, per location) bounds what such a burst can
 * queue.
 */
const ALL_REPORTS_KEY = "report:all";

/** Seconds a client should wait after the per-IP limit said no. */
const LIMIT_RETRY_AFTER_S = 60;

/**
 * Queued or running fills at which no further one is queued, when the var is
 * unset or invalid. One cold visit asks for seven cells at once (the
 * visitor's and six neighbours), so this is four such visits, about half an
 * hour of work at 30-75 s a fill. Nobody waits for it.
 */
const DEFAULT_MAX_PENDING_FILLS = 28;

/** Seconds a client should wait after a busy answer. */
const BUSY_RETRY_AFTER_S = 60;

/**
 * Open verifies (queued or running, younger than the stale age) at which
 * the report endpoint answers busy. A verify of a stored tile takes seconds,
 * so honest reports never come near it; it bounds what forged reports
 * spread over many cells can put in front of the fills in the serial queue.
 */
const MAX_OPEN_VERIFIES = 8;

/**
 * The text as a pattern that matches only itself. The route constants live
 * in `osm-h3`, where nobody reads these patterns, so every one of them is
 * escaped, not only those that hold a metacharacter today.
 */
function literal(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const TILE_PATH = new RegExp(
  `^/${literal(TILE_PREFIX)}([^/]+)${literal(TILE_FILE_SUFFIX)}$`,
);
const REPORT_PATH = new RegExp(`^/${literal(REPORT_PREFIX)}([^/]+)$`);
const APP_ORIGIN = /^https:\/\/[a-z0-9-]+\.csutil\.com$/;
const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.csutil\.workers\.dev$/;
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

const SERVICE_TEXT = `osm-tiles: OpenStreetMap data as static files, one per H3 resolution-7 cell.

GET  /${TILE_PREFIX}<cell>${TILE_FILE_SUFFIX}  the Overpass "out geom" JSON of that cell;
                                a missing one is 404, and a request from an
                                app origin has it fetched in the background
POST /${REPORT_PREFIX}<cell>?etag=  report a stored cell as broken; the service
                                checks the stored file itself (app origins only)

Data (c) OpenStreetMap contributors, available under the Open Database
Licence (ODbL) 1.0: https://www.openstreetmap.org/copyright
The files are an unmodified copy of an Overpass server's answer to one
fixed query per cell; the query and this service's source code are in
https://github.com/cs-util-com/location-based-webxr (GpsPlusSlamJs_OsmTiles).
`;

/**
 * The origins whose requests may queue work: every app one label under
 * csutil.com, the branch previews and localhost. No app is named, so a new
 * one needs no change here. A hotlink guard only: an `Origin`
 * header is free for any script, so the real bounds are the per-IP limit
 * and the daily cap.
 */
export function isAllowedFillOrigin(origin: string): boolean {
  return (
    APP_ORIGIN.test(origin) ||
    PREVIEW_ORIGIN.test(origin) ||
    LOCAL_ORIGIN.test(origin)
  );
}

/** The eight 16-bit groups of an IPv6 address, or undefined if it is none. */
function ipv6Groups(address: string): number[] | undefined {
  let text = address.toLowerCase();
  const zone = text.indexOf("%");
  if (zone >= 0) text = text.slice(0, zone);
  // A dotted IPv4 tail stands for the last two groups.
  const dotted = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
  if (dotted !== null) {
    const octets = dotted.slice(2).map(Number);
    if (octets.some((octet) => octet > 255)) return undefined;
    const [a = 0, b = 0, c = 0, d = 0] = octets;
    const high = ((a << 8) | b).toString(16);
    const low = ((c << 8) | d).toString(16);
    text = `${dotted[1] ?? ""}${high}:${low}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return undefined;
  const groupsOf = (part: string): string[] =>
    part === "" ? [] : part.split(":");
  const head = groupsOf(halves[0] ?? "");
  const tail = groupsOf(halves[1] ?? "");
  const missing = 8 - head.length - tail.length;
  // Without `::` all eight groups are written; `::` stands for at least one.
  if (halves.length === 1 ? missing !== 0 : missing < 1) return undefined;
  const groups = [...head, ...Array<string>(missing).fill("0"), ...tail];
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) {
    return undefined;
  }
  return groups.map((group) => parseInt(group, 16));
}

/**
 * The per-IP limiter's key for a client address. One IPv6 host is given a
 * whole /64 (2^64 addresses), so IPv6 is keyed on that prefix, and an IPv4
 * client seen as a v4-mapped IPv6 address on its IPv4 address. An address
 * that cannot be read is kept as it came, never folded into a shared key.
 */
export function rateLimitKey(ip: string): string {
  const address = ip.trim();
  if (!address.includes(":")) return address;
  const groups = ipv6Groups(address);
  if (groups === undefined) return address;
  const [g0, g1, g2, g3, g4, g5, g6 = 0, g7 = 0] = groups;
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0) {
    if (g5 === 0xffff) {
      return `${g6 >> 8}.${g6 & 255}.${g7 >> 8}.${g7 & 255}`;
    }
  }
  const prefix = groups.slice(0, 4).map((group) => group.toString(16));
  return `${prefix.join(":")}::/64`;
}

function clientKey(request: Request): string {
  return rateLimitKey(request.headers.get("cf-connecting-ip") ?? "unknown");
}

function nonNegativeInt(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return raw !== undefined &&
    raw !== "" &&
    Number.isInteger(parsed) &&
    parsed >= 0
    ? parsed
    : fallback;
}

export function dailyUpstreamCap(env: OsmTilesEnv): number {
  return nonNegativeInt(env.DAILY_UPSTREAM_CAP, DEFAULT_DAILY_UPSTREAM_CAP);
}

/**
 * Of the day's upstream budget, the requests replaces may send: the var, or
 * a third of the upstream cap when it is unset or invalid.
 */
export function dailyReplaceCap(env: OsmTilesEnv): number {
  return nonNegativeInt(
    env.DAILY_REPLACE_CAP,
    defaultReplaceCap(dailyUpstreamCap(env)),
  );
}

export function dailyVerifyCap(env: OsmTilesEnv): number {
  return nonNegativeInt(env.DAILY_VERIFY_CAP, DEFAULT_DAILY_VERIFY_CAP);
}

export function maxPendingFills(env: OsmTilesEnv): number {
  return nonNegativeInt(env.MAX_PENDING_FILLS, DEFAULT_MAX_PENDING_FILLS);
}

/** The licence notice every stored tile carries, as there is no list to hold it. */
const LICENSE_LINK = '<https://www.openstreetmap.org/copyright>; rel="license"';
const DATA_LICENSE = "ODbL-1.0; (c) OpenStreetMap contributors";

function openHeaders(): Headers {
  return new Headers({
    "access-control-allow-origin": "*",
    "access-control-expose-headers": "X-Osm-Base, X-Data-License, Link, ETag",
  });
}

function notFound(): Response {
  const headers = openHeaders();
  headers.set("cache-control", "no-store");
  headers.set("content-type", "text/plain; charset=utf-8");
  return new Response("not found\n", { status: 404, headers });
}

function tileHeaders(object: TileObjectHead): Headers {
  const headers = openHeaders();
  const meta = object.httpMetadata;
  headers.set("content-type", meta?.contentType ?? "application/json");
  if (meta?.contentEncoding !== undefined) {
    headers.set("content-encoding", meta.contentEncoding);
  }
  headers.set("cache-control", meta?.cacheControl ?? "public, max-age=86400");
  headers.set("etag", object.httpEtag);
  // One URL, several encodings: a shared cache must keep them apart.
  headers.set("vary", "Accept-Encoding");
  headers.set("link", LICENSE_LINK);
  headers.set("x-data-license", DATA_LICENSE);
  const base = object.customMetadata?.["osmBase"];
  if (base !== undefined) headers.set("x-osm-base", base);
  return headers;
}

/**
 * A response whose body is the stored gzip or brotli, sent as is. Without
 * `encodeBody: "manual"` the Workers runtime compresses the body a second
 * time under the same header. An object stored uncompressed is sent as a
 * plain response instead, which the edge compresses per client.
 *
 * No Cache API in front of R2, measured: `caches.default` keeps such a body
 * as if it were plain content and gzips it again on every hit, so a client
 * decoding once received gzip instead of JSON. R2 alone answered the 3 MB
 * Cologne tile as fast as the cache did (1.5-2.0 s either way, one client).
 */
function passThrough(
  body: ReadableStream | null,
  status: number,
  headers: Headers,
): Response {
  const init = { status, headers, encodeBody: "manual" } as ResponseInit;
  return new Response(body, init);
}

/**
 * The cell's brotli twin, for a client that can read it. The edge overwrites
 * the request's `Accept-Encoding` and keeps the client's own in `cf`. A twin
 * that cannot be read is no reason to fail: the stored file is served.
 */
async function readTwin(
  request: Request,
  cell: string,
  env: OsmTilesEnv,
): Promise<TileObjectBody | null> {
  if (env.BROTLI_TWINS !== "on") return null;
  const { cf } = request as {
    cf?: { readonly clientAcceptEncoding?: string | null };
  };
  if (!acceptsBrotli(cf?.clientAcceptEncoding)) return null;
  return env.TILES.get(twinObjectKey(cell)).catch(() => null);
}

/**
 * The headers of a twin are the stored file's but for the encoding. The
 * ETag is that file's in its weak form (same data, other bytes), so a report
 * of what a client read from the twin names the stored file.
 */
function twinHeaders(object: TileObjectHead): Headers {
  const headers = tileHeaders(object);
  headers.set("content-encoding", "br");
  headers.set("etag", `W/${object.httpEtag}`);
  return headers;
}

async function serveTile(
  request: Request,
  rawCell: string,
  deps: RouteDeps,
): Promise<Response> {
  const cell = parseTileCell(rawCell);
  if (cell === undefined) return notFound();
  const head = request.method === "HEAD";
  const key = tileObjectKey(cell);
  if (head) {
    const object = await deps.env.TILES.head(key);
    if (object === null) return notFound();
    return new Response(null, { status: 200, headers: tileHeaders(object) });
  }
  // Both at once: a look at one before the other costs a round trip.
  const [object, twin] = await Promise.all([
    deps.env.TILES.get(key),
    readTwin(request, cell, deps.env),
  ]);
  const missing = object === null;
  if (
    (missing || isOld(object, deps.now())) &&
    isAllowedFillOrigin(request.headers.get("origin") ?? "")
  ) {
    const kind = missing ? "fill" : "refresh";
    deps.waitUntil(queueFill(cell, kind, clientKey(request), deps));
  }
  const useTwin = !missing && twin !== null && isTwinOf(twin, object);
  const unused = useTwin ? object : twin;
  await unused?.body.cancel().catch(() => undefined);
  if (missing) return notFound();
  if (useTwin) return passThrough(twin.body, 200, twinHeaders(object));
  const headers = tileHeaders(object);
  if (object.httpMetadata?.contentEncoding === undefined) {
    return new Response(object.body, { status: 200, headers });
  }
  return passThrough(object.body, 200, headers);
}

function fillCors(origin: string): Headers {
  return new Headers({ "access-control-allow-origin": origin, vary: "Origin" });
}

function fillAnswer(
  status: number,
  body: Record<string, unknown>,
  origin: string,
  retryAfterS?: number,
): Response {
  const headers = fillCors(origin);
  headers.set("content-type", "application/json");
  headers.set("cache-control", "no-store");
  if (retryAfterS !== undefined) {
    headers.set("retry-after", String(retryAfterS));
    headers.set("access-control-expose-headers", "Retry-After");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function isOld(object: TileObjectHead, now: number): boolean {
  const base = Date.parse(object.customMetadata?.["osmBase"] ?? "");
  return Number.isFinite(base) && now - base >= REFRESH_AGE_MS;
}

/** A request log line would carry the visitor's address with the cell. */
export async function recordRequestError(
  env: OsmTilesEnv,
  now: () => number,
  kind: FillMessage["kind"] | "fetch" | "background",
  error: unknown,
  cell?: string,
): Promise<void> {
  try {
    const text = error instanceof Error ? error.message : error;
    const record = {
      at: now(),
      cell,
      kind,
      error: typeof text === "string" ? text.slice(0, 512) : "unknown error",
    };
    await env.TILES.put(LAST_REQUEST_ERROR_KEY, JSON.stringify(record));
  } catch {
    // A diagnostic must never change the answer or reject background work.
  }
}

async function clientLimited(env: OsmTilesEnv, key: string): Promise<boolean> {
  try {
    const result = await env.FILL_LIMITER?.limit({ key });
    return result !== undefined && !result.success;
  } catch {
    // This binding sees the address and could echo its key in the error.
    throw new Error("rate limiter failed");
  }
}

/**
 * Marks the cell pending and sends the message; false when either failed,
 * with the marker removed again so it does not count as backlog.
 */
async function enqueue(
  message: FillMessage,
  deps: RouteDeps,
): Promise<boolean> {
  try {
    await markPending(deps.env.TILES, message.cell, message.at);
    await deps.env.FILL_QUEUE.send(message);
    return true;
  } catch (error) {
    await clearPending(deps.env.TILES, message.cell).catch(() => undefined);
    await recordRequestError(
      deps.env,
      deps.now,
      message.kind,
      error,
      message.cell,
    );
    return false;
  }
}

function unavailable(origin: string): Response {
  return fillAnswer(503, { status: "unavailable" }, origin, BUSY_RETRY_AFTER_S);
}

/**
 * Queues the fill of a missing tile, or the refresh of an old one, after the
 * visitor has been answered. It runs in `waitUntil`, so nobody sees its
 * result: a bound that says no drops the request, and the next GET of the
 * cell asks again. Never throws.
 */
async function queueFill(
  cell: string,
  kind: "fill" | "refresh",
  ip: string,
  deps: RouteDeps,
): Promise<void> {
  const { env } = deps;
  const now = deps.now();
  try {
    if (await clientLimited(env, ip)) return;
    // A running fill writes its failure record before its first attempt, so
    // this also stops a second message for a fill that is under way.
    const failure = await readFailure(env.TILES, cell);
    if (failure !== undefined && failure.retryAt > now) return;
    const pending = await listPending(env.TILES, now);
    if (pending.some((p) => p.cell === cell)) return;
    if (pending.length >= maxPendingFills(env)) return;
    const daily = await readDaily(env.TILES, now);
    if (daily.upstreamRequests >= dailyUpstreamCap(env)) return;
  } catch (error) {
    await recordRequestError(env, deps.now, kind, error, cell);
    return;
  }
  await enqueue({ cell, kind, at: now }, deps);
}

/**
 * The report endpoint's guards, in order: the origin allowlist (403), the
 * preflight, cell validation (400) and the per-IP limit (429). Returns the
 * answer to send, or the checked cell.
 */
async function guardPost(
  request: Request,
  rawCell: string,
  deps: RouteDeps,
): Promise<Response | { cell: string; origin: string }> {
  const origin = request.headers.get("origin") ?? "";
  if (!isAllowedFillOrigin(origin)) {
    return new Response("origin not allowed\n", { status: 403 });
  }
  if (request.method === "OPTIONS") {
    const headers = fillCors(origin);
    headers.set("access-control-allow-methods", "POST, OPTIONS");
    headers.set("access-control-max-age", "86400");
    return new Response(null, { status: 204, headers });
  }
  const cell = parseTileCell(rawCell);
  if (cell === undefined) {
    return fillAnswer(400, { status: "invalid-cell" }, origin);
  }
  const key = `report:${clientKey(request)}`;
  if (await clientLimited(deps.env, key)) {
    return fillAnswer(429, { status: "limited" }, origin, LIMIT_RETRY_AFTER_S);
  }
  return { cell, origin };
}

/**
 * A viewer found the stored tile bad (not JSON, no elements, a remark).
 * The report queues a verify of the object it names, and the serial
 * consumer deletes only a tile whose stored bytes are bad. A report of an
 * object the verify cannot settle (judged good recently, or a verify that
 * did not finish) queues a replace instead: an upstream refetch, bounded
 * per cell by a 24 h gap and per day by the replace share of the upstream
 * budget. So a forged report can cost CPU and, within those bounds,
 * upstream requests, but it never deletes a good tile.
 */
async function handleReport(
  request: Request,
  rawCell: string,
  deps: RouteDeps,
): Promise<Response> {
  const guard = await guardPost(request, rawCell, deps);
  if (guard instanceof Response) return guard;
  const { cell, origin } = guard;
  const named = new URL(request.url).searchParams.get("etag");
  if (named === null || named === "") {
    return fillAnswer(400, { status: "invalid-etag" }, origin);
  }
  const existing = await deps.env.TILES.head(tileObjectKey(cell));
  if (existing === null) return fillAnswer(200, { status: "missing" }, origin);
  if (strongEtag(named) !== existing.httpEtag) {
    return fillAnswer(200, { status: "stale" }, origin);
  }
  const now = deps.now();
  const checking = fillAnswer(202, { status: "checking" }, origin);
  const memo = await readVerified(deps.env.TILES, cell);
  if (memo?.etag === existing.httpEtag) {
    const age = now - memo.at;
    // A verify of this object that started may still run; one that started
    // longer ago than a run can last was killed, and would be again.
    if (memo.state === "started" && age < PENDING_STALE_MS) return checking;
    // Judged good recently, or never judged: the verify cannot settle this
    // report, so the tile is refetched instead. An old good memo is
    // verified again.
    if (memo.state === "started" || age < VERIFIED_TTL_MS) {
      return answerReplace(cell, origin, now, deps);
    }
  }
  // One message per open verify of this object, however often it is
  // reported: the marker is written before the send and cleared by the
  // consumer, and it lapses after the stale age (a lost or killed run).
  const open = await readVerifying(deps.env.TILES, cell, now);
  if (open?.etag === existing.httpEtag) return checking;
  const daily = await readDaily(deps.env.TILES, now);
  if (daily.verifies >= dailyVerifyCap(deps.env)) {
    const wait = Math.ceil(msUntilNextUtcDay(now) / 1000);
    return fillAnswer(503, { status: "cap" }, origin, wait);
  }
  const backlog = await listVerifying(deps.env.TILES, now);
  if (backlog.filter((m) => m.cell !== cell).length >= MAX_OPEN_VERIFIES) {
    return fillAnswer(503, { status: "busy" }, origin, BUSY_RETRY_AFTER_S);
  }
  const spent = await reportBudgetSpent(origin, deps);
  if (spent !== undefined) return spent;
  return (await enqueueVerify(cell, existing.httpEtag, now, deps))
    ? checking
    : unavailable(origin);
}

/**
 * A refetch of a reported tile the verify cannot judge bad, bounded like a
 * fill and further: the cell's backoff, at most one replace of a cell per
 * 24 h (a replace leaves the bad count alone, as a report is no evidence),
 * one message per cell, the day's upstream cap and its replace share, and
 * the backlog. It never deletes: the old file serves until the new one is
 * stored.
 */
async function answerReplace(
  cell: string,
  origin: string,
  now: number,
  deps: RouteDeps,
): Promise<Response> {
  const failure = await readFailure(deps.env.TILES, cell);
  if (failure !== undefined && failure.retryAt > now) {
    const wait = Math.ceil((failure.retryAt - now) / 1000);
    return fillAnswer(503, { status: "backoff" }, origin, wait);
  }
  const last = await readLastReplace(deps.env.TILES, cell);
  if (last !== undefined && now - last < REPLACE_MIN_GAP_MS) {
    const wait = Math.ceil((last + REPLACE_MIN_GAP_MS - now) / 1000);
    return fillAnswer(503, { status: "backoff" }, origin, wait);
  }
  const replacing = fillAnswer(202, { status: "replacing" }, origin);
  const pending = await listPending(deps.env.TILES, now);
  if (pending.some((p) => p.cell === cell)) return replacing;
  const daily = await readDaily(deps.env.TILES, now);
  if (
    daily.upstreamRequests >= dailyUpstreamCap(deps.env) ||
    daily.replaceRequests >= dailyReplaceCap(deps.env)
  ) {
    const wait = Math.ceil(msUntilNextUtcDay(now) / 1000);
    return fillAnswer(503, { status: "cap" }, origin, wait);
  }
  if (pending.length >= maxPendingFills(deps.env)) {
    return fillAnswer(503, { status: "busy" }, origin, BUSY_RETRY_AFTER_S);
  }
  const spent = await reportBudgetSpent(origin, deps);
  if (spent !== undefined) return spent;
  const message = { cell, kind: "replace", at: now } as const;
  return (await enqueue(message, deps)) ? replacing : unavailable(origin);
}

/**
 * Takes a token of the budget all reports share (`report:all`), right
 * before a report's queue send: a `429` to answer when it is spent, else
 * undefined. Only a report that queues work draws on it, so repeats that
 * queue nothing (a verify already open, a cell in backoff) and junk
 * reports cannot spend it for the real ones.
 */
async function reportBudgetSpent(
  origin: string,
  deps: RouteDeps,
): Promise<Response | undefined> {
  const all = await deps.env.FILL_LIMITER?.limit({ key: ALL_REPORTS_KEY });
  if (all === undefined || all.success) return undefined;
  return fillAnswer(429, { status: "limited" }, origin, LIMIT_RETRY_AFTER_S);
}

/** Marks the verify open and sends it; false (marker removed) on failure. */
async function enqueueVerify(
  cell: string,
  etag: string,
  now: number,
  deps: RouteDeps,
): Promise<boolean> {
  try {
    await markVerifying(deps.env.TILES, cell, etag, now);
    await deps.env.FILL_QUEUE.send({ cell, kind: "verify", at: now, etag });
    return true;
  } catch (error) {
    await clearVerifying(deps.env.TILES, cell).catch(() => undefined);
    await recordRequestError(deps.env, deps.now, "verify", error, cell);
    return false;
  }
}

export async function handleRequest(
  request: Request,
  deps: RouteDeps,
): Promise<Response> {
  const path = new URL(request.url).pathname;
  const report = REPORT_PATH.exec(path);
  if (report !== null) {
    if (request.method !== "POST" && request.method !== "OPTIONS") {
      return new Response("method not allowed\n", { status: 405 });
    }
    return handleReport(request, report[1] as string, deps);
  }
  const readable = request.method === "GET" || request.method === "HEAD";
  const tile = TILE_PATH.exec(path);
  if (tile !== null) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: openHeaders() });
    }
    if (!readable) return new Response("method not allowed\n", { status: 405 });
    return serveTile(request, tile[1] as string, deps);
  }
  if (path === "/" && readable) {
    return new Response(SERVICE_TEXT, {
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  return notFound();
}

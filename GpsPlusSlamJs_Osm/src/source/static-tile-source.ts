/**
 * A static tile host in front of the direct Overpass race.
 *
 * One request per tile: "give me cell X". When the host has the file, it is
 * the answer; when it has not, the host stores the cell itself, in its own
 * time, and this source hands the tile to the `fallback` source (the race)
 * at once. It does the same on any error, but a connection that went dead is
 * tried once more first. A host that gave no answer at all
 * (a network error, or silence for the whole quiet limit) is not asked for a
 * while, so it costs one such wait and not one per tile. When the race fails
 * too, the host is asked a last time, unless this tile asked it a moment ago,
 * its stored file was bad, or another tile's last ask has just got no answer.
 * The two never run for one tile at the same time. A stored file that is not a
 * complete Overpass answer goes to the race too, and is reported to the host
 * once.
 *
 * @see static-tile-source.ts.md
 */

import type {
  FetchTileOptions,
  OsmDataSource,
  OsmTileResult,
} from "./osm-data-source.js";
import { OSM_ATTRIBUTION, elapsedMs, osmBaseMs } from "./osm-data-source.js";
import { parseOverpassJson } from "../model/overpass-parser.js";
import { OVERPASS_SCHEMA_VERSION } from "./overpass-query.js";
import {
  REPORT_PREFIX,
  TILE_FILE_SUFFIX,
  TILE_PREFIX,
} from "./osm-tiles-routes.js";
import { abortError } from "./backoff.js";
import { composeSignals } from "./compose-signals.js";
import { QuietLimit } from "./quiet-limit.js";
import { monotonicNow } from "../utils/monotonic-now.js";
import { partialOverpassRemark } from "./overpass-source.js";

export interface StaticTileSourceOptions {
  /** The host's origin, e.g. `https://osm-tiles.example.workers.dev`. */
  readonly baseUrl: string;
  /** Where a tile goes when the host cannot serve it (the direct race). */
  readonly fallback: OsmDataSource;
  readonly fetchImpl?: typeof fetch;
  /** Epoch milliseconds (provenance). */
  readonly now?: () => number;
  /**
   * Monotonic clock for the no-answer memory and the `timings` durations: a
   * jump of the wall clock must change neither.
   */
  readonly monotonicNow?: () => number;
  /**
   * How long the host is not asked anything after it gave no answer (a
   * network error, or no headers within the quiet limit) and answered no
   * other request meanwhile. Default 10 min.
   */
  readonly noAnswerMemoryMs?: number;
  /**
   * How long a request to the host may bring nothing new (no headers, no
   * further piece of the body) before it is given up. Not a limit on the
   * whole download: one that still brings bytes is never cut. Default 20 s.
   */
  readonly quietLimitMs?: number;
}

/**
 * Chosen by a sweep over simulated lines; the sidecar has it, and what would
 * change it.
 */
const DEFAULT_QUIET_LIMIT_MS = 20_000;

/**
 * How often the host is asked for a tile before the race: once, and once more
 * when the connection went dead under the first request.
 */
const TRIES_BEFORE_RACE = 2;

/**
 * How long no tile makes its last ask after one met only silence. The last ask
 * goes to a host that is left alone, so without this every tile of a load
 * would wait for a dead host once the race fails too. It is much shorter than
 * the default no-answer memory, and never outlasts a shorter one: a tile that
 * got nothing anywhere needs the host more than one the race can still serve.
 */
const LAST_ASK_PAUSE_MS = 60_000;

/**
 * How long after a tile's own request to the host its last ask is worth making.
 * The public servers can fail in no time (their client has no slot free, or the
 * phone no network), and asking again at once would repeat what was just learnt:
 * a third quiet limit at a dead host, or a second 404. 10 s is the soonest a
 * caller retries a failed tile, so no ask comes earlier than a retry would.
 */
const LAST_ASK_MIN_GAP_MS = 10_000;

const DEFAULT_NO_ANSWER_MEMORY_MS = 10 * 60_000;

/**
 * The host answered, but not with this tile (an error status): the race for
 * this tile, and nothing learnt about others.
 */
class HostDeclined extends Error {
  override readonly name = "HostDeclined";
}

/**
 * The host answered 200 and the body then stopped: it went quiet for the whole
 * limit, or the stream dropped. The connection's fault, not the host's.
 */
class BodyStopped extends Error {
  override readonly name = "BodyStopped";
}

/**
 * The stored file is not a complete Overpass answer (not JSON, no `elements`
 * array, or a top-level `remark`, Overpass's mark of a partial answer). The
 * host is fine; this one file is bad: the race.
 */
class BadStoredTile extends Error {
  override readonly name = "BadStoredTile";
}

/**
 * A request that got no HTTP answer at all (a network error, or no headers
 * within the quiet limit). `answersAtSend` is how many HTTP answers the
 * host had given when it was sent: only a silence that no later answer
 * overtook says the host is gone. `timedOut` tells the silence of a whole
 * quiet limit from a request that failed before it.
 */
class NoAnswer extends Error {
  override readonly name = "NoAnswer";
  readonly answersAtSend: number;
  readonly timedOut: boolean;
  constructor(answersAtSend: number, timedOut: boolean, cause: unknown) {
    super(`no answer: ${cause instanceof Error ? cause.name : typeof cause}`, {
      cause,
    });
    this.answersAtSend = answersAtSend;
    this.timedOut = timedOut;
  }
}

/**
 * What one `fetchTile` has spent so far: when it began, and how many attempts
 * it made. The tries at the host and the read past the browser cache count one
 * each, and the whole race counts as one: what it did inside is lost with its
 * error.
 */
interface Spent {
  readonly startedAt: number;
  attempts: number;
}

/**
 * What the wait for a last ask came to: the host answered something (to it or
 * to any other request), it gave no answer, or the ask's caller stopped it,
 * which says nothing about the host.
 */
type LastAskEnd = "answered" | "unanswered" | "stopped";

/** A last ask that waits for the host's headers; `end` counts once. */
interface LastAsk {
  readonly ended: Promise<LastAskEnd>;
  readonly end: (how: LastAskEnd) => void;
}

/** `promise`, or an `AbortError` the moment the caller stops. */
function unlessStopped<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  if (signal === undefined) return promise;
  return new Promise((resolve, reject) => {
    const stop = () => {
      reject(abortError());
    };
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    void promise.then((value) => {
      signal.removeEventListener("abort", stop);
      resolve(value);
    });
  });
}

/** Releases a body nobody reads; a rejected cancel() changes nothing. */
async function discardBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

/** The parsed stored answer, or the error when it is not a complete one. */
function checkStored(text: string, tile: string): object | BadStoredTile {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return new BadStoredTile(`tile ${tile} is not JSON`);
  }
  if (typeof payload !== "object" || payload === null) {
    return new BadStoredTile(`tile ${tile} is not a JSON object`);
  }
  if (!Array.isArray((payload as { elements?: unknown }).elements)) {
    return new BadStoredTile(`tile ${tile} has no elements array`);
  }
  const remark = partialOverpassRemark(payload);
  if (remark !== undefined) {
    return new BadStoredTile(`tile ${tile} is a partial answer: ${remark}`);
  }
  return payload;
}

/**
 * The caller gave up: nothing is learnt, and nobody wants the tile. Asked of
 * the caller's own signal, never of the error's name: Chromium fails a body
 * with an `AbortError` too when it was a time limit that ran out.
 */
function callerStopped(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/** A request that ran into the silence of a whole quiet limit, unanswered. */
function metSilence(error: unknown): error is NoAnswer {
  return error instanceof NoAnswer && error.timedOut;
}

/** The request failed on its connection, after a wait or half a tile. */
function connectionDied(error: unknown): boolean {
  return metSilence(error) || error instanceof BodyStopped;
}

function requireBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new RangeError(`StaticTileSource: invalid baseUrl ${raw}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new RangeError(`StaticTileSource: baseUrl must be http(s): ${raw}`);
  }
  return url.origin;
}

function requireMs(name: string, value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`StaticTileSource: ${name} must be >= 0`);
  }
  return value;
}

function requirePositiveMs(name: string, value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`StaticTileSource: ${name} must be > 0`);
  }
  return value;
}

export class StaticTileSource implements OsmDataSource {
  readonly attribution = OSM_ATTRIBUTION;
  readonly sourceId: string;

  private readonly origin: string;
  private readonly fallback: OsmDataSource;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly monotonicNow: () => number;
  private readonly noAnswerMemoryMs: number;
  private readonly quietLimitMs: number;
  /**
   * Until when the host is not asked at all (`monotonicNow`): set when a request
   * got no HTTP answer (a network error, or no headers within the quiet
   * limit), so a host that does not answer costs one such wait per while,
   * not one per tile.
   */
  private unreachableUntil = Number.NEGATIVE_INFINITY;
  /** Until when no tile makes its last ask; see `LAST_ASK_PAUSE_MS`. */
  private noLastAskUntil = Number.NEGATIVE_INFINITY;
  /** The one last ask the host has not answered yet. */
  private lastAsk: LastAsk | undefined;
  /**
   * How many HTTP answers the host has given. A request that got none marks
   * the host unreachable only if this has not grown since it was sent: one
   * already running when another got an answer says nothing newer about
   * the host. A count, not a time: an answer in the same millisecond as a
   * send is ordered right either way, and a clock jump changes nothing.
   */
  private answers = 0;
  /** Tiles already reported bad in this session. */
  private readonly reported = new Set<string>();
  /** Tiles already re-read past the browser cache in this session. */
  private readonly rereadPastCache = new Set<string>();
  /** Tiles whose bad file was already logged in this session. */
  private readonly warned = new Set<string>();

  constructor(options: StaticTileSourceOptions) {
    this.origin = requireBaseUrl(options.baseUrl);
    this.sourceId = `static:${new URL(this.origin).host}`;
    this.fallback = options.fallback;
    this.fetchImpl =
      options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    this.now = options.now ?? (() => Date.now());
    this.monotonicNow = options.monotonicNow ?? monotonicNow;
    this.noAnswerMemoryMs = requireMs(
      "noAnswerMemoryMs",
      options.noAnswerMemoryMs ?? DEFAULT_NO_ANSWER_MEMORY_MS,
    );
    this.quietLimitMs = requirePositiveMs(
      "quietLimitMs",
      options.quietLimitMs ?? DEFAULT_QUIET_LIMIT_MS,
    );
  }

  async fetchTile(
    tile: string,
    options?: FetchTileOptions,
  ): Promise<OsmTileResult> {
    const signal = options?.signal;
    if (signal?.aborted === true) throw abortError();
    try {
      return await this.load(tile, options);
    } catch (error) {
      // Whatever failed in the moment of the stop, or whatever reason the
      // caller gave it: callers know a stop by its name alone.
      if (callerStopped(signal) && !isAbortError(error)) throw abortError();
      throw error;
    }
  }

  /** The tile from the host or the race; `fetchTile` names a stop. */
  private async load(
    tile: string,
    options: FetchTileOptions | undefined,
  ): Promise<OsmTileResult> {
    const signal = options?.signal;
    const spent: Spent = {
      startedAt: this.monotonicNow(),
      attempts: 0,
    };
    const stored = await this.askHost(tile, options ?? {}, spent);
    if (stored !== undefined) return stored;
    // A stop while the body of a 404 was discarded fails no request.
    if (callerStopped(signal)) throw abortError();
    const raceStartedAt = this.monotonicNow();
    try {
      return await this.fallback.fetchTile(tile, options);
    } catch (error) {
      if (callerStopped(signal)) throw error;
      const askedJustNow =
        spent.attempts > 0 &&
        this.monotonicNow() - raceStartedAt < LAST_ASK_MIN_GAP_MS;
      if (askedJustNow) throw error;
      spent.attempts++;
      const late = await this.askOnceMore(tile, signal, spent);
      if (late !== undefined) return late;
      throw error;
    }
  }

  /**
   * The last ask, after the race failed too: one request, also to a host that
   * is left alone. The race took its time, and the line or the host may be
   * back; a silence of minutes ago is no reason to end without the tile. Not
   * for a tile whose stored file was bad: that is a full download of a file
   * the host replaces in its own time.
   *
   * One at a time until the host answers: tiles loaded side by side fail side
   * by side, and one request tells all of them that the host is still dead.
   * The others wait for it rather than give up, or a host that is back would
   * bring only one of them. Its answer releases them all at once: queued again
   * they would wait for each other's headers, and end with a later silence
   * although the host has just answered.
   */
  private async askOnceMore(
    tile: string,
    signal: AbortSignal | undefined,
    spent: Spent,
  ): Promise<OsmTileResult | undefined> {
    if (this.warned.has(tile)) return undefined;
    let released = false;
    while (!released && this.lastAsk !== undefined) {
      const how = await unlessStopped(this.lastAsk.ended, signal);
      if (how === "unanswered") return undefined;
      released = how === "answered";
    }
    if (this.monotonicNow() < this.noLastAskUntil) return undefined;
    // In one step with the end of the wait: of several tiles that wake after a
    // stop, the next one must see this ask.
    const ask = this.beginLastAsk(!released);
    try {
      return await this.read(tile, signal, spent);
    } catch (error) {
      if (callerStopped(signal)) throw error;
      if (error instanceof NoAnswer) ask.end("unanswered");
      if (metSilence(error)) this.noteLastAskSilence(error);
      return undefined;
    } finally {
      // Without effect after an answer or a silence: only a stop is left.
      ask.end("stopped");
    }
  }

  /** Leaves the host alone and pauses the last asks, unless overtaken. */
  private noteLastAskSilence(silence: NoAnswer): void {
    if (!this.noteSilence(silence)) return;
    this.noLastAskUntil =
      this.monotonicNow() + Math.min(LAST_ASK_PAUSE_MS, this.noAnswerMemoryMs);
  }

  /** With `othersWait`, the tiles that fail meanwhile wait for its end. */
  private beginLastAsk(othersWait: boolean): LastAsk {
    let settle: (how: LastAskEnd) => void = () => undefined;
    const ask: LastAsk = {
      ended: new Promise((resolve) => {
        settle = resolve;
      }),
      end: (how) => {
        if (this.lastAsk === ask) this.lastAsk = undefined;
        settle(how);
      },
    };
    if (othersWait) this.lastAsk = ask;
    return ask;
  }

  /**
   * The host's tile, or `undefined` when the race has to fetch it. A request
   * whose connection went dead (silence, or a body that stopped) is made once
   * more on a new one: on a lossy line that is most often all it takes. A
   * request that failed at once is not: nothing was lost by going on.
   */
  private async askHost(
    tile: string,
    { signal, speculative }: FetchTileOptions,
    spent: Spent,
  ): Promise<OsmTileResult | undefined> {
    const failures: unknown[] = [];
    while (!this.leftAlone()) {
      try {
        return await this.read(tile, signal, spent);
      } catch (error) {
        if (callerStopped(signal)) throw error;
        failures.push(error);
        if (connectionDied(error) && failures.length < TRIES_BEFORE_RACE) {
          continue;
        }
        this.noteFailures(failures, speculative === true);
        return undefined;
      }
    }
    return undefined;
  }

  /** What the failed tries of one tile say about the host. */
  private noteFailures(failures: readonly unknown[], speculative: boolean) {
    // A host that sent headers to one of them is there; the line failed.
    if (failures.some((failure) => failure instanceof BodyStopped)) return;
    // The last silence, kept as the error itself: it carries the answer count
    // of its own request, and a second try sent after another tile's answer
    // would vouch for a silence that answer overtook.
    const silence = failures.filter(metSilence).at(-1);
    if (silence !== undefined) this.noteSilence(silence);
    else if (failures.length === 1 && !speculative) {
      this.noteSilence(failures[0]);
    }
  }

  /** Whether the host gave no answer a while ago and is not asked yet. */
  private leftAlone(): boolean {
    return this.monotonicNow() < this.unreachableUntil;
  }

  /**
   * Leaves the host alone for a while when it did not answer, and no later
   * answer overtook that silence. Says whether it did.
   *
   * `noteFailures` calls it after the silence of a whole quiet limit, whoever
   * asked: the next visible tile would wait as long for the same silence. It
   * passes that silence, not a later failure of the second try. A
   * request that failed at once counts only as a visible tile's first one. A
   * background request often meets a moment without a network, and so does the
   * second try after a dropped body; closing the host for that would send the
   * visible tiles after it to the slower race.
   */
  private noteSilence(error: unknown): boolean {
    if (!(error instanceof NoAnswer)) return false;
    if (error.answersAtSend !== this.answers) return false;
    this.unreachableUntil = this.monotonicNow() + this.noAnswerMemoryMs;
    return true;
  }

  private tileUrl(tile: string): string {
    return `${this.origin}/${TILE_PREFIX}${tile}${TILE_FILE_SUFFIX}`;
  }

  private reportUrl(tile: string, etag: string): string {
    return `${this.origin}/${REPORT_PREFIX}${tile}?etag=${encodeURIComponent(etag)}`;
  }

  /**
   * One request to the host, read by `use`, both under one quiet limit; the
   * caller's signal, when given, still aborts it. A failure with no HTTP
   * answer, other than a caller abort, is rethrown as a `NoAnswer` stamped
   * with the host's answer count when it was sent.
   */
  private async request<T>(
    url: string,
    signal: AbortSignal | undefined,
    init: { readonly method?: "POST"; readonly cache?: RequestCache },
    use: (response: Response, limit: QuietLimit) => Promise<T>,
  ): Promise<T> {
    const limit = new QuietLimit(this.quietLimitMs);
    try {
      return await use(await this.send(url, signal, init, limit), limit);
    } finally {
      limit.stop();
    }
  }

  private async send(
    url: string,
    signal: AbortSignal | undefined,
    init: { readonly method?: "POST"; readonly cache?: RequestCache },
    limit: QuietLimit,
  ): Promise<Response> {
    const limited = composeSignals(signal, limit.signal);
    const answersAtSend = this.answers;
    try {
      const response = await this.fetchImpl(url, {
        ...init,
        ...(limited === undefined ? {} : { signal: limited }),
      });
      limit.heard();
      // An HTTP answer, whatever its status: the host is there, even if a
      // request running beside this one got none and marked it unreachable.
      this.unreachableUntil = Number.NEGATIVE_INFINITY;
      this.noLastAskUntil = Number.NEGATIVE_INFINITY;
      this.answers++;
      this.lastAsk?.end("answered");
      return response;
    } catch (error) {
      if (callerStopped(signal)) throw error;
      throw new NoAnswer(answersAtSend, limit.signal.aborted, error);
    }
  }

  /** The stored tile, `undefined` on a 404, a throw on anything else. */
  private async read(
    tile: string,
    signal: AbortSignal | undefined,
    spent: Spent,
  ): Promise<OsmTileResult | undefined> {
    spent.attempts++;
    const judged = await this.readAndJudge(tile, signal, spent);
    if (judged === undefined) return undefined;
    const { stored, transportMs, decodeStart, checked } = judged;
    if (checked instanceof BadStoredTile) {
      // Warned and reported once per tile, speculative reads included: a
      // ring warm often reaches a tile first and the cache in front keeps
      // its result, so no later read may ever see the tile, and a tile
      // never reported is never replaced. The host bounds reports per
      // address and per day.
      this.warnOnce(tile, checked);
      this.reportBad(tile, stored.etag);
      throw checked;
    }
    const payload = checked;
    const decodeMs = elapsedMs(decodeStart, this.monotonicNow());
    const parseStart = this.monotonicNow();
    const parsed = parseOverpassJson(payload);
    return {
      tile,
      features: parsed.features,
      fetchedAt: osmBaseMs(parsed.osmBaseTimestamp) ?? this.now(),
      sourceId: this.sourceId,
      schemaVersion: OVERPASS_SCHEMA_VERSION,
      skipped: parsed.skipped,
      ...(parsed.osmBaseTimestamp !== undefined
        ? { osmBaseTimestamp: parsed.osmBaseTimestamp }
        : {}),
      timings: {
        servedBy: "network",
        slotWaitMs: 0,
        transportMs,
        decodeMs,
        parseMs: elapsedMs(parseStart, this.monotonicNow()),
        attempts: spent.attempts,
      },
    };
  }

  /**
   * Reads a stored tile and checks it, `undefined` for a missing tile.
   * A bad first copy is read once more past the browser cache (see below);
   * the result names the copy that was judged.
   */
  private async readAndJudge(
    tile: string,
    signal: AbortSignal | undefined,
    spent: Spent,
  ) {
    const first = await this.readStored(tile, signal);
    if (first === undefined) return undefined;
    const judged = {
      stored: first,
      transportMs: elapsedMs(spent.startedAt, this.monotonicNow()),
      decodeStart: this.monotonicNow(),
      checked: checkStored(first.text, tile),
    };
    // The browser may hold an older copy in its HTTP cache than the host
    // now stores (the host replaces bad tiles): read once more past that
    // cache before calling the tile bad, once per tile per session, as a
    // tile that stays bad would cost two downloads on every read.
    // A re-read that fails leaves the first copy to decide: the tile is bad
    // and reported. An abort stays an abort, and does not spend the
    // allowance: nothing was learnt about the host's copy.
    // As it is not claimed before the attempt, concurrent reads of one bad
    // tile can each make the re-read; a caching source in front, which
    // shares one read per tile, keeps that rare.
    if (!(judged.checked instanceof BadStoredTile)) return judged;
    if (this.rereadPastCache.has(tile)) return judged;
    spent.attempts++;
    let fresh: typeof first | undefined;
    try {
      fresh = await this.readStored(tile, signal, "no-cache");
    } catch (error) {
      if (callerStopped(signal)) throw error;
      this.rereadPastCache.add(tile);
      return judged;
    }
    this.rereadPastCache.add(tile);
    if (fresh === undefined) return undefined;
    return {
      stored: fresh,
      transportMs: elapsedMs(spent.startedAt, this.monotonicNow()),
      decodeStart: this.monotonicNow(),
      checked: checkStored(fresh.text, tile),
    };
  }

  /**
   * The stored file's text and ETag, `undefined` on a 404, a throw on any
   * other status. A body that fails after a 200 (it stayed quiet for the
   * whole limit, or the stream dropped) is a `BodyStopped`: the
   * host answered, so it is not taken for unreachable. A caller abort stays
   * an abort.
   */
  private readStored(
    tile: string,
    signal: AbortSignal | undefined,
    cache?: RequestCache,
  ): Promise<
    { readonly text: string; readonly etag: string | null } | undefined
  > {
    return this.request(
      this.tileUrl(tile),
      signal,
      cache === undefined ? {} : { cache },
      async (response, limit) => {
        if (response.status === 404) {
          await discardBody(response);
          return undefined;
        }
        if (response.status !== 200) {
          await discardBody(response);
          throw new HostDeclined(`tile answered ${response.status}`);
        }
        // The host sends `Content-Encoding` (gzip from the operator, or the
        // edge's own compression of a raw file), so the browser has already
        // decoded it: the text is the Overpass answer as sent.
        try {
          const text = await limit.readText(response);
          return { text, etag: response.headers.get("etag") };
        } catch (error) {
          if (callerStopped(signal)) throw error;
          throw new BodyStopped(
            `tile ${tile} body failed: ${error instanceof Error ? error.name : "unknown"}`,
          );
        }
      },
    );
  }

  /**
   * The one diagnostic of a bad stored file (the race hides it), once
   * per tile per session: a tile that stays bad is read on every visit.
   */
  private warnOnce(tile: string, bad: BadStoredTile): void {
    if (this.warned.has(tile)) return;
    this.warned.add(tile);
    /* eslint-disable-next-line no-console */
    console.warn(`StaticTileSource: ${bad.message}`);
  }

  /**
   * Tells the host, once per tile per session and without waiting, that its
   * stored file is bad. The host checks the file itself before deleting
   * anything, so the report names the object read (its ETag); without one
   * there is nothing to name and nothing is sent. A failed report is ignored.
   */
  private reportBad(tile: string, etag: string | null): void {
    if (etag === null || etag === "" || this.reported.has(tile)) return;
    this.reported.add(tile);
    this.request(
      this.reportUrl(tile, etag),
      undefined,
      { method: "POST" },
      discardBody,
    ).catch(() => undefined);
  }
}

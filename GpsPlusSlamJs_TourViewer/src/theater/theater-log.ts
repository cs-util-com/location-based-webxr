/**
 * The log of a recording session, handed over when something went wrong. It
 * holds only what the list below names: no sound, no place and no turn of
 * the phone, nothing a take could be rebuilt from.
 *
 * Sidecar: `theater-log.ts.md`.
 */

import {
  isFiniteNumber,
  isJsonObject,
} from "gps-plus-slam-app-framework/utils/json-guards";
import { percentileOfSorted } from "gps-plus-slam-app-framework/utils/percentile";
import type { PoseTrack } from "./pose-track";

interface Values {
  readonly text: string;
  /** Text that may be long: a stack. */
  readonly long: string;
  readonly number: number;
  readonly flag: boolean;
  readonly list: readonly string[];
}

/** Every kind of entry and every field it may have. */
const ENTRIES = {
  page: { build: "text", userAgent: "text", phone: "text" },
  permission: { name: "text", answer: "text" },
  "ar started": { features: "list" },
  "ar ended": { reason: "text" },
  "space reset": {},
  step: { from: "text", event: "text", to: "text" },
  refused: { state: "text", event: "text", reason: "text" },
  microphone: {
    echoCancellation: "flag",
    noiseSuppression: "flag",
    autoGainControl: "flag",
    outputDevice: "text",
    sampleRate: "number",
  },
  "take started": {
    takeId: "text",
    mimeType: "text",
    sliceS: "number",
    voiceS: "number",
    poseMs: "number",
    baseLatencyS: "number",
    outputLatencyS: "number",
  },
  "recorder started": {
    takeId: "text",
    offsetS: "number",
    outputLatencyS: "number",
  },
  "counted again": { isLost: "flag", offsetS: "number" },
  surface: { takeId: "text", isFound: "flag" },
  /** Of a figure that was led. `standsOn`: as the take began. The surface was
   *  known `surfaceS` after the count began. */
  "take led": {
    takeId: "text",
    framesPerS: "number",
    standsOn: "text",
    meshAgeAtStartS: "number",
    meshAgeAtEndS: "number",
    surfaceS: "number",
    surfaceFrom: "text",
  },
  "take stopped": {
    takeId: "text",
    lengthS: "number",
    voiceChunks: "number",
    voiceS: "number",
    poseMs: "number",
    clockDriftS: "number",
    poseSpanS: "number",
    losses: "number",
    longestLossS: "number",
    frameMsP50: "number",
    frameMsP95: "number",
    frameMsMax: "number",
  },
  "take mutes": { takeId: "text", timesMuted: "number", mutedAtEnd: "flag" },
  "take cancelled": { takeId: "text" },
  "voice decoded": {
    takeId: "text",
    voiceLengthS: "number",
    poseSpanS: "number",
    driftS: "number",
  },
  "clock broken": { takeId: "text", lengthS: "text" },
  "take found": {
    takeId: "text",
    isWhole: "flag",
    lengthS: "number",
    voiceChunks: "number",
    poseChunks: "number",
  },
  "picture deleted": { file: "text" },
  "take unusable": { takeId: "text", reason: "text", detail: "text" },
  "takes purged": { asked: "number", gone: "number", failed: "number" },
  "scene deleted": { isAllGone: "flag" },
  "room touch": {
    state: "text",
    is: "text",
    met: "text",
    others: "number",
    part: "text",
    refused: "text",
  },
  "room gesture": { actorId: "text", changes: "text", isMade: "flag" },
  "pin changed": { words: "text", sceneS: "number" },
  "speech changed": { takeId: "text", end: "text", byS: "number" },
  "pauses tidied": { pauses: "number" },
  "voice changed": {
    actorId: "text",
    pitch: "number",
    size: "number",
    rough: "number",
    tremble: "number",
  },
  "movement changed": { actorId: "text", upright: "flag", smooth: "number" },
  "voice failed": { actorId: "text", name: "text", message: "text" },
  "value left out": { where: "text" },
  "scene put aside": { file: "text", reason: "text" },
  "scene of another version": { sceneId: "text", is: "text" },
  "file opened": { outcome: "text", skipped: "number" },
  visibility: { state: "text" },
  storage: { usedBytes: "number", quotaBytes: "number", persisted: "flag" },
  "write failed": { file: "text", name: "text", message: "text" },
  "writes work again": {},
  error: { where: "text", name: "text", message: "text", stack: "long" },
} as const satisfies Record<string, Record<string, keyof Values>>;

type LogKind = keyof typeof ENTRIES;
/** Every field has to be named; `null` where it is not known. */
type LogFields<K extends LogKind> = {
  readonly [F in keyof (typeof ENTRIES)[K]]:
    | ((typeof ENTRIES)[K][F] extends keyof Values
        ? Values[(typeof ENTRIES)[K][F]]
        : never)
    | null;
};

export interface TheaterLog {
  /** Never throws. A value of the wrong type is written as `null`. */
  add<K extends LogKind>(kind: K, fields: LogFields<K>): void;
  /** How many entries were added so far. */
  count(): number;
  /** The log is that of another scene from here on: puts the pages of its log
   *  file before this one. `null`: there is none; those taken before are
   *  dropped. Of the entries of the scene before it only those stay that were
   *  added after the first `since`, and what is said of the phone. */
  continueFrom(file: string | null, since?: number): void;
  /** The log file. */
  text(): string;
}

const LONGEST = { text: 300, long: 4000 } as const;
const LONGEST_LIST = 20;
/** The newest are kept: what went wrong is at the end. */
const ENTRIES_KEPT = 2000;
const PAGES_KEPT = 10;
/** Said of the phone, or of the scene before: they stay when another scene is
 *  opened. */
const OF_THE_PHONE: readonly LogKind[] = ["page", "storage", "scene deleted"];

const cut = (v: unknown, length: number): string | null =>
  typeof v === "string" ? v.slice(0, length) : null;

const CLEAN: {
  readonly [T in keyof Values]: (v: unknown) => Values[T] | null;
} = {
  text: (v) => cut(v, LONGEST.text),
  long: (v) => cut(v, LONGEST.long),
  number: (v) => (isFiniteNumber(v) ? v : null),
  flag: (v) => (typeof v === "boolean" ? v : null),
  list: (v) =>
    Array.isArray(v)
      ? v
          .slice(0, LONGEST_LIST)
          .flatMap((item: unknown) => CLEAN.text(item) ?? [])
      : null,
};

interface Entry {
  /** Seconds since the page began. */
  readonly at: number;
  readonly kind: LogKind;
}

interface PageLog {
  readonly startedAt: string;
  /** Entries that were left out, the oldest ones. */
  readonly dropped: number;
  readonly entries: readonly Entry[];
}

const isKind = (v: unknown): v is LogKind =>
  typeof v === "string" && Object.hasOwn(ENTRIES, v);

/** The entry with the fields its kind has, and no other. */
function cleanEntry(
  at: number,
  kind: LogKind,
  fields: Readonly<Record<string, unknown>>,
): Entry {
  const named = Object.entries<keyof Values>(ENTRIES[kind]).map(
    ([name, type]) => [name, CLEAN[type](fields[name])] as const,
  );
  return { at, kind, ...Object.fromEntries(named) };
}

function readEntry(value: unknown): Entry[] {
  if (!isJsonObject(value) || !isKind(value["kind"])) return [];
  return [cleanEntry(CLEAN.number(value["at"]) ?? 0, value["kind"], value)];
}

function readPage(value: unknown): PageLog[] {
  if (!isJsonObject(value) || !Array.isArray(value["entries"])) return [];
  const { startedAt, dropped, entries } = value;
  return [
    {
      startedAt: CLEAN.text(startedAt) ?? "",
      dropped: CLEAN.number(dropped) ?? 0,
      entries: entries.flatMap(readEntry),
    },
  ];
}

/** The pages of a log file. One that cannot be read has none: the log is no
 *  reason to stop a recording. */
function readPages(file: string | null): PageLog[] {
  try {
    const value: unknown = JSON.parse(file ?? "null");
    if (!isJsonObject(value) || !Array.isArray(value["pages"])) return [];
    return value["pages"].flatMap(readPage).slice(1 - PAGES_KEPT);
  } catch {
    return [];
  }
}

/** `clockMs` is the page's clock; `startedAt` the time of day. */
export function createTheaterLog(
  startedAt: Date,
  clockMs: () => number,
): TheaterLog {
  const beganMs = clockMs();
  const entries: Entry[] = [];
  let dropped = 0;
  let added = 0;
  let isOfScene = false;
  let earlier: readonly PageLog[] = [];
  return {
    add(kind, fields) {
      const at = Math.round(clockMs() - beganMs) / 1000;
      entries.push(cleanEntry(CLEAN.number(at) ?? 0, kind, fields));
      added += 1;
      if (entries.length <= ENTRIES_KEPT) return;
      entries.shift();
      dropped += 1;
    },
    count: () => added,
    continueFrom(file, since = added) {
      earlier = readPages(file);
      const first = since - (added - entries.length);
      if (isOfScene && first > 0) {
        const kept = entries.filter(
          ({ kind }, i) => i >= first || OF_THE_PHONE.includes(kind),
        );
        entries.splice(0, entries.length, ...kept);
        dropped = 0;
      }
      isOfScene = true;
    },
    text() {
      const page = { startedAt: startedAt.toISOString(), dropped, entries };
      return JSON.stringify({ version: 1, pages: [...earlier, page] });
    },
  };
}

/** What an `error` entry says of anything that was thrown. */
export function errorFields(
  where: string,
  thrown: unknown,
): LogFields<"error"> {
  const e = thrown instanceof Error ? thrown : null;
  return {
    where,
    name: e?.name ?? null,
    message: e?.message ?? String(thrown),
    stack: e?.stack ?? null,
  };
}

type TrackFacts = Pick<
  LogFields<"take stopped">,
  | "poseSpanS"
  | "losses"
  | "longestLossS"
  | "frameMsP50"
  | "frameMsP95"
  | "frameMsMax"
>;

/** How well the phone was followed, in numbers that tell nothing of where it
 *  was. A loss reaches from the last known pose to the next. */
export function trackFacts({ times, poses }: PoseTrack): TrackFacts {
  const spans: number[] = [];
  poses.forEach((pose, i) => {
    if (pose !== null || (i > 0 && poses[i - 1] === null)) return;
    const next = poses.findIndex((p, j) => j > i && p !== null);
    const from = times[Math.max(0, i - 1)]!;
    spans.push((next < 0 ? times.at(-1)! : times[next]!) - from);
  });
  const frames = times
    .slice(1)
    .map((t, i) => (t - times[i]!) * 1000)
    .sort((a, b) => a - b);
  const known = (v: number | undefined): number | null =>
    isFiniteNumber(v) ? v : null;
  return {
    poseSpanS: times.length === 0 ? 0 : times.at(-1)! - times[0]!,
    losses: spans.length,
    longestLossS: Math.max(0, ...spans),
    frameMsP50: known(percentileOfSorted(frames, 0.5)),
    frameMsP95: known(percentileOfSorted(frames, 0.95)),
    frameMsMax: known(frames.at(-1)),
  };
}

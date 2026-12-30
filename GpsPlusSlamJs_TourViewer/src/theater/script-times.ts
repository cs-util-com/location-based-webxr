/**
 * When the others speak beside a take that was acted with the script: as they
 * were heard then, each when its line came. No recording is touched. Their
 * takes begin at other seconds, and the rests between their lines last another
 * time.
 *
 * Sidecar: `script-times.ts.md`.
 */

import { sceneSecond, type Pause } from "./clip-time";
import type { ScriptPart } from "./play-script";
import { BREATH_S, createRun, lengthOf } from "./script-turns";
import {
  secondsByLine,
  voicesOf,
  type LineVoice,
  type TakeOfLines,
} from "./script-voices";
import { endOf, ROUNDING_S } from "./speech-lanes";
import { NATURAL_S, timesOf, withGap, type Retimed } from "./speech-moves";

/** Between two lines of one actor there is always at least this. */
const REST_S = 0.1;
/** A quiet head that is shorter is none, and none becomes shorter. */
const HEAD_S = 0.001;
/** No take of a scene ends later. */
const LONGEST_S = 3600;

type Voices = ReadonlyMap<string, LineVoice>;

/** At which second of the scene each recorded line of the others comes, by its
 *  id. Up to the last own line they follow each other as they did while it was
 *  acted. What comes behind it moves in one and keeps its rests. */
function comingAt(
  parts: readonly ScriptPart[],
  own: TakeOfLines,
  voices: Voices,
): ReadonlyMap<string, number> {
  const { actorId } = own;
  const run = createRun({ parts, actorId, voiceS: secondsByLine(voices) });
  const said = new Map((own.lines ?? []).map((line) => [line.lineId, line]));
  const last = run.lines.reduce((at, { id }, i) => (said.has(id) ? i : at), -1);
  const coming = new Map<string, number>();
  let turnEndS = own.startS;
  let voiceEndS = own.startS;
  let isAfterOwn = false;
  /** By how much all behind the last own line comes later. */
  let byS: number | null = null;
  run.lines.forEach(({ id }, index) => {
    const line = said.get(id);
    if (line) {
      turnEndS = sceneSecond(own, line.toS);
      isAfterOwn = true;
      return;
    }
    const voice = voices.get(id);
    if (voice && byS !== null) {
      coming.set(id, voice.atS + byS);
      return;
    }
    // A voice that an own line cut into is waited for like any other.
    // Where both end at once the last digit must not decide: it is another one
    // when all this is worked out again.
    const isAnswer = isAfterOwn && turnEndS > voiceEndS + ROUNDING_S;
    const restS = index === 0 ? 0 : isAnswer ? NATURAL_S : BREATH_S;
    const atS = Math.max(turnEndS, voiceEndS) + restS;
    turnEndS = atS + lengthOf(run, index);
    isAfterOwn = false;
    if (!voice) return;
    voiceEndS = turnEndS;
    coming.set(id, atS);
    if (index > last) byS = atS - voice.atS;
  });
  return coming;
}

/** What of a take is placed: one of its lines, and when it comes. */
interface Placed {
  readonly voice: LineVoice;
  readonly atS: number;
}

const isWhereItWas = ({ voice, atS }: Placed): boolean =>
  Math.abs(atS - voice.atS) < ROUNDING_S;

/** The lines of `take` that come, none before the one before it has ended nor
 *  before `floorS`. */
function placedIn(
  take: TakeOfLines,
  voices: Voices,
  coming: ReadonlyMap<string, number>,
  floorS: number,
): Placed[] {
  const lines = (take.lines ?? [])
    .flatMap(({ lineId }) => {
      const voice = voices.get(lineId);
      const atS = coming.get(lineId);
      return voice?.take === take && atS !== undefined ? [{ voice, atS }] : [];
    })
    .sort((a, b) => a.voice.fromS - b.voice.fromS);
  const placed: Placed[] = [];
  let endS = floorS;
  let toS: number | null = null;
  for (const { voice, atS } of lines) {
    // What follows at once on the recording cannot be parted.
    const isJoined = toS !== null && voice.fromS - toS < ROUNDING_S;
    const headS = voice.fromS - (take.fromS ?? 0) < HEAD_S ? 0 : HEAD_S;
    const leastS = endS + (toS === null ? headS : REST_S);
    const one = { voice, atS: isJoined ? endS : Math.max(atS, leastS) };
    placed.push(one);
    endS = one.atS + voice.lengthS;
    toS = voice.toS;
  }
  return placed;
}

/** `take` with its lines at their new seconds. Its end stays as far behind its
 *  last word as `untilS` allows. */
function laid(
  take: TakeOfLines,
  placed: readonly Placed[],
  floorS: number,
  untilS: number,
): TakeOfLines {
  const first = placed[0]!;
  const firstS = take.fromS ?? 0;
  const recordedS = first.voice.fromS - firstS;
  const nowS = first.voice.atS - take.startS;
  const isHead = recordedS >= HEAD_S;
  const roomS = Math.max(0, first.atS - floorS);
  const headS = isHead
    ? Math.max(HEAD_S, Math.min(Math.max(nowS, recordedS), roomS))
    : nowS;
  const startS = Math.max(floorS, first.atS - headS);
  const last = placed.at(-1)!;
  let pauses: readonly Pause[] = take.pauses ?? [];
  const rest = (fromS: number, toS: number, lengthS: number): void => {
    const gap = { fromS, toS, lengthS };
    pauses = withGap(pauses, gap, gap, []);
  };
  if (isHead) rest(firstS, first.voice.fromS, headS);
  placed.slice(1).forEach(({ voice, atS }, i) => {
    const before = placed[i]!;
    if (voice.fromS - before.voice.toS < ROUNDING_S) return;
    const lengthS = atS - before.atS - before.voice.lengthS;
    rest(before.voice.toS, voice.fromS, Math.max(HEAD_S, lengthS));
  });
  const endS = last.atS + last.voice.lengthS;
  const tailS = Math.max(0, endOf(take) - last.voice.atS - last.voice.lengthS);
  const lengthS = Math.min(endS + tailS, Math.max(endS, untilS)) - startS;
  return { ...take, startS, lengthS, pauses };
}

/** The takes of one actor in their order, with their lines where they come;
 *  `null` when they do not fit between those that have no lines and stay. */
function laidOut(
  takes: readonly TakeOfLines[],
  voices: Voices,
  coming: ReadonlyMap<string, number>,
): readonly TakeOfLines[] | null {
  let floorS = 0;
  const placed = takes.map((take) => {
    const lines = placedIn(take, voices, coming, floorS);
    const last = lines.at(-1);
    floorS = last ? last.atS + last.voice.lengthS : endOf(take);
    return lines;
  });
  const done: TakeOfLines[] = [];
  for (const [i, take] of takes.entries()) {
    const lines = placed[i]!;
    const beforeS = done.length > 0 ? endOf(done.at(-1)!) : 0;
    if (lines.length === 0) {
      if (take.startS < beforeS - ROUNDING_S) return null;
      done.push(take);
      continue;
    }
    const next = takes[i + 1];
    const untilS = placed[i + 1]?.[0]?.atS ?? next?.startS ?? Infinity;
    const stays = lines.every(isWhereItWas) && take.startS >= beforeS;
    const isFree = endOf(take) <= untilS;
    done.push(stays && isFree ? take : laid(take, lines, beforeS, untilS));
  }
  return done;
}

function withoutLines(take: TakeOfLines): TakeOfLines {
  const { lines: _said, ...rest } = take;
  return rest;
}

/** The other times of the takes that play beside `own`, so that each
 *  of them speaks when its line comes. A take without lines stays, and so does
 *  every take of an actor for whom there is no room beside one. */
export function timesBeside(
  parts: readonly ScriptPart[],
  own: TakeOfLines,
  beside: readonly TakeOfLines[],
): readonly Retimed[] {
  if (!own.lines || own.lines.length === 0) return [];
  // What the same actor did before stays before it.
  const others = beside.map((take) =>
    take.actorId === own.actorId && take.startS < own.startS
      ? withoutLines(take)
      : take,
  );
  const voices = voicesOf(others);
  const coming = comingAt(parts, own, voices);
  const actorIds = new Set(others.map(({ actorId }) => actorId));
  const wall = withoutLines(own);
  const times = [...actorIds].flatMap((actorId): Retimed[] => {
    const takes = others.filter((take) => take.actorId === actorId);
    const all = actorId === own.actorId ? [...takes, wall] : takes;
    const inTurn = all.sort((a, b) => a.startS - b.startS);
    return (laidOut(inTurn, voices, coming) ?? inTurn).flatMap((take, i) => {
      const was = inTurn[i]!;
      if (take === was) return [];
      const { takeId } = take;
      return [{ takeId, from: timesOf(was), to: timesOf(take) }];
    });
  });
  const isTooLong = times.some(({ to }) => endOf(to) > LONGEST_S);
  return isTooLong ? [] : times;
}

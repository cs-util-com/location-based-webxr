/**
 * The speeches of a play as they can be moved about: for each actor what it
 * says, in the order in which it is heard, across all of its takes.
 *
 * Sidecar: `speech-lanes.ts.md`.
 */

import {
  clipSecond,
  takeSecondAfter,
  type ClipTime,
  type Pause,
} from "./clip-time";

/** Something that is said without a rest in it, with a little room at each
 *  end. Seconds of the recording. */
export interface SpeechBlock {
  readonly fromS: number;
  readonly toS: number;
}

/** What is said in each of some takes; `null` where the sound of one cannot be
 *  read. */
export type SpeechBlocks = Readonly<
  Record<string, readonly SpeechBlock[] | null>
>;

/** The room that a speech keeps at each end: quiet that is heard as a rest. */
export const ROOM_S = 0.1;

/** Sums of seconds differ by less, seconds. */
export const ROUNDING_S = 1e-6;

/** A take that plays, or waits, as the rules of a play need it. */
export interface EditedTake extends ClipTime {
  readonly takeId: string;
  readonly actorId: string;
  readonly lengthS: number;
  /** Seconds of the recording in speeches that were moved by hand. */
  readonly pulledAtS?: readonly number[];
  /** So much of it is seen and heard while another take waits; none of it when
   *  that one would replace it. */
  readonly shownS: number;
  /** It is the one that waits, and may go on from one that it cuts. */
  readonly waits?: { readonly cutsId: string | null };
}

/** Which speech: the one with this number among those of its take. */
export interface SpeechId {
  readonly takeId: string;
  readonly index: number;
}

/** A speech in its lane. */
export interface LaneSpeech extends SpeechId {
  /** When it plays, and for how long: seconds of the scene. */
  readonly at: number;
  readonly len: number;
  /** The second of its recording with which it begins. */
  readonly from: number;
  /** What was cropped at its start and at its end, seconds. */
  readonly cutA: number;
  readonly cutB: number;
}

/** A take of a lane, from its first second to its last. */
interface LaneTake {
  readonly takeId: string;
  readonly at: number;
  readonly len: number;
  /** Whether it is known what is said in it. One of which it is not moves only
   *  as a whole. */
  readonly isRead: boolean;
}

/** What one actor does in the scene. */
export interface Lane {
  readonly actorId: string;
  /** In the order in which they are heard. */
  readonly speeches: readonly LaneSpeech[];
  readonly takes: readonly LaneTake[];
}

/** A stretch of a take that is said and not silenced. */
export interface Piece {
  /** Seconds of the recording. */
  readonly fromS: number;
  readonly toS: number;
  /** Seconds of the scene. */
  readonly at: number;
  readonly len: number;
  readonly cutA: number;
  readonly cutB: number;
  readonly isShown: boolean;
  /** The same speech goes on in it behind the second at which its take is cut
   *  for the one that waits. */
  readonly isRest: boolean;
}

/** When a take ends in the scene. */
export const endOf = (take: {
  readonly startS: number;
  readonly lengthS: number;
}): number => take.startS + take.lengthS;

/** The last second of the recording that plays, exactly the end of a rest that
 *  the take ends with. */
export function lastSecond(take: EditedTake): number {
  const last = take.pauses?.at(-1);
  const isAtEnd =
    last !== undefined &&
    Math.abs(clipSecond(take, last.toS) - take.lengthS) < ROUNDING_S;
  return isAtEnd ? last.toS : takeSecondAfter(take, take.lengthS);
}

/** What is left of `block` between the rests, which are silent. */
function heardOf(
  block: SpeechBlock,
  pauses: readonly Pause[],
): readonly SpeechBlock[] {
  const heard: SpeechBlock[] = [];
  let { fromS } = block;
  for (const pause of pauses) {
    if (pause.toS <= fromS || pause.fromS >= block.toS) continue;
    if (pause.fromS > fromS) heard.push({ fromS, toS: pause.fromS });
    fromS = pause.toS;
  }
  if (block.toS > fromS) heard.push({ fromS, toS: block.toS });
  return heard;
}

/** The speeches of `take`, the ones that are not shown now included. What is
 *  only room, or less, is none. */
export function piecesOf(
  take: EditedTake,
  blocks: readonly SpeechBlock[],
): readonly Piece[] {
  const { fromS: firstS = 0, pauses = [], startS, lengthS, shownS } = take;
  const lastS = lastSecond(take);
  const shownToS = shownS < lengthS ? takeSecondAfter(take, shownS) : lastS;
  return blocks.flatMap((block) => {
    const whole = {
      fromS: Math.max(block.fromS, firstS),
      toS: Math.min(block.toS, lastS),
    };
    const parts = heardOf(whole, pauses)
      .filter(({ fromS, toS }) => toS - fromS > ROOM_S + ROUNDING_S)
      .flatMap(({ fromS, toS }) => {
        const isCut =
          fromS + ROOM_S + ROUNDING_S < shownToS && shownToS < toS - ROUNDING_S;
        if (!isCut) {
          const isShown = toS <= shownToS + ROUNDING_S;
          return [{ fromS, toS, isShown, isRest: false }];
        }
        return [
          { fromS, toS: shownToS, isShown: true, isRest: false },
          { fromS: shownToS, toS, isShown: false, isRest: true },
        ];
      });
    return parts.map((part, i) => ({
      ...part,
      at: startS + clipSecond(take, part.fromS),
      len: part.toS - part.fromS,
      cutA: part.fromS - (parts[i - 1]?.toS ?? whole.fromS),
      cutB: (parts[i + 1]?.fromS ?? whole.toS) - part.toS,
    }));
  });
}

/** The lanes of a play, one for each actor that has a take in it, in the order
 *  of `takes`. */
export function lanesOf(
  takes: readonly EditedTake[],
  blocks: SpeechBlocks,
): readonly Lane[] {
  const shown = takes.filter((take) => take.shownS > 0);
  const actorIds = [...new Set(takes.map((take) => take.actorId))];
  return actorIds.map((actorId) => {
    const own = shown
      .filter((take) => take.actorId === actorId)
      .sort((a, b) => a.startS - b.startS);
    return {
      actorId,
      speeches: own.flatMap((take) =>
        piecesOf(take, blocks[take.takeId] ?? [])
          .filter((piece) => piece.isShown)
          .map(({ at, len, fromS, cutA, cutB }, index) => ({
            ...{ takeId: take.takeId, index, at, len },
            ...{ from: fromS, cutA, cutB },
          })),
      ),
      takes: own.map(({ takeId, startS, shownS }) => ({
        ...{ takeId, at: startS, len: shownS },
        isRead: Boolean(blocks[takeId]),
      })),
    };
  });
}

/** Whether words of `take` were cropped. Without what is said in it only a
 *  rest that lasts as long as it was recorded tells: nothing but a crop makes
 *  one. */
export function isCropped(
  take: ClipTime & { readonly lengthS: number },
  blocks: readonly SpeechBlock[] | null | undefined,
): boolean {
  if (!blocks) {
    return (take.pauses ?? []).some(
      ({ fromS, toS, lengthS }) => Math.abs(toS - fromS - lengthS) < ROUNDING_S,
    );
  }
  const whole = { ...take, takeId: "", actorId: "", shownS: take.lengthS };
  return piecesOf(whole, blocks).some(
    ({ cutA, cutB }) => cutA + cutB > ROUNDING_S,
  );
}

/** The rest before a speech, from voice to voice. */
export interface Rest {
  /** Below 0 they talk at once. */
  readonly pauseS: number;
  /** Seconds of the scene: the end of the last voice, and the start of the
   *  one that follows. */
  readonly from: number;
  readonly to: number;
  /** Whose voice was the last one; `null` before the first speech. */
  readonly after: SpeechId | null;
}

/** What is left of the room at an end where `cut` seconds were cropped. */
const roomLeft = (cut: number): number => Math.max(0, ROOM_S - cut);

/** The speeches in the order they begin. Those that begin within a rounding of
 *  the first of them begin at once, and stay in the order of the lanes: two by
 *  two they could each come after another one. */
function inTurn(lanes: readonly Lane[]): readonly LaneSpeech[] {
  const all = lanes.flatMap((lane) => lane.speeches);
  const firstAt = new Map<LaneSpeech, number>();
  let first = -Infinity;
  for (const one of [...all].sort((a, b) => a.at - b.at)) {
    if (one.at - first >= ROUNDING_S) first = one.at;
    firstAt.set(one, first);
  }
  return all.sort((a, b) => firstAt.get(a)! - firstAt.get(b)!);
}

/** The rest before `speech`, `null` when it is in no lane. */
export function pauseOf(lanes: readonly Lane[], speech: SpeechId): Rest | null {
  const isIt = (o: SpeechId): boolean =>
    o.takeId === speech.takeId && o.index === speech.index;
  const all = inTurn(lanes);
  const n = all.findIndex(isIt);
  const it = all[n];
  if (it === undefined) return null;
  const to = it.at + roomLeft(it.cutA);
  let last: { readonly end: number; readonly of: SpeechId } | null = null;
  for (const one of all.slice(0, n)) {
    const end = one.at + one.len - roomLeft(one.cutB);
    const { takeId, index } = one;
    if (last === null || end > last.end) last = { end, of: { takeId, index } };
  }
  const from = last?.end ?? 0;
  return { pauseS: to - from, from, to, after: last?.of ?? null };
}

/**
 * What happens to the times of a play when one speech is moved or cropped.
 * No recording is touched: a take begins at another second, and a rest in it
 * lasts another time. What is cropped is a rest too, which reaches into what
 * was said.
 *
 * Sidecar: `speech-moves.ts.md`.
 */

import type { Pause } from "./clip-time";
import {
  endOf,
  lanesOf,
  lastSecond,
  pauseOf,
  piecesOf,
  ROOM_S,
  ROUNDING_S,
  type EditedTake,
  type Piece,
  type SpeechBlock,
  type SpeechBlocks,
  type SpeechId,
} from "./speech-lanes";

/** Between two speeches of one actor there is always at least this. */
const REST_S = 0.1;
/** Who begins this much before the moved speech belongs together with it. */
export const TOGETHER_S = 0.3;
/** Who began before the moved speech still does, by a millisecond. */
const LATER_S = TOGETHER_S + 0.001;
/** A rest that sounds like an answer, from voice to voice. */
export const NATURAL_S = 0.4;
/** What is left of a speech at least. */
const LEAST_S = 0.3;
/** A quiet head or tail of a take that is shorter is none. */
const HEAD_S = 0.001;
/** No take begins later in a scene, and none ends later. */
const LONGEST_S = 3600;

/** When a take plays: what the moves change of it. */
interface TakeTimes {
  readonly startS: number;
  readonly lengthS: number;
  readonly pauses?: readonly Pause[];
  /** In each of these seconds of the recording lies a speech before which
   *  somebody made the pause by hand. */
  readonly pulledAtS?: readonly number[];
}

/** Other times for one take. */
export interface Retimed {
  readonly takeId: string;
  readonly from: TakeTimes;
  readonly to: TakeTimes;
}

/** `byS`: seconds, below 0 towards the start of the scene. */
export interface SpeechMove {
  readonly speech: SpeechId;
  readonly byS: number;
  /** So near the rest before it is drawn to the natural one; 0 unless given. */
  readonly nearS?: number;
  /** Nobody else comes along: only what the same actor says later. */
  readonly only?: true;
}
export interface SpeechCrop {
  readonly speech: SpeechId;
  readonly end: "start" | "end";
  readonly byS: number;
}

export interface Moved {
  /** By how much it was possible, seconds. */
  readonly byS: number;
  /** The rest before it was drawn to the one that sounds like an answer. */
  readonly isNatural: boolean;
  /** The actor that allowed no more, `null` when nobody stopped it; `passes`:
   *  since that one would no longer have begun before it. */
  readonly stoppedBy: string | null;
  readonly passes: boolean;
  readonly times: readonly Retimed[];
}

export type Cropped = Pick<Moved, "byS" | "times">;

const NO_MOVE: Moved = {
  ...{ byS: 0, isNatural: false, stoppedBy: null, passes: false, times: [] },
};

export const timesOf = ({
  startS,
  lengthS,
  pauses,
  pulledAtS,
}: TakeTimes): TakeTimes => ({
  ...{ startS, lengthS },
  ...(pauses && pauses.length > 0 && { pauses }),
  ...(pulledAtS && { pulledAtS }),
});

/** Something of a lane that moves in one: a speech, or a take in which nobody
 *  speaks, or of which that is not known. */
interface Unit {
  readonly take: EditedTake;
  readonly piece: Piece | null;
  readonly at: number;
  readonly endS: number;
}

/** What the moves see as one row: the takes of an actor that are in the scene,
 *  or the one that waits. */
interface Row {
  readonly actorId: string;
  readonly waits: boolean;
  readonly takes: readonly EditedTake[];
  readonly units: readonly Unit[];
}

const isShown = ({ take, piece }: Unit): boolean =>
  piece?.isShown ?? take.shownS > 0;

function rowOf(takes: readonly EditedTake[], blocks: SpeechBlocks): Row {
  const inTurn = [...takes].sort((a, b) => a.startS - b.startS);
  const units = inTurn.flatMap((take): Unit[] => {
    const pieces = piecesOf(take, blocks[take.takeId] ?? []);
    if (pieces.length === 0) {
      return [{ take, piece: null, at: take.startS, endS: endOf(take) }];
    }
    return pieces.map((piece) => ({
      ...{ take, piece, at: piece.at, endS: piece.at + piece.len },
    }));
  });
  const { actorId, waits } = inTurn[0]!;
  return { actorId, waits: waits !== undefined, takes: inTurn, units };
}

function rowsOf(takes: readonly EditedTake[], blocks: SpeechBlocks): Row[] {
  const kept = takes.filter((take) => !take.waits);
  const actorIds = [...new Set(kept.map((take) => take.actorId))];
  return [
    ...actorIds.map((id) => kept.filter((take) => take.actorId === id)),
    ...takes.filter((take) => take.waits).map((take) => [take]),
  ].map((of) => rowOf(of, blocks));
}

/** Where `speech` is in `rows`. */
function find(
  rows: readonly Row[],
  { takeId, index }: SpeechId,
): { readonly row: Row; readonly n: number } | null {
  for (const row of rows) {
    const own = row.units.filter(
      (unit) => unit.take.takeId === takeId && unit.piece?.isShown,
    );
    const unit = own[index];
    if (unit) return { row, n: row.units.indexOf(unit) };
  }
  return null;
}

/** A rest between two recorded seconds, and how long it is in the scene. */
interface Gap {
  readonly fromS: number;
  readonly toS: number;
  readonly lengthS: number;
}

const isAsRecorded = ({ fromS, toS, lengthS }: Gap): boolean =>
  Math.abs(lengthS - (toS - fromS)) < ROUNDING_S;

/** The rests of a take with `gap` in place of `was`, which begins or ends with
 *  it. It is no pulled rest when it lasts as long as it was recorded and
 *  nothing is said in it. */
export function withGap(
  pauses: readonly Pause[],
  was: Gap,
  gap: Gap,
  blocks: readonly SpeechBlock[],
): readonly Pause[] {
  const { fromS, toS, lengthS } = gap;
  const leastS = Math.min(was.fromS, fromS);
  const mostS = Math.max(was.toS, toS);
  const around = pauses.flatMap((pause) => {
    const speed = pause.lengthS / (pause.toS - pause.fromS);
    const part = (a: number, b: number): Pause[] =>
      b - a > ROUNDING_S
        ? [{ fromS: a, toS: b, lengthS: (b - a) * speed }]
        : [];
    if (pause.toS <= leastS || pause.fromS >= mostS) return [pause];
    return [...part(pause.fromS, leastS), ...part(mostS, pause.toS)];
  });
  // Of a speech that is only just cropped the whole is still found around it.
  const isSaid = blocks.some((block) => {
    const inS = Math.min(block.toS, toS) - Math.max(block.fromS, fromS);
    const isAround = block.fromS < fromS - ROOM_S || block.toS > toS + ROOM_S;
    return inS > (isAround ? ROUNDING_S : ROOM_S + ROUNDING_S);
  });
  const isNone = toS - fromS <= ROUNDING_S || (isAsRecorded(gap) && !isSaid);
  const all = isNone ? around : [...around, { fromS, toS, lengthS }];
  return [...all].sort((a, b) => a.fromS - b.fromS);
}

/** `take` with `gap` for the rest `was` of it. */
function regapped(
  take: EditedTake,
  blocks: SpeechBlocks,
  was: Gap,
  gap: Gap,
): EditedTake {
  const [firstS, lastS] = [firstSecond(take), lastSecond(take)];
  const said = (blocks[take.takeId] ?? []).map(({ fromS, toS }) => ({
    fromS: Math.max(fromS, firstS),
    toS: Math.min(toS, lastS),
  }));
  return {
    ...take,
    lengthS: take.lengthS - was.lengthS + gap.lengthS,
    pauses: withGap(take.pauses ?? [], was, gap, said),
  };
}

const firstSecond = (take: EditedTake): number => take.fromS ?? 0;

/** The rest before a speech, back to `before` or to where its take begins; and
 *  the one behind it. */
const gapBefore = ({ take, piece, at }: Unit, before: Unit | null): Gap => ({
  fromS: before?.piece?.toS ?? firstSecond(take),
  toS: piece!.fromS,
  lengthS: at - (before?.endS ?? take.startS),
});

const gapAfter = ({ take, piece, endS }: Unit, after: Unit | null): Gap => ({
  fromS: piece!.toS,
  toS: after?.piece?.fromS ?? lastSecond(take),
  lengthS: (after?.at ?? endOf(take)) - endS,
});

/** A row, and the number of its first unit that moves; that of its units when
 *  none does. */
interface Moving {
  readonly row: Row;
  readonly first: number;
}

/** What is before the first unit that moves. */
interface Before {
  /** The one before it in its row: the quiet behind it may give way. */
  readonly unit: Unit | null;
  /** The end of the last thing that cannot give way; it stays. */
  readonly endS: number;
  /** The take of the unit does not begin sooner. */
  readonly leastStartS: number;
}

/** The last unit that is shown of the other row of the actor before `take`
 *  begins, when a take waits. */
function overOf(
  moving: readonly Moving[],
  row: Row,
  take: EditedTake,
): {
  readonly last: Unit;
  readonly isMoving: boolean;
  /** Whether what is seen of it counts, and not only that it is there. */
  readonly isHeard: boolean;
} | null {
  const other = moving.find(
    (o) => o.row !== row && o.row.actorId === row.actorId,
  );
  const units = other?.row.units ?? [];
  const last = units.filter((o) => isShown(o) && o.at < take.startS).at(-1);
  // The one that is cut before its first word is seen all the same: past it
  // nothing would cut it any more, and its words would be back.
  const cut = units.find((o) => o.take.takeId === take.waits?.cutsId)?.take;
  const isLater = cut !== undefined && cut.startS > (last?.take.startS ?? -1);
  if (isLater) {
    const { startS: at } = cut;
    return {
      last: { take: cut, piece: null, at, endS: endOf(cut) },
      isMoving: units.findIndex((o) => o.take === cut) >= other!.first,
      isHeard: false,
    };
  }
  if (other === undefined || last === undefined) return null;
  const isMoving = units.indexOf(last) >= other.first;
  return { last, isMoving, isHeard: true };
}

/** What is before the first unit of `row` that moves: in its row, and in the
 *  other one of its actor. */
function beforeOf(plan: Plan, { row, first }: Moving, byS: number): Before {
  const unit = row.units[first - 1] ?? null;
  const { take } = row.units[first]!;
  // A quiet that is too short to give way stays.
  const isStiff = unit !== null && wantedTail(unit) === 0;
  const own = {
    unit,
    endS: unit?.endS ?? 0,
    leastStartS: isStiff ? endOf(unit.take) : (unit?.endS ?? 0),
  };
  // What the waiting take hides may lie under it, wherever that one ends.
  const isUnder = !row.waits && take.shownS === 0;
  const over =
    isUnder || unit?.take === take ? null : overOf(plan.moving, row, take);
  if (over === null) return own;
  const { last, isMoving, isHeard } = over;
  // The one that is cut gives way up to its last word, and stays long enough
  // to be cut there.
  const isCut = last.take.takeId === take.waits?.cutsId;
  const quietS = isHeard ? last.take.shownS : 0;
  const cutS = last.piece ? last.endS : last.take.startS + quietS;
  const endS = isCut ? cutS : endOf(last.take);
  // Of one that is not heard only its start counts, which `cutFrom` knows.
  const heardS = isHeard ? endS + (isMoving ? byS : 0) : 0;
  const cutFromS = isCut ? cutFrom(plan, last.take, byS) : 0;
  return {
    unit,
    endS: isMoving ? own.endS : Math.max(endS, own.endS),
    leastStartS: Math.max(heardS, cutFromS, own.leastStartS),
  };
}

/** The first second at which `cut` can be cut when what moves plays `byS`
 *  later. How far it moves itself is not always the whole way: it may have
 *  begun already, or its quiet may give way. */
function cutFrom(plan: Plan, cut: EditedTake, byS: number): number {
  const one = plan.moving.find(({ row }) => row.takes.includes(cut))!;
  const takes = moved(plan, one, shiftOf(plan, one, byS));
  const to = takes.find(({ takeId }) => takeId === cut.takeId) ?? cut;
  return to.startS + LEAST_S;
}

/** The first unit of a row that moves with a speech that begins at `g`. A take
 *  of which nobody knows what is said in it does not belong together with one:
 *  it moves only when it begins later. */
function firstLater({ units }: Row, g: number, togetherS: number): number {
  const n = units.findIndex(({ at, piece }) => {
    const fromS = piece === null ? g : g - togetherS;
    return at >= fromS - ROUNDING_S && !piece?.isRest;
  });
  return n < 0 ? units.length : n;
}

/** A move as it is carried out in each row. */
interface Plan {
  readonly moving: readonly Moving[];
  readonly blocks: SpeechBlocks;
  /** The last one that stays begins then. A take that runs by then has
   *  begun, and only what it says is moved. */
  readonly lastStartS: number;
}

/** The takes of a row that are other ones when what moves in it plays `byS`
 *  later. */
function moved(plan: Plan, one: Moving, byS: number): EditedTake[] {
  const { units, takes } = one.row;
  const unit = units[one.first];
  if (unit === undefined || byS === 0) return [];
  const { take } = unit;
  const before = units[one.first - 1];
  const later = takes
    .slice(takes.indexOf(take) + 1)
    .map((o) => ({ ...o, startS: o.startS + byS }));
  if (before?.take !== take) return [...begun(plan, one, byS), ...later];
  const was = gapBefore(unit, before);
  const gap = { ...was, lengthS: was.lengthS + byS };
  return [regapped(take, plan.blocks, was, gap), ...later];
}

/** The take of the first unit that moves, which is the first one in it, and
 *  the take before it when the quiet at its end changes. */
function begun(plan: Plan, one: Moving, byS: number): EditedTake[] {
  const { blocks, lastStartS } = plan;
  const unit = one.row.units[one.first]!;
  const { take, piece, at } = unit;
  const before = beforeOf(plan, one, byS);
  const toS = at + byS;
  const headS = at - take.startS;
  const recordedS = piece === null ? 0 : piece.fromS - firstSecond(take);
  if (piece === null || recordedS < HEAD_S) {
    const startS = Math.max(0, toS - headS);
    return [...shortened(before, startS, blocks), { ...take, startS }];
  }
  /** The take with its first word at `toS` all the same. */
  const from = (startS: number): EditedTake => {
    const lengthS = toS - startS;
    if (Math.abs(lengthS - headS) < ROUNDING_S) return { ...take, startS };
    const was = gapBefore(unit, null);
    return regapped({ ...take, startS }, blocks, was, { ...was, lengthS });
  };
  if (take.startS <= lastStartS) return [from(take.startS)];
  const wantedS = Math.max(headS, recordedS);
  const isLast = before.unit !== null && before.unit.endS >= before.endS;
  const tailS = isLast ? wantedTail(before.unit) : 0;
  const roomS = toS - before.endS;
  // Where both quiets do not fit any more they give way alike.
  const evenS =
    roomS < tailS + wantedS
      ? before.endS + (tailS * roomS) / (tailS + wantedS)
      : toS - wantedS;
  const leastS = Math.max(before.leastStartS, lastStartS + HEAD_S / 10);
  const mostS = Math.max(0, toS - HEAD_S);
  const startS = Math.min(Math.max(evenS, leastS), mostS);
  return [...shortened(before, startS, blocks), from(startS)];
}

/** How long the quiet behind the last word of a take may be. */
function wantedTail(unit: Unit): number {
  if (unit.piece === null) return 0;
  const { fromS, toS, lengthS } = gapAfter(unit, null);
  const recordedS = toS - fromS;
  return recordedS < HEAD_S ? 0 : Math.max(recordedS, lengthS);
}

/** The take before one that begins at `startS`, when the quiet it ends with
 *  has to change for that: it lasts as long as it can again. */
function shortened(
  { unit }: Before,
  startS: number,
  blocks: SpeechBlocks,
): EditedTake[] {
  if (unit?.piece == null) return [];
  const wantedS = wantedTail(unit);
  const was = gapAfter(unit, null);
  const lengthS = Math.min(wantedS, startS - unit.endS);
  if (wantedS === 0 || Math.abs(lengthS - was.lengthS) < ROUNDING_S) return [];
  return [regapped(unit.take, blocks, was, { ...was, lengthS })];
}

/** How far everything that moves can go towards the start: `leastS` is 0 or
 *  below. */
interface Limit {
  readonly leastS: number;
  readonly stoppedBy: string | null;
  readonly passes: boolean;
}

/** What moves with unit `n` of `own`, and what stays. */
function planOf(
  rows: readonly Row[],
  blocks: SpeechBlocks,
  own: Row,
  n: number,
): Plan & { readonly limit: Limit; readonly mostS: number } {
  const g = own.units[n]!.at;
  const moving = rows.map((row) => {
    const isSame = row.actorId === own.actorId;
    const first = firstLater(row, g, isSame ? 0 : TOGETHER_S);
    return { row, first: row === own ? n : first };
  });
  const stays = moving.flatMap(({ row, first }) =>
    row.units
      .slice(0, first)
      .filter(isShown)
      .map(({ at, piece }) => ({
        ...{ actorId: row.actorId, at },
        laterS: piece === null ? HEAD_S : LATER_S,
      })),
  );
  const lastStartS = Math.max(0, ...stays.map(({ at }) => at));
  const plan = { moving, blocks, lastStartS };
  const limits = [
    ...moving
      .filter(({ row, first }) => row.units.slice(first).some(isShown))
      .map((one) => ({
        leastS: Math.max(
          leastOf(plan, one),
          leastOfCut(plan, one),
          leastBehind(moving, one),
          leastInTake(one, lastStartS),
        ),
        stoppedBy: one.row.actorId,
        passes: false,
      })),
    ...stays
      .filter(({ actorId }) => actorId !== own.actorId)
      .map(({ actorId, at, laterS }) => ({
        ...{ leastS: at + laterS - g, stoppedBy: actorId, passes: true },
      })),
  ];
  const limit = limits.reduce((a, b) => (b.leastS > a.leastS ? b : a));
  const endsS = moving
    .filter(({ row, first }) => first < row.units.length)
    .map(({ row }) => endOf(row.takes.at(-1)!));
  return {
    ...plan,
    limit: { ...limit, leastS: Math.min(0, limit.leastS) },
    mostS: Math.max(0, LONGEST_S - Math.max(...endsS)),
  };
}

/** How far the first unit that moves in a row can go before its actor would
 *  talk over itself. */
function leastOf(plan: Plan, one: Moving): number {
  const { endS } = beforeOf(plan, one, 0);
  const { at, piece, take } = one.row.units[one.first]!;
  if (endS > 0) return endS + REST_S - at;
  // Before the first one there is nobody to talk over: only its head, if it
  // has one, does not vanish.
  return hasHead(take, piece) ? HEAD_S - at : -take.startS;
}

const hasHead = (take: EditedTake, piece: Piece | null): boolean =>
  piece !== null && piece.fromS - firstSecond(take) >= HEAD_S;

/** The same for a take that cuts another one. That one is replaced whole when
 *  it is cut sooner, and back in the scene once the other one has gone on past
 *  its start. */
function leastOfCut(plan: Plan, one: Moving): number {
  const { take, piece, at } = one.row.units[one.first]!;
  const cutsId = take.waits?.cutsId;
  const cut = plan.moving
    .flatMap(({ row }) => row.takes)
    .find(({ takeId }) => takeId === cutsId);
  const isFirst = one.row.units[one.first - 1]?.take !== take;
  if (cut === undefined || !isFirst) return -Infinity;
  const beginsS = hasHead(take, piece) ? at - HEAD_S : take.startS;
  // At its stop just enough is left, and after a move a rounding less. What is
  // short by no more than that now may be so elsewhere, but no shorter than by
  // the nanosecond of this comparison: with a wider tolerance each move would
  // take a little more.
  const lessS = Math.max(0, cut.startS + LEAST_S - beginsS);
  const spareS = (lessS < ROUNDING_S ? lessS : 0) + 1e-9;
  const isEnough = (byS: number): boolean =>
    beginsS + byS >= cutFrom(plan, cut, byS) - spareS;
  // The one that is cut moves with this one or stays behind it, or its start
  // jumps back once when its quiet returns, which leaves more of it. So there is
  // one place from which on enough is left. Halved so often a scene is exact to
  // the last bits.
  let [tooFarS, leastS] = [-beginsS, 0];
  for (let n = 0; n < 50; n++) {
    const byS = (tooFarS + leastS) / 2;
    if (isEnough(byS)) leastS = byS;
    else tooFarS = byS;
  }
  return leastS;
}

/** The same for the first speech of a take that has begun by `lastStartS`: the
 *  take stays, and a little of the quiet before its first word with it. */
function leastInTake({ row, first }: Moving, lastStartS: number): number {
  const { take, piece, at } = row.units[first]!;
  const isFirst = row.units[first - 1]?.take !== take;
  if (!isFirst || piece === null || take.startS > lastStartS) return -Infinity;
  return hasHead(take, piece) ? take.startS + HEAD_S - at : -Infinity;
}

/** The same for a take behind it that is seen while what is before it is not:
 *  it would come to lie under the one that waits. */
function leastBehind(moving: readonly Moving[], { row, first }: Moving) {
  const shown = row.units.slice(first).find(isShown);
  const { take } = row.units[first]!;
  if (shown === undefined || shown.take === take) return -Infinity;
  const over = overOf(moving, row, shown.take);
  if (over === null || over.isMoving) return -Infinity;
  return endOf(over.last.take) - shown.take.startS;
}

/** By how much the first unit that moves in a row does, when what is seen
 *  plays `byS` later. What nobody sees now moves as far as it can, and stops
 *  nobody. */
function shiftOf(plan: Plan, one: Moving, byS: number): number {
  const units = one.row.units.slice(one.first);
  if (units.length === 0 || units.some(isShown)) return byS;
  const leastS = Math.max(
    leastOf(plan, one),
    leastInTake(one, plan.lastStartS),
  );
  return Math.max(byS, Math.min(0, leastS));
}

/** The other times of the play when what moves plays `byS` later. */
function timesAfter(plan: Plan, byS: number): Retimed[] {
  return retimed(
    plan.moving.flatMap(({ row }) => row.takes),
    plan.moving.flatMap((one) => moved(plan, one, shiftOf(plan, one, byS))),
  );
}

const retimed = (
  takes: readonly EditedTake[],
  changed: readonly EditedTake[],
): Retimed[] =>
  changed.map((take) => {
    const { takeId } = take;
    const was = takes.find((o) => o.takeId === takeId)!;
    return { takeId, from: timesOf(was), to: timesOf(take) };
  });

/** The move that makes the rest before `speech` the one that sounds like an
 *  answer, seen from where a move by `byS` leads. */
function naturalBy(
  { moving }: Plan,
  takes: readonly EditedTake[],
  blocks: SpeechBlocks,
  speech: SpeechId,
  byS: number,
): number {
  const late = new Set(
    moving.flatMap(({ row, first }) =>
      row.units.slice(first).map(({ take, at }) => `${take.takeId} ${at}`),
    ),
  );
  const lanes = lanesOf(takes, blocks).map((lane) => ({
    ...lane,
    speeches: lane.speeches.map((one) =>
      late.has(`${one.takeId} ${one.at}`) ? { ...one, at: one.at + byS } : one,
    ),
  }));
  return byS + NATURAL_S - pauseOf(lanes, speech)!.pauseS;
}

/** Moves a speech by `byS` seconds with all that begins together with it or
 *  later, in every lane. It stops where an actor would talk over itself, and
 *  where a speech that began before it would no longer; alone it may pass
 *  others. Within `nearS` seconds
 *  of the rest that sounds like an answer it goes there instead. */
export function moveOf(
  takes: readonly EditedTake[],
  blocks: SpeechBlocks,
  { speech, byS, nearS = 0, only }: SpeechMove,
): Moved {
  const all = rowsOf(takes, blocks);
  const found = find(all, speech);
  if (found === null || !Number.isFinite(byS)) return NO_MOVE;
  const { actorId } = found.row;
  const rows = only ? all.filter((row) => row.actorId === actorId) : all;
  const plan = planOf(rows, blocks, found.row, found.n);
  const { limit, mostS } = plan;
  const within = (s: number): number =>
    Math.min(mostS, Math.max(limit.leastS, s));
  const isStopped = byS < limit.leastS - ROUNDING_S;
  const plainS = within(byS);
  const drawnS =
    nearS > 0 ? naturalBy(plan, takes, blocks, speech, plainS) : Infinity;
  const isNatural =
    Math.abs(drawnS - plainS) <= nearS &&
    Math.abs(within(drawnS) - drawnS) < 2 * HEAD_S;
  const doneS = isNatural ? within(drawnS) : plainS;
  return {
    byS: doneS,
    isNatural,
    stoppedBy: isStopped && !isNatural ? limit.stoppedBy : null,
    passes: isStopped && !isNatural && limit.passes,
    times: doneS === 0 ? [] : timesAfter(plan, doneS),
  };
}

/** Moves one end of a speech by `byS` seconds. What is left of it is heard
 *  when it was heard before, and nothing else moves. It stops at what was
 *  found, at the next speech of its actor, and before nothing is left. */
export function cropOf(
  takes: readonly EditedTake[],
  blocks: SpeechBlocks,
  { speech, end, byS }: SpeechCrop,
): Cropped {
  const rows = rowsOf(takes, blocks);
  const found = find(rows, speech);
  if (found === null || !Number.isFinite(byS)) return { byS: 0, times: [] };
  const { row, n } = found;
  const isStart = end === "start";
  const unit = row.units[n]!;
  const beside = row.units[isStart ? n - 1 : n + 1];
  const next = beside?.take === unit.take ? beside : null;
  const gap = isStart ? gapBefore(unit, next) : gapAfter(unit, next);
  const spareS = Math.max(0, unit.piece!.len - LEAST_S);
  const mostS = Math.max(
    0,
    Math.min(
      isStart ? unit.piece!.cutA : unit.piece!.cutB,
      roomBeside(rows, unit, isStart, next, isAsRecorded(gap) ? 0 : REST_S),
      restorable(gap),
    ),
  );
  const outS = Math.min(mostS, Math.max(-spareS, isStart ? -byS : byS));
  if (Math.abs(outS) < ROUNDING_S) return { byS: 0, times: [] };
  const left = {
    fromS: isStart ? gap.fromS : gap.fromS + outS,
    toS: isStart ? gap.toS - outS : gap.toS,
    lengthS: gap.lengthS - outS,
  };
  const { take } = unit;
  const { lengthS } = take;
  const changed = {
    ...regapped(take, blocks, gap, left),
    lengthS,
  };
  return {
    byS: isStart ? -outS : outS,
    times: retimed(takes, [changed]),
  };
}

/** How much of a rest can be speech again: all of one that lasts as long as it
 *  was recorded. Of another one a little stays, to last the rest of it. */
function restorable({ fromS, toS, lengthS }: Gap): number {
  const mostS = Math.min(toS - fromS, lengthS);
  return isAsRecorded({ fromS, toS, lengthS }) ? mostS : mostS - HEAD_S;
}

/** How much longer `unit` can be at one end before it is nearer than `restS`
 *  to the next speech of its actor, or at the second at which its take is
 *  cut. */
function roomBeside(
  rows: readonly Row[],
  unit: Unit,
  isStart: boolean,
  next: Unit | null,
  restS: number,
): number {
  const { take, at, endS } = unit;
  const others = rows
    .filter((row) => row.actorId === take.actorId)
    .flatMap((row) => row.units)
    .filter((o) => o !== unit && !o.piece?.isRest)
    .filter((o) => isShown(o) || o === next);
  if (isStart) {
    // One of which nobody knows what is said may be cut before its end.
    const untilS = (o: Unit): number =>
      o.piece === null ? o.take.startS + o.take.shownS : o.endS;
    const ends = others.filter((o) => o.at < at).map((o) => untilS(o) + restS);
    return at - Math.max(0, ...ends);
  }
  const starts = others.filter((o) => o.at > at).map((o) => o.at - restS);
  return Math.min(take.startS + take.shownS, ...starts) - endS;
}

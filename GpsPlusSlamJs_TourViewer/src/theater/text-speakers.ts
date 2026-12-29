/**
 * Who says the lines of a text that somebody typed: what has to be asked
 * before it can be the text of a play, and what the play gets once that is
 * answered.
 *
 * Sidecar: `text-speakers.ts.md`.
 */

import {
  castInUse,
  cleanActorName,
  NEW_SCENE,
  type Coming,
  type NewTake,
  type TheaterScene,
} from "../theater-document";
import { NO_FIGURE } from "./play-file";
import type { ScriptPart } from "./play-script";
import { withSpokenIds } from "./script-changes";
import { withIds } from "./script-ids";
import {
  nameKey,
  scriptIn,
  textOf,
  type ReadLine,
  type ScriptReading,
} from "./script-text";

/** A name in the text that belongs to nobody on the stage. */
export interface AskedName {
  readonly key: string;
  readonly name: string;
  readonly lines: number;
  /** The text cannot be used without an answer. The lines of somebody who was
   *  taken out can stay theirs. */
  readonly isNeeded: boolean;
  /** The one of that name who was taken out. */
  readonly outId?: string;
}

/** Who says the lines of a name: somebody new, or of the cast. `out`: they
 *  are no words of the play. Empty: nobody is chosen. */
export type Answer = "" | "new" | "out" | `actor:${string}`;
/** By the keys of the names; `BEFORE` for what stands before the first one, and
 *  `NOBODY` for all that stands alone further down. No name has these keys. */
export type Answers = Readonly<Record<string, Answer>>;
export const BEFORE = "";
export const NOBODY = "\n";
/** The one for `key`. A name may be a word that every object knows, as
 *  "constructor" is one. */
export const answerFor = (answers: Answers, key: string): Answer =>
  Object.hasOwn(answers, key) ? answers[key]! : "";

type Reading = Extract<ScriptReading, { kind: "read" }>;

export type TypedText =
  | Extract<ScriptReading, { kind: "refused" }>
  | (Omit<Reading, "unknown"> & {
      /** How many lines somebody says. */
      readonly lines: number;
      /** Names of figures that the page paints: they come by themselves. */
      readonly comes: readonly string[];
      readonly asked: readonly AskedName[];
    });

type Read = Extract<TypedText, { kind: "read" }>;

const namedIn = <T extends { readonly name: string }>(
  all: readonly T[],
  name: string,
): T | undefined => all.find((one) => nameKey(one.name) === nameKey(name));

/** Whoever of that name was taken out, first of all one with a take or lines:
 *  nobody else may have their name. */
export const outOf = (scene: TheaterScene, name: string): Coming | undefined =>
  namedIn(castInUse(scene).removed ?? [], name) ??
  namedIn(scene.removed ?? [], name);

/** Those who were taken out and have lines. */
function outWithLines({ removed = [], parts = [] }: TheaterScene) {
  const speak = new Set(
    parts.flatMap(({ lines }) => lines.map((line) => line.actorId)),
  );
  return removed.filter((one) => speak.has(one.actorId));
}

const texts = new WeakMap<TheaterScene, string>();
/** The text of the play, also of those who were taken out; written once for
 *  each state of the play. */
export function textOfScene(scene: TheaterScene): string {
  const { parts = [], actors, removed = [] } = scene;
  const text = texts.get(scene) ?? textOf(parts, [...actors, ...removed]);
  texts.set(scene, text);
  return text;
}

/** What `text` says in this play. `room`: how many more can play in it,
 *  besides those who were taken out and have kept their place. */
export function readTyped(
  scene: TheaterScene,
  text: string,
  room = Infinity,
): TypedText {
  const outs = outWithLines(scene);
  const reading = scriptIn(text, [...scene.actors, ...outs]);
  if (reading.kind === "refused") return reading;
  const { unknown, ...rest } = reading;
  const lines = rest.parts.flatMap((part) => part.lines);
  // Whoever was taken out and is still needed has a place.
  const { removed: kept = [] } = castInUse(scene);
  let left = room;
  const comes = unknown
    .map(({ name }) => namedIn(NEW_SCENE.actors, name)?.name)
    .filter((name) => name !== undefined)
    .filter((name) => namedIn(kept, name) !== undefined || left-- > 0);
  const asked = unknown
    .filter(({ name }) => !comes.some((o) => nameKey(o) === nameKey(name)))
    .map((one): AskedName => {
      const out = outOf(scene, one.name);
      return {
        ...{ ...one, key: nameKey(one.name), isNeeded: true },
        ...(out && { outId: out.actorId }),
      };
    });
  const spare = outs.flatMap(({ actorId, name }): AskedName[] => {
    const n = lines.filter((line) => line.actorId === actorId).length;
    const key = nameKey(name);
    return n === 0
      ? []
      : [{ key, name, lines: n, isNeeded: false, outId: actorId }];
  });
  return {
    ...{ ...rest, lines: lines.length, comes },
    asked: [...asked, ...spare],
  };
}

/** The figure of the page with that name, whoever of that name was taken out,
 *  or somebody who is only a name. */
function comingAs(
  scene: TheaterScene,
  name: string,
  newId: () => string,
): Coming {
  const out = outOf(scene, name);
  if (out !== undefined) return out;
  const painted = namedIn(NEW_SCENE.actors, name);
  return {
    actorId: newId(),
    name: painted?.name ?? cleanActorName(name) ?? name,
    libraryId: painted?.libraryId ?? NO_FIGURE,
  };
}

/** The lines of `parts` as the text shows them: whoever was taken out has lost
 *  them to one on the stage who has the same name. */
function shownParts(
  { actors, removed = [] }: TheaterScene,
  parts: readonly ScriptPart[],
): readonly ScriptPart[] {
  const heirs = new Map(
    removed.map(({ actorId, name }) => [
      actorId,
      namedIn(actors, name)?.actorId ?? actorId,
    ]),
  );
  return parts.map(({ lines }) => ({
    lines: lines.map((line) => ({
      ...line,
      actorId: heirs.get(line.actorId) ?? line.actorId,
    })),
  }));
}

/** Whose lines those of a name are, by its key, and those who come for them;
 *  `null` while an answer is missing. */
function speakersOf(
  scene: TheaterScene,
  { comes, asked }: Read,
  answers: Answers,
  newId: () => string,
): { readonly byKey: ReadonlyMap<string, string>; cast: Coming[] } | null {
  const cast = comes.map((name) => comingAs(scene, name, newId));
  const byKey = new Map(cast.map((one) => [nameKey(one.name), one.actorId]));
  for (const { key, name, isNeeded } of asked) {
    const answer = answerFor(answers, key);
    if (answer === "new") {
      const one = comingAs(scene, name, newId);
      cast.push(one);
      byKey.set(key, one.actorId);
      continue;
    }
    const actorId = onStage(scene, answer);
    if (actorId !== undefined) byKey.set(key, actorId);
    else if (isNeeded) return null;
  }
  return { byKey, cast };
}

const onStage = (
  { actors }: TheaterScene,
  answer: Answer,
): string | undefined =>
  actors.find((one) => answer === `actor:${one.actorId}`)?.actorId;

/** What stands in `read` without a name, and whose words it is: of nobody
 *  where it is left out, `undefined` while that is not said. */
function looseIn(scene: TheaterScene, read: Read, answers: Answers) {
  const by = (key: string): string | null | undefined => {
    const answer = answerFor(answers, key);
    return answer === "out" ? null : onStage(scene, answer);
  };
  const { before, nobody, nobodyAt } = read;
  const first = { text: before, at: { part: 0, line: 0 }, by: by(BEFORE) };
  return [
    ...(before === "" ? [] : [first]),
    ...nobody.map((text, i) => ({ text, at: nobodyAt[i]!, by: by(NOBODY) })),
  ];
}

/** What the play gets of `read` with these answers, for `textSet` of the
 *  document; `null` while one is missing. A line keeps the id that it has in
 *  `old`, the script before the text was changed at all, or that it was spoken
 *  with in a take of the scene or in one of `waiting`. */
export function textWith(
  scene: TheaterScene,
  read: Read,
  answers: Answers,
  newId: () => string,
  {
    old = scene.parts ?? [],
    waiting = [],
  }: {
    readonly old?: readonly ScriptPart[];
    readonly waiting?: readonly NewTake[];
  } = {},
): {
  readonly parts: readonly ScriptPart[];
  readonly cast: Coming[];
  /** Words of it are left out. */
  readonly isLess: boolean;
} | null {
  const speakers = speakersOf(scene, read, answers, newId);
  const loose = looseIn(scene, read, answers);
  if (speakers === null || loose.some(({ by }) => by === undefined)) {
    return null;
  }
  const { byKey, cast } = speakers;
  const outs = new Map(read.asked.map(({ outId, key }) => [outId, key]));
  const said = (line: ReadLine): ReadLine => {
    const key =
      line.actorId === null ? nameKey(line.name) : outs.get(line.actorId);
    const actorId = byKey.get(key ?? "") ?? line.actorId;
    const { text, note } = line;
    if (actorId === null) return line;
    return { actorId, text, ...(note !== undefined && { note }) };
  };
  const all = read.parts.map(({ lines }) => ({ lines: lines.map(said) }));
  // From the end on: each place counts the lines before it.
  for (const { text, at, by } of [...loose].reverse()) {
    if (typeof by !== "string") continue;
    if (at.part === all.length) all.push({ lines: [] });
    all[at.part]!.lines.splice(at.line, 0, { actorId: by, text });
  }
  const speaking = [...scene.actors, ...cast, ...(scene.removed ?? [])];
  const now = shownParts(scene, scene.parts ?? []);
  const isSame = textOf(now, speaking) === textOf(all, speaking);
  const known = new Set(old.flatMap(({ lines }) => lines.map(({ id }) => id)));
  const parts = isSame
    ? now
    : withSpokenIds(
        withIds(shownParts(scene, old), all, speaking, newId),
        known,
        [...scene.takes, ...waiting],
      );
  return {
    parts,
    ...{ cast, isLess: loose.some(({ by }) => by === null) },
  };
}

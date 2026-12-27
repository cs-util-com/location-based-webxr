/**
 * Who says the lines of a text that somebody typed: what has to be asked
 * before it can be the text of a play, and what the play gets once that is
 * answered.
 *
 * Sidecar: `text-speakers.ts.md`.
 */

import {
  cleanName,
  NEW_SCENE,
  type Coming,
  type TheaterScene,
} from "../theater-document";
import { NO_FIGURE } from "./play-file";
import type { ScriptPart } from "./play-script";
import { withIds } from "./script-ids";
import {
  nameKey,
  scriptIn,
  textOf,
  type ReadLine,
  type ReadPart,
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
/** By the keys of the names; `BEFORE` for what stands before the first one. */
export type Answers = Readonly<Record<string, Answer>>;
export const BEFORE = "";

export type TypedText =
  | Extract<ScriptReading, { kind: "refused" }>
  | {
      readonly kind: "read";
      readonly parts: readonly ReadPart[];
      /** How many lines somebody says. */
      readonly lines: number;
      readonly before: string;
      /** Names of figures that the page paints: they come by themselves. */
      readonly comes: readonly string[];
      readonly asked: readonly AskedName[];
    };

type Read = Extract<TypedText, { kind: "read" }>;

const namedIn = <T extends { readonly name: string }>(
  all: readonly T[],
  name: string,
): T | undefined => all.find((one) => nameKey(one.name) === nameKey(name));

/** Those who were taken out and have lines. */
function outWithLines({ removed = [], parts = [] }: TheaterScene) {
  const speak = new Set(
    parts.flatMap(({ lines }) => lines.map((line) => line.actorId)),
  );
  return removed.filter((one) => speak.has(one.actorId));
}

/** The text of the play, also of those who were taken out. */
export const textOfScene = ({
  parts = [],
  actors,
  removed = [],
}: TheaterScene): string => textOf(parts, [...actors, ...removed]);

/** What `text` says in this play. `room`: how many more can play in it. */
export function readTyped(
  scene: TheaterScene,
  text: string,
  room = Infinity,
): TypedText {
  const outs = outWithLines(scene);
  const reading = scriptIn(text, [...scene.actors, ...outs]);
  if (reading.kind === "refused") return reading;
  const { parts, unknown, before } = reading;
  const lines = parts.flatMap((part) => part.lines);
  const comes = unknown
    .map(({ name }) => namedIn(NEW_SCENE.actors, name)?.name)
    .filter((name) => name !== undefined)
    .slice(0, room);
  const asked = unknown
    .filter(({ name }) => !comes.some((o) => nameKey(o) === nameKey(name)))
    .map((one): AskedName => {
      const out = namedIn(scene.removed ?? [], one.name);
      return {
        ...{ ...one, key: nameKey(one.name), isNeeded: true },
        ...(out && { outId: out.actorId }),
      };
    });
  const left = outs.flatMap(({ actorId, name }): AskedName[] => {
    const n = lines.filter((line) => line.actorId === actorId).length;
    const key = nameKey(name);
    return n === 0
      ? []
      : [{ key, name, lines: n, isNeeded: false, outId: actorId }];
  });
  return {
    ...{ kind: "read", parts, lines: lines.length, before, comes },
    asked: [...asked, ...left],
  };
}

/** The figure of the page with that name, whoever of that name was taken out,
 *  or somebody who is only a name. */
function comingAs(
  scene: TheaterScene,
  name: string,
  newId: () => string,
): Coming {
  const out = namedIn(scene.removed ?? [], name);
  if (out !== undefined) return out;
  const painted = namedIn(NEW_SCENE.actors, name);
  return {
    actorId: newId(),
    name: painted?.name ?? cleanName(name) ?? name,
    libraryId: painted?.libraryId ?? NO_FIGURE,
  };
}

/** The lines of the play as the text shows them: whoever was taken out has
 *  lost them to one on the stage who has the same name. */
function shownParts({
  actors,
  removed = [],
  parts = [],
}: TheaterScene): readonly ScriptPart[] {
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

/** What the play gets of `read` with these answers, for `textSet` of the
 *  document; `null` while one is missing. */
export function textWith(
  scene: TheaterScene,
  { parts, before, comes, asked }: Read,
  answers: Answers,
  newId: () => string,
): { readonly parts: readonly ScriptPart[]; readonly cast: Coming[] } | null {
  const cast = comes.map((name) => comingAs(scene, name, newId));
  /** Whose lines those of a name are, by its key. */
  const speakers = new Map(cast.map((one) => [nameKey(one.name), one.actorId]));
  const onStage = (answer: Answer | undefined): string | undefined =>
    scene.actors.find((one) => answer === `actor:${one.actorId}`)?.actorId;
  for (const { key, name, isNeeded } of asked) {
    const answer = answers[key];
    if (answer === "new") {
      const one = comingAs(scene, name, newId);
      cast.push(one);
      speakers.set(key, one.actorId);
      continue;
    }
    const actorId = onStage(answer);
    if (actorId !== undefined) speakers.set(key, actorId);
    else if (isNeeded) return null;
  }
  const outs = new Map(asked.map(({ outId, key }) => [outId, key]));
  const said = (line: ReadLine): ReadLine => {
    const key =
      line.actorId === null ? nameKey(line.name) : outs.get(line.actorId);
    const actorId = speakers.get(key ?? "") ?? line.actorId;
    const { text, note } = line;
    if (actorId === null) return line;
    return { actorId, text, ...(note !== undefined && { note }) };
  };
  const all = parts.map(({ lines }) => ({ lines: lines.map(said) }));
  const first = onStage(answers[BEFORE]);
  if (before !== "" && first !== undefined) {
    const [part, ...others] = all;
    const line: ReadLine = { actorId: first, text: before };
    all.splice(0, all.length, { lines: [line, ...(part?.lines ?? [])] });
    all.push(...others);
  } else if (before !== "" && answers[BEFORE] !== "out") return null;
  const speaking = [...scene.actors, ...cast, ...(scene.removed ?? [])];
  return { parts: withIds(shownParts(scene), all, speaking, newId), cast };
}

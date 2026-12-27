/**
 * Plays for the rules of moved and cropped speeches: when their takes begin,
 * and when somebody speaks in them. There is no sound.
 */
import {
  array,
  boolean,
  constant,
  constantFrom,
  double,
  integer,
  oneof,
  option,
  record,
  tuple,
  type Arbitrary,
} from "fast-check";
import {
  NEW_SCENE,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
  type NewTake,
  type TheaterDocumentState,
} from "../theater-document";
import type { SpeechBlock, SpeechBlocks } from "../theater/speech-lanes";

export interface MadePlay {
  readonly state: TheaterDocumentState;
  readonly blocks: SpeechBlocks;
}

const seconds = (min: number, max: number): Arbitrary<number> =>
  double({ min, max, noNaN: true }).map((s) => Math.round(s * 1e4) / 1e4);

/** Speeches one behind the other, and how long the recording is. */
const recordings: Arbitrary<{ blocks: SpeechBlock[]; recordedS: number }> =
  record({
    headS: oneof(seconds(0, 3), seconds(0, 0.1)),
    tailS: seconds(0, 3),
    speeches: array(
      tuple(seconds(0.1, 3), oneof(seconds(0.25, 3), seconds(0.1, 0.25))),
      { minLength: 1, maxLength: 4 },
    ),
  }).map(({ headS, tailS, speeches }) => {
    let toS = 0;
    const blocks = speeches.map(([gapS, lengthS], i) => {
      const fromS = i === 0 ? headS : toS + gapS;
      toS = fromS + lengthS;
      return { fromS, toS };
    });
    return { blocks, recordedS: toS + tailS };
  });

const takes = array(
  record({
    said: recordings,
    /** How long nobody is there before it. */
    gapS: option(seconds(0, 4), { nil: 0 }),
    /** So much of it is not played at its start. */
    skippedS: option(seconds(0, 2), { nil: 0, freq: 3 }),
    /** `silent`: nobody speaks in it; `unread`: that is not known. */
    is: integer({ min: 0, max: 9 }).map(
      (n) => (["unread", "silent"] as const)[n] ?? "spoken",
    ),
  }),
  { maxLength: 3 },
);

/** A take that waits: when it begins after the start of the play, and whether
 *  it goes on from the one that is there then, or is made again for it. */
const waiting = record({
  said: recordings,
  startS: seconds(0, 12),
  actorId: constantFrom("king", "jester", "squirrel"),
  goesOn: boolean(),
  isAgain: boolean(),
});

/** The plays of three actors with up to three takes each; `drafts`: in half of
 *  them another take waits. */
export const madePlays = ({ drafts = false } = {}): Arbitrary<MadePlay> =>
  record({
    actors: tuple(takes, takes, takes),
    /** All of them come so late, and each a little after that: takes that
     *  begin nearly at once. */
    comeS: option(tuple(seconds(0, 9), seconds(0, 0.3), seconds(0, 0.3)), {
      nil: [0, 0, 0] as const,
    }),
    draft: drafts ? option(waiting) : constant(null),
  }).map(({ actors, comeS: [comeS, ...moreS], draft }) => {
    const blocks: Record<string, readonly SpeechBlock[] | null> = {};
    let state = reduce(undefined, act.sceneOpened(NEW_SCENE));
    const add = (take: NewTake, of: readonly SpeechBlock[] | null): void => {
      blocks[take.takeId] = of;
      state = reduce(state, act.takeRecorded(take));
    };
    actors.forEach((own, n) => {
      let endS = comeS + (moreS[n - 1] ?? 0);
      own.forEach(({ said, gapS, skippedS, is }, i) => {
        const { actorId } = NEW_SCENE.actors[n]!;
        const takeId = `${actorId}-${i}`;
        const fromS = Math.min(skippedS, said.recordedS - 0.3);
        const startS = endS + gapS;
        const lengthS = said.recordedS - fromS;
        const clip = fromS > 0 ? { fromS } : {};
        const take = { takeId, actorId, startS, lengthS, againId: null };
        add(
          { ...take, ...clip },
          { unread: null, silent: [], spoken: said.blocks }[is],
        );
        state = reduce(state, act.takeKept({ takeId }));
        endS = startS + lengthS;
      });
    });
    if (draft) {
      const { actorId, startS, said, goesOn, isAgain } = draft;
      const there = state.scene.takes.find(
        (take) =>
          take.actorId === actorId &&
          take.startS < startS &&
          startS < take.startS + take.lengthS,
      );
      const takeId = there?.takeId ?? null;
      add(
        {
          ...{ takeId: "waits", actorId, startS, lengthS: said.recordedS },
          againId: isAgain ? takeId : null,
          ...(goesOn && takeId && { continuesId: takeId }),
        },
        said.blocks,
      );
    }
    return { state, blocks };
  });

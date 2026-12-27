/**
 * Test-only: plays made up in code, with takes that were cut, gone on from,
 * put in place, binned or cut off, and what is seen and heard of one that a
 * page has opened. No clip in them has rests or begins behind the start of its
 * recording.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import { Group } from "three";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { theaterDocumentActions, type TheaterScene } from "../theater-document";
import type { StageFrame } from "../theater/ar-stage";
import { SOUND_SETTINGS } from "../theater/hearing";
import { pageReducer } from "../theater/page-slice";
import { pinsOf } from "../theater/pin-edit";
import type { PoseTrack } from "../theater/pose-track";
import type { SceneFiles } from "../theater/scene-files";
import { createScenePlayer } from "../theater/scene-player";
import type { HeldScene } from "../theater/scene-store";
import { PLAIN } from "../theater/stage-colours";
import { createTakeWriter, type TakeStart } from "../theater/take-files";
import {
  theaterReducer,
  theaterStepped,
  type FlowEvent,
} from "../theater/theater-session-slice";
import { FakeAudioContext } from "./theater-audio";
import { sliceOf, startOf, writeScene, type TheaterPage } from "./theater-bed";

/** A recording of a play. */
interface SampleRecording {
  readonly takeId: string;
  readonly start: Partial<TakeStart>;
  /** How long it was recorded, seconds. */
  readonly ranS: number;
  /** The page went away while it was recorded: it has no end. */
  readonly isCutOff?: true;
}

export interface SamplePlay {
  /** The scene, as a value that nobody has looked at. */
  readonly scene: object;
  readonly recordings: readonly SampleRecording[];
  /** Up to here it is looked at, seconds. */
  readonly untilS: number;
}

const ACTORS = [
  { actorId: "king", libraryId: "builtin:king", name: "King" },
  { actorId: "jester", libraryId: "builtin:jester", name: "Jester" },
  { actorId: "squirrel", libraryId: "builtin:squirrel", name: "Squirrel" },
];
const pin = (atS: number, over: object = {}) => ({
  ...{ atS, shift: [0, 0, 0], turn: 0, size: 1, nod: 0, roll: 0 },
  ...{ lookAt: null, ...over },
});
const take = (
  takeId: string,
  actorId: string,
  startS: number,
  lengthS: number,
  over: object = {},
) => ({
  ...{ takeId, actorId, startS, lengthS, againId: null },
  ...{ status: "kept", ...over },
});
const recording = (
  takeId: string,
  actorId: string,
  startS: number,
  ranS: number,
  over: Partial<TakeStart> = {},
): SampleRecording => ({ takeId, start: { actorId, startS, ...over }, ranS });

const JOINT = { shift: [0.4, 0.1, -0.7], turn: 0.9, around: [1.1, -1.9] };
/** As the phone wrote it into the file of the take. */
const RECORDED_JOINT = JOINT as unknown as NonNullable<TakeStart["joint"]>;

/** That a take which begins at `startS` goes on from another, as the page notes
 *  it: `olderS` is where the other one begins. */
const goesOn = (continuesId: string, startS: number, olderS: number) => ({
  continuesId,
  leftAtS: startS - olderS,
});

export const SAMPLE_PLAYS: Readonly<Record<string, SamplePlay>> = {
  "takes that were cut and gone on from": {
    scene: {
      name: "The chain",
      actors: ACTORS,
      takes: [
        take("k1", "king", 1, 3.3000000000000003),
        take("j1", "jester", 0.35, 5),
        take("k2", "king", 4.300000000000001, 2.8, {
          ...{ ...goesOn("k1", 4.300000000000001, 1), joint: JOINT },
        }),
        // Its joint was never written.
        take("k3", "king", 7.1000000000000005, 3.2, {
          ...goesOn("k2", 7.1000000000000005, 4.300000000000001),
        }),
      ],
    },
    recordings: [
      recording("k1", "king", 1, 6.2),
      recording("j1", "jester", 0.35, 5),
      recording("k2", "king", 4.300000000000001, 5.1, {
        ...{ ...goesOn("k1", 4.300000000000001, 1), joint: RECORDED_JOINT },
      }),
      recording("k3", "king", 7.1000000000000005, 3.2, {
        ...goesOn("k2", 7.1000000000000005, 4.300000000000001),
      }),
    ],
    untilS: 12,
  },
  "pins and bases": {
    scene: {
      actors: [
        {
          ...ACTORS[0],
          base: {
            ...pin(2.2, { shift: [1, 0.2, -0.5], turn: 0.7, size: 1.4 }),
            ...{ takeId: "p1", around: [0.9, 0.45, -2.3] },
          },
          movement: { calm: 0.5 },
        },
        {
          ...ACTORS[1],
          base: {
            ...pin(1, { shift: [-1, 0, 0.3], turn: -0.4 }),
            ...{ takeId: "gone", around: [1.5, 0.45, -2] },
          },
        },
        ACTORS[2],
      ],
      takes: [
        take("p1", "king", 0.7, 3.2, {
          pins: [
            pin(-0.4, { nod: 0.2 }),
            pin(1.2, { shift: [0.2, 0, 0.1], lookAt: "jester" }),
            // Behind the cut.
            pin(4.5, { shift: [2, 0, 1], turn: 2, size: 0.7 }),
          ],
        }),
        take("j1", "jester", 2, 3, { asActed: true }),
        take("p2", "king", 6.1, 3, {
          ...{ ...goesOn("p1", 6.1, 0.7), joint: JOINT },
          pins: [pin(0.15, { roll: 0.3 }), pin(1.7, { lookAt: "jester" })],
        }),
        take("j2", "jester", 9.5, 2),
      ],
    },
    recordings: [
      recording("p1", "king", 0.7, 5.5),
      recording("j1", "jester", 2, 3),
      recording("p2", "king", 6.1, 3, goesOn("p1", 6.1, 0.7)),
      recording("j2", "jester", 9.5, 2),
    ],
    untilS: 13,
  },
  "a bin that a take still hangs on": {
    scene: {
      importedFrom: "0mjwe5ig0-aaaa",
      actors: ACTORS,
      takes: [
        take("old", "king", 0, 2.5, { status: "deleted", pins: [pin(1)] }),
        take("bad", "king", 0, 2, { status: "replaced" }),
        take("on", "king", 2.5, 2.1, goesOn("old", 2.5, 0)),
        // What it went on from was deleted for good.
        take("left", "squirrel", 1.25, 2, { joint: JOINT }),
        take("no", "jester", 3, 1, { status: "dropped", againId: "bad" }),
        take("again", "jester", 3, 1.6, { againId: "no" }),
      ],
    },
    recordings: [
      recording("old", "king", 0, 4),
      recording("bad", "king", 0, 2),
      recording("on", "king", 2.5, 2.1, goesOn("old", 2.5, 0)),
      recording("left", "squirrel", 1.25, 2),
      recording("no", "jester", 3, 1),
      recording("again", "jester", 3, 1.6, { againId: "no" }),
    ],
    untilS: 7,
  },
  "a take that waits for its decision": {
    scene: {
      actors: ACTORS,
      takes: [take("k1", "king", 0.2, 4), take("s1", "squirrel", 1, 6)],
    },
    recordings: [
      recording("k1", "king", 0.2, 4),
      recording("s1", "squirrel", 1, 6),
      {
        ...recording("waits", "king", 2.7, 3, {
          ...{ ...goesOn("k1", 2.7, 0.2), joint: RECORDED_JOINT },
        }),
        isCutOff: true,
      },
    ],
    untilS: 9,
  },
};

const FRAMES = 5;
/** Somebody who walks in a circle and looks around, another way for each
 *  take. */
function walkOf(takeId: string, untilS: number): PoseTrack {
  const of = [...takeId].reduce((sum, one) => sum + one.charCodeAt(0), 0) % 7;
  const times = Array.from(
    { length: Math.floor(untilS * FRAMES) + 1 },
    (_, i) => i / FRAMES,
  );
  const poseAt = (t: number): Pose => {
    const half = (0.8 * Math.sin(0.7 * t) + 0.3 * of) / 2;
    return {
      position: [
        1 + Math.sin(0.5 * t + of),
        1.5 + 0.1 * Math.sin(t),
        -1.5 + Math.cos(0.5 * t),
      ],
      rotation: [0, Math.sin(half), 0, Math.cos(half)],
    };
  };
  return { times, poses: times.map(poseAt) };
}

/** Writes `play` as the folder `sceneId` of a disk. */
export async function writeSamplePlay(
  disk: Pick<SceneFiles, "write">,
  sceneId: string,
  { scene, recordings }: SamplePlay,
): Promise<void> {
  for (const { takeId, start, ranS, isCutOff } of recordings) {
    const writer = createTakeWriter(
      (name, data) => disk.write(`${sceneId}/${takeId}/${name}`, data),
      startOf(start),
    );
    for (let n = 0; n < ranS; n++) {
      writer.add(sliceOf(n), walkOf(takeId, Math.min(ranS, n + 1)));
    }
    if (isCutOff !== true) writer.end(ranS, walkOf(takeId, ranS));
    await writer.flush();
  }
  await writeScene(disk, sceneId, scene as TheaterScene);
}

/** As many samples as slices, a second each, now loud and now silent. */
const RATE = 100;
const voiceIn = (bytes: ArrayBuffer) => ({
  samples: Float32Array.from(
    { length: (bytes.byteLength / 3) * RATE },
    (_, i) => (i % 170 < 90 ? 0.6 * Math.sin(i / 3) : 0),
  ),
  rate: RATE,
});

const STEP_S = 0.37;
const PLAY_STEP_S = 0.25;
const FRAME = { dt: 0.1, pose: null } as StageFrame;

/** What is seen and heard of `held`, moment by moment: first with the take
 *  that waits, if one does, then with that one kept. */
export async function watched(
  page: Pick<TheaterPage, "log">,
  held: HeldScene,
  untilS: number,
) {
  let state = {
    theater: theaterReducer(
      undefined,
      theaterDocumentActions.sceneOpened(held.scene),
    ),
    page: pageReducer(undefined, { type: "" }),
  };
  const reduce = (action: UnknownAction): void => {
    state = { ...state, theater: theaterReducer(state.theater, action) };
  };
  const step = (event: FlowEvent): void => reduce(theaterStepped(event));
  const context = new FakeAudioContext();
  context.decode = voiceIn;
  const player = createScenePlayer({
    context: context as unknown as AudioContext,
    setting: SOUND_SETTINGS.b,
    createFigure: () => ({
      object: new Group(),
      update: () => undefined,
      jump: () => undefined,
      showPicture: () => undefined,
      takeFront: () => undefined,
      ghost: () => ({
        object: new Group(),
        stand: () => undefined,
        dispose: () => undefined,
      }),
      dispose: () => undefined,
    }),
    pictures: {
      read: () => Promise.resolve(null),
      decode: () => Promise.reject(new Error("no picture is there")),
    },
    colours: PLAIN,
    state: () => state,
    read: (takeId) => held.read(takeId),
    readMovement: (takeId) => held.readMovement(takeId),
    log: page.log,
    onStatus: () => undefined,
    openWorkshop: () => {
      throw new Error("nobody has another voice");
    },
    onMaking: () => undefined,
    onVoiceFailed: () => undefined,
  });

  async function look() {
    player.sync();
    await player.ready();
    const seen: unknown[] = [];
    for (let i = 0; i * STEP_S <= untilS; i++) {
      player.seek(i * STEP_S);
      player.frame(FRAME, 0);
      seen.push(
        player
          .shown()
          .map(({ actorId, placed }) => [
            actorId,
            ...placed.feet,
            ...placed.head.position,
            ...placed.head.rotation,
            placed.size ?? 1,
          ]),
      );
      const { actors } = state.theater.document.scene;
      seen.push(
        actors.flatMap(({ actorId }) => {
          const edit = i % 5 === 0 ? player.editAt(actorId) : null;
          return edit === null
            ? []
            : [[edit.takeId, edit.atS, edit.sceneS, ...edit.standing.around]];
        }),
      );
    }
    const [began, spots] = [context.started.length, context.panners.length];
    const beganAt = context.currentTime;
    player.seek(0);
    player.play();
    while (!player.isPlaying()) await new Promise((go) => setTimeout(go, 0));
    const heard: unknown[] = [];
    while (player.isPlaying() && heard.length * PLAY_STEP_S < untilS) {
      context.currentTime += PLAY_STEP_S;
      player.frame(FRAME, 0);
      heard.push([
        player.headS(),
        ...player.shown().map(({ mouth }) => mouth),
        ...context.panners
          .slice(spots)
          .flatMap(({ positionX, positionY }) => [
            positionX.value,
            positionY.value,
          ]),
      ]);
    }
    const voices = context.started
      .slice(began)
      .map(({ when, offset, duration }) => [when - beganAt, offset, duration]);
    const { scene } = state.theater.document;
    const pins = scene.actors.flatMap(({ actorId }) =>
      pinsOf(scene, actorId).map(({ takeId, on, atS, sceneS, n }) => [
        ...[takeId, on, atS, sceneS, n],
      ]),
    );
    return { places: placesIn(scene), seen, voices, heard, pins };
  }

  const [waiting] = held.found;
  if (waiting === undefined) return { decided: await look() };
  reduce(theaterDocumentActions.takeRecorded(waiting));
  for (const type of ["enter ar", "place", "recover"] as const) step({ type });
  const undecided = await look();
  step({ type: "keep" });
  step({ type: "done", takeId: waiting.takeId });
  return { undecided, decided: await look() };
}

/** Who is where in the scene. */
export const placesIn = ({ takes }: TheaterScene): unknown[] =>
  takes.map(({ takeId, startS, lengthS, status }) => [
    ...[takeId, startS, lengthS, status],
  ]);

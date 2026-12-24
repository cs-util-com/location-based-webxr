/**
 * What is seen and heard of the scene in AR: its figures where the play head
 * is, from their first take to the end of the scene, their voices, and the person's own figure during the
 * count.
 *
 * Sidecar: `scene-player.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Vector3, type Object3D } from "three";
import {
  actedAfter,
  keptTakes,
  type ActorBase,
  type Joint,
  type NewTake,
} from "../theater-document";
import { createActorPath, type ActorPath, type PathTake } from "./actor-path";
import type { StageFrame } from "./ar-stage";
import { characterOf, isOffered } from "./characters";
import { placeFigure, startPoint, type FigureStand } from "./figure-place";
import type { SoundSetting } from "./hearing";
import { jointOf, recordingOf } from "./joint";
import type { PageRootState, TakeStatus } from "./page-slice";
import { playedTakes } from "./page-view";
import { createSceneSound, type VoicePart } from "./scene-sound";
import { isActedAtBase, type OtherAt } from "./pins";
import { createStageShow, type ShownFigure } from "./stage-show";
import type { StoredTake } from "./take-files";
import { voicePlace, withoutSilentEnd } from "./take-media";
import { createTakeShelf } from "./take-shelf";
import type { TheaterFigure } from "./theater-figure";
import type { TheaterLog } from "./theater-log";
import { endOf, sceneLengthS } from "./timeline";

interface PlayerOptions {
  readonly context: AudioContext;
  readonly setting: SoundSetting;
  readonly createFigure: (libraryId: string) => TheaterFigure;
  readonly state: () => PageRootState;
  readonly read: (takeId: string) => Promise<StoredTake | null>;
  readonly log: Pick<TheaterLog, "add">;
  /** `lengthS` is how long the take could be in the scene, once that is
   *  known: its recording without a silent end. */
  readonly onStatus: (
    takeId: string,
    status: TakeStatus,
    lengthS?: number,
  ) => void;
}

export interface ScenePlayer {
  /** To be put on the stage. */
  readonly object: Object3D;
  /** Makes the figures and wakes the sound: AR begins. */
  enter(): void;
  /** Silent, and holds no take: AR is over. */
  leave(): void;
  /** Holds the takes the scene has now. */
  sync(): void;
  /** The second of the scene that is seen. */
  headS(): number;
  /** The one that is heard, below 0 while a scene is about to begin; `null`
   *  while nothing plays. */
  heardS(): number | null;
  isPlaying(): boolean;
  pause(): void;
  /** Stops, and stands at `s`. */
  seek(s: number): void;
  /** Plays from the play head, or from the start when it is at the end, as
   *  soon as the takes are read; not if anything else was asked by then. */
  play(): void;
  /** Wakes the sound, and resolves when every take of the scene is read.
   *  Never rejects. */
  ready(): Promise<void>;
  /** Resolves when it is known what this take holds, at once when it is not
   *  held. Never rejects. */
  read(takeId: string): Promise<void>;
  /** Plays those who play along with a take that is about to begin at `headS`,
   *  from `leadS` before it and until something else is asked; before second 0
   *  they stand still and are silent. Gives the seconds until they are heard
   *  at `headS`; `null` when there is nobody. */
  runUp(headS: number, leadS: number): number | null;
  /** How the take that begins now, with the phone at `pose` and its figure on
   *  `stand`, is joined to the one it goes on from; `null` when it goes on
   *  from nothing, or that cannot be seen. */
  jointAt(pose: Pose, stand: FigureStand): Joint | null;
  /** Every frame. `surfaceY`: how high the person's own figure stands. */
  frame(frame: StageFrame, surfaceY: number): void;
}

/** So near the end is the end, seconds. */
const AT_END_S = 0.01;
/** Before the phone knew its place it hears from the middle of the stage. */
const NOWHERE: Pose = { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] };

/** Whether a take that nobody decided about began where `base` has put the
 *  figure: then it stays there, as it will once it is kept. */
const wasActedAt = (
  base: ActorBase | null,
  take: Parameters<typeof recordingOf>[0],
): boolean => {
  const first = base && recordingOf(take)(0);
  return first !== null && isActedAtBase(base!, first.feet);
};

export function createScenePlayer({
  context,
  setting,
  createFigure,
  state,
  read,
  log,
  onStatus,
}: PlayerOptions): ScenePlayer {
  const sound = createSceneSound(context, setting);
  const show = createStageShow(createFigure);
  const shelf = createTakeShelf({
    read,
    decode: (bytes) => context.decodeAudioData(bytes),
    log,
    onStatus(takeId, status) {
      const media = shelf.get(takeId);
      if (media === null) onStatus(takeId, status);
      else onStatus(takeId, status, withoutSilentEnd(media, media.recordedS));
    },
  });
  let ears = NOWHERE;
  /** Counts what was asked, so that a late play does not begin. */
  let asked = 0;

  const libraryOf = (actorId: string): string =>
    state().theater.document.scene.actors.find(
      (actor) => actor.actorId === actorId,
    )?.libraryId ?? "";

  /** A call or a locked screen may have stopped the sound. Not waited for:
   *  the browser may never answer. */
  const wake = (): void => void context.resume().catch(() => undefined);

  function pause(): void {
    asked += 1;
    sound.pause();
  }
  function seek(s: number): void {
    asked += 1;
    sound.seek(s);
    show.jump();
  }

  /** Those of `takes` that can be played. */
  const partsOf = (takes: readonly NewTake[]): VoicePart[] =>
    takes.flatMap(({ takeId, actorId, startS, lengthS }) => {
      const media = shelf.get(takeId);
      if (media === null) return [];
      const { buffer, gain, placedAt } = media;
      const isSeen = placedAt(0) !== null;
      // The way is looked up each time: the figure may be put elsewhere while
      // it speaks.
      const placeAt = (t: number) => {
        const path = pathsNow().get(actorId);
        const now = path?.at(startS + t, othersAt(startS + t));
        return voicePlace((isSeen && now?.placed) || null);
      };
      return [{ startS, lengthS, buffer, gain, placeAt }];
    });

  /** The takes of the scene and the one that waits, with the ones they go on
   *  from, which may be in the bin. */
  function neededTakes(): NewTake[] {
    const { scene, draft } = state().theater.document;
    const needed = [...keptTakes(scene), ...(draft === null ? [] : [draft])];
    // Grows as it is walked.
    for (const take of needed) {
      const older = actedAfter(scene, take);
      if (older && needed.every((one) => one.takeId !== older.takeId)) {
        needed.push(older);
      }
    }
    return needed;
  }
  const allRead = async (): Promise<void> => {
    const needed = neededTakes();
    await Promise.all(needed.map((take) => shelf.statusOf(take.takeId)));
  };

  async function play(): Promise<void> {
    asked += 1;
    const mine = asked;
    wake();
    await allRead();
    if (mine !== asked) return;
    const takes = playedTakes(state());
    const { draft } = state().theater.document;
    const endS = draft === null ? sceneLengthS(takes) : endOf(draft);
    const nowS = headS();
    const fromS = nowS < endS - AT_END_S ? nowS : (draft?.startS ?? 0);
    if (fromS !== nowS) show.jump();
    sound.play(partsOf(takes), fromS, endS, ears);
  }

  function runUp(headS: number, leadS: number): number | null {
    wake();
    const parts = partsOf(playedTakes(state()));
    if (parts.length === 0) return null;
    asked += 1;
    show.jump();
    const waitS = sound.play(parts, headS - leadS, Infinity, ears);
    return leadS + waitS;
  }

  const headS = (): number => Math.max(0, sound.timeS());

  /** Where an actor is at a second of the scene. */
  const othersAt =
    (sceneS: number): OtherAt =>
    (actorId, agoS) => {
      const path = paths.get(actorId);
      const then = path?.at(sceneS - agoS);
      if (!path || !then) return null;
      return { feet: then.placed.feet, sinceS: sceneS - agoS - path.fromS };
    };

  let paths: ReadonlyMap<string, ActorPath> = new Map();
  /** What `paths` were made of. */
  let madeOf: readonly unknown[] = [];

  const baseOf = (actorId: string): ActorBase | null =>
    state().theater.document.scene.actors.find(
      (actor) => actor.actorId === actorId,
    )?.base ?? null;

  /** `take` with its recording and the ones it goes on from, as far as they
   *  can be seen; `null` when it cannot itself. */
  function pathTakeOf(take: NewTake): PathTake | null {
    const media = shelf.get(take.takeId);
    if (media === null) return null;
    const { scene, draft } = state().theater.document;
    const before = actedAfter(scene, take);
    const older = before === undefined ? null : pathTakeOf(before);
    const isDraft = take.takeId === draft?.takeId;
    const known = { ...take, media, isDraft };
    if (older !== null && older.media.placedAt(0) !== null) {
      return { ...known, older };
    }
    const isThere = isDraft && wasActedAt(baseOf(take.actorId), known);
    return isThere ? { ...known, asActed: true } : known;
  }

  /** The take that the one that is counted down goes on from. */
  function goneOnFrom(): NewTake | undefined {
    const { document, session } = state().theater;
    return keptTakes(document.scene).find(
      (take) => take.takeId === session.continuesId,
    );
  }

  /** The way of each actor who is on now. Made anew only when a take came,
   *  went, was read or pinned, or after a step: finding out takes longer than
   *  a frame has. During the count also of the one who will go on. */
  function pathsNow(): typeof paths {
    const { document, session } = state().theater;
    const { scene } = document;
    const parts = [
      document,
      session,
      ...neededTakes().map((take) => shelf.get(take.takeId)),
    ];
    const isSame =
      parts.length === madeOf.length && parts.every((v, i) => v === madeOf[i]);
    if (isSame) return paths;
    const counted = session.state === "countdown" ? goneOnFrom() : undefined;
    const takes = [...playedTakes(state()), ...(counted ? [counted] : [])];
    paths = new Map(
      scene.actors.map(({ actorId, libraryId, base }) => [
        actorId,
        createActorPath(
          takes
            .filter((take) => take.actorId === actorId)
            .flatMap((take) => pathTakeOf(take) ?? []),
          characterOf(libraryId).size.headM,
          base,
        ),
      ]),
    );
    // Only now: what cannot be made is tried and told again.
    madeOf = parts;
    return paths;
  }

  /** The person's own figure, where it would stand if the take began now. */
  function yours(actorId: string, pose: Pose, surfaceY: number): ShownFigure {
    const libraryId = libraryOf(actorId);
    const { size } = characterOf(libraryId);
    const stand = { surfaceY, startPoint: startPoint(pose, size.sizeM) };
    const first = placeFigure(pose, size, stand)(pose);
    const base = baseOf(actorId);
    const { headS: startS } = state().theater.session;
    const now: PathTake = {
      ...{ takeId: "", startS, lengthS: 0, isDraft: true },
      media: {
        placedAt: () => first,
        mouthAt: () => "idle",
        quiet: [],
        recordedS: 0,
      },
    };
    const isThere = wasActedAt(base, now);
    const take = isThere ? { ...now, asActed: true as const } : now;
    const { placed } = createActorPath([take], size.headM, base).at(
      startS,
      othersAt(startS),
    )!;
    return { actorId, libraryId, placed, mouth: "idle", isYou: true };
  }

  function figures(pose: Pose | null, surfaceY: number): ShownFigure[] {
    const { session } = state().theater;
    const shown: ShownFigure[] = [];
    for (const [actorId, path] of pathsNow()) {
      // Whoever goes on stands there already.
      const isYou =
        session.state === "countdown" && actorId === session.actorId;
      const nowS = isYou ? session.headS : headS();
      const now = path.at(nowS, othersAt(nowS));
      if (now === null) continue;
      shown.push({
        actorId,
        libraryId: libraryOf(actorId),
        placed: now.placed,
        mouth: sound.isPlaying() && !isYou ? now.mouth : "idle",
        isYou,
      });
    }
    const isCount = session.state === "countdown";
    if (isCount && pose !== null && shown.every((one) => !one.isYou)) {
      shown.push(yours(session.actorId!, pose, surfaceY));
    }
    return shown;
  }

  return {
    object: show.object,
    enter() {
      wake();
      const { actors } = state().theater.document.scene;
      show.prepare(actors.filter((actor) => isOffered(actor.libraryId)));
    },
    leave() {
      pause();
      shelf.hold([]);
      void context.suspend().catch(() => undefined);
    },
    sync() {
      shelf.hold(
        neededTakes().map(({ takeId, actorId }) => ({
          takeId,
          libraryId: libraryOf(actorId),
        })),
      );
    },
    headS,
    heardS: () => (sound.isPlaying() ? sound.timeS() : null),
    isPlaying: () => sound.isPlaying(),
    pause,
    seek,
    play: () => void play(),
    async ready() {
      wake();
      await allRead();
    },
    read: async (takeId) => void (await shelf.statusOf(takeId)),
    runUp,
    jointAt(pose, stand) {
      const { actorId, headS: startS } = state().theater.session;
      const before = goneOnFrom();
      const older = before === undefined ? null : pathTakeOf(before);
      if (older === null) return null;
      const { size } = characterOf(libraryOf(actorId!));
      const first = placeFigure(pose, size, stand)(pose);
      return jointOf({ startS, media: { placedAt: () => first }, older });
    },
    frame({ dt, pose }, surfaceY) {
      ears = pose ?? ears;
      sound.hasEnded();
      sound.hear(ears);
      show.frame(figures(pose, surfaceY), dt, new Vector3(...ears.position));
    },
  };
}

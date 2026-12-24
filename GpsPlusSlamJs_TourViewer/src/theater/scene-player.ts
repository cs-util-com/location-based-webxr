/**
 * What is seen and heard of the scene in AR: its figures where the play head
 * is, from their first take to the end of the scene, their voices, and the person's own figure during the
 * count.
 *
 * Sidecar: `scene-player.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Vector3, type Object3D } from "three";
import { keptTakes, type NewTake } from "../theater-document";
import { createActorPath, type ActorPath } from "./actor-path";
import type { StageFrame } from "./ar-stage";
import { characterOf, isOffered } from "./characters";
import { placeFigure, startPoint } from "./figure-place";
import type { SoundSetting } from "./hearing";
import type { PageRootState, TakeStatus } from "./page-slice";
import { playedTakes } from "./page-view";
import { createSceneSound, type VoicePart } from "./scene-sound";
import type { OtherAt } from "./pins";
import { createStageShow, type ShownFigure } from "./stage-show";
import type { StoredTake } from "./take-files";
import { voicePlace } from "./take-media";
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
  readonly onStatus: (takeId: string, status: TakeStatus) => void;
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
  /** Plays those who play along with a take that is about to begin at `headS`,
   *  from `leadS` before it and until something else is asked; before second 0
   *  they stand still and are silent. Gives the seconds until they are heard
   *  at `headS`; `null` when there is nobody. */
  runUp(headS: number, leadS: number): number | null;
  /** Every frame. `surfaceY`: how high the person's own figure stands. */
  frame(frame: StageFrame, surfaceY: number): void;
}

/** So near the end is the end, seconds. */
const AT_END_S = 0.01;
/** Before the phone knew its place it hears from the middle of the stage. */
const NOWHERE: Pose = { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] };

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
    onStatus,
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

  async function play(): Promise<void> {
    asked += 1;
    const mine = asked;
    wake();
    const takes = playedTakes(state());
    await Promise.all(takes.map((take) => shelf.statusOf(take.takeId)));
    if (mine !== asked) return;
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

  /** The way of each actor who is on now. Made anew only when a take came,
   *  went, was read or pinned: finding out takes longer than a frame has. */
  function pathsNow(): typeof paths {
    const { scene, draft } = state().theater.document;
    const takes = playedTakes(state()).flatMap((take) => {
      const media = shelf.get(take.takeId);
      return media === null
        ? []
        : [{ ...take, take, media, isDraft: take === draft }];
    });
    const parts = [
      ...scene.actors,
      ...takes.flatMap(({ take, media, isDraft }) => [take, media, isDraft]),
    ];
    const isSame =
      parts.length === madeOf.length && parts.every((v, i) => v === madeOf[i]);
    if (isSame) return paths;
    paths = new Map(
      scene.actors.map(({ actorId, libraryId, base }) => [
        actorId,
        createActorPath(
          takes.filter((take) => take.actorId === actorId),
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
    const placed = placeFigure(pose, size, stand)(pose);
    return { actorId, libraryId, placed, mouth: "idle", isYou: true };
  }

  function figures(pose: Pose | null, surfaceY: number): ShownFigure[] {
    const { session } = state().theater;
    const shown: ShownFigure[] = [];
    for (const [actorId, path] of pathsNow()) {
      const now = path.at(headS(), othersAt(headS()));
      if (now === null) continue;
      shown.push({
        actorId,
        libraryId: libraryOf(actorId),
        placed: now.placed,
        mouth: sound.isPlaying() ? now.mouth : "idle",
        isYou: false,
      });
    }
    // Nobody of these is the actor of the take that is counted down.
    if (session.state === "countdown" && pose !== null) {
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
      const { scene, draft } = state().theater.document;
      const takes = [...keptTakes(scene), ...(draft === null ? [] : [draft])];
      shelf.hold(
        takes.map(({ takeId, actorId }) => ({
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
      const { scene } = state().theater.document;
      const takes = keptTakes(scene);
      await Promise.all(takes.map((take) => shelf.statusOf(take.takeId)));
    },
    runUp,
    frame({ dt, pose }, surfaceY) {
      ears = pose ?? ears;
      sound.hasEnded();
      sound.hear(ears);
      show.frame(figures(pose, surfaceY), dt, new Vector3(...ears.position));
    },
  };
}

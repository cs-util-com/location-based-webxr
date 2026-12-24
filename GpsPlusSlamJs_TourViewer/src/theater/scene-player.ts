/**
 * What is seen and heard of the scene in AR: the figures of its takes where
 * the play head is, their voices, and the person's own figure during the
 * count.
 *
 * Sidecar: `scene-player.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Vector3, type Object3D } from "three";
import { keptTakes, type NewTake } from "../theater-document";
import type { StageFrame } from "./ar-stage";
import { characterOf, isOffered } from "./characters";
import { placeFigure, startPoint } from "./figure-place";
import type { SoundSetting } from "./hearing";
import type { PageRootState, TakeStatus } from "./page-slice";
import { playedTakes } from "./page-view";
import { createSceneSound } from "./scene-sound";
import { createStageShow, type ShownFigure } from "./stage-show";
import type { StoredTake } from "./take-files";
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
  /** The second of the scene that is heard and seen. */
  headS(): number;
  isPlaying(): boolean;
  pause(): void;
  /** Stops, and stands at `s`. */
  seek(s: number): void;
  /** Plays from the play head, or from the start when it is at the end, as
   *  soon as the takes are read; not if anything else was asked by then. */
  play(): void;
  frame(frame: StageFrame): void;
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

  function pause(): void {
    asked += 1;
    sound.pause();
  }
  function seek(s: number): void {
    asked += 1;
    sound.seek(s);
    show.jump();
  }

  async function play(): Promise<void> {
    asked += 1;
    const mine = asked;
    // A call or a locked screen may have stopped it.
    void context.resume().catch(() => undefined);
    const takes = playedTakes(state());
    await Promise.all(takes.map((take) => shelf.statusOf(take.takeId)));
    if (mine !== asked) return;
    const { draft } = state().theater.document;
    const endS = draft === null ? sceneLengthS(takes) : endOf(draft);
    const headS = sound.timeS();
    const fromS = headS < endS - AT_END_S ? headS : (draft?.startS ?? 0);
    const parts = takes.flatMap(({ takeId, startS, lengthS }) => {
      const media = shelf.get(takeId);
      if (media === null) return [];
      const { buffer, gain, voiceAt: placeAt } = media;
      return [{ startS, lengthS, buffer, gain, placeAt }];
    });
    if (fromS !== headS) show.jump();
    sound.play(parts, fromS, endS, ears);
  }

  /** The figure of `take` at the play head; `null` while it is not on. */
  function shownIn(take: NewTake, isDraft: boolean): ShownFigure | null {
    const { takeId, actorId, startS, lengthS } = take;
    const t = sound.timeS() - startS;
    if (!isDraft && (t < 0 || t > lengthS)) return null;
    const media = shelf.get(takeId);
    const placed = media?.placedAt(Math.min(lengthS, Math.max(0, t)));
    if (!media || !placed) return null;
    const mouth = sound.isPlaying() ? media.mouthAt(t) : "idle";
    const libraryId = libraryOf(actorId);
    return { actorId, libraryId, placed, mouth, isYou: false };
  }

  /** The person's own figure, where it would stand if the take began now. */
  function yours(actorId: string, pose: Pose): ShownFigure {
    const libraryId = libraryOf(actorId);
    const { size } = characterOf(libraryId);
    const stand = { surfaceY: 0, startPoint: startPoint(pose, size.sizeM) };
    const placed = placeFigure(pose, size, stand)(pose);
    return { actorId, libraryId, placed, mouth: "idle", isYou: true };
  }

  function figures(pose: Pose | null): ShownFigure[] {
    const { document, session } = state().theater;
    if (session.state === "recording") return [];
    if (session.state === "countdown") {
      return pose === null ? [] : [yours(session.actorId!, pose)];
    }
    // Where one take of an actor ends and the next one begins both are on:
    // the later one counts.
    const shown = new Map<string, ShownFigure>();
    for (const take of playedTakes(state())) {
      const figure = shownIn(take, take === document.draft);
      if (figure !== null) shown.set(take.actorId, figure);
    }
    return [...shown.values()];
  }

  return {
    object: show.object,
    enter() {
      void context.resume().catch(() => undefined);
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
    headS: () => sound.timeS(),
    isPlaying: () => sound.isPlaying(),
    pause,
    seek,
    play: () => void play(),
    frame({ dt, pose }) {
      ears = pose ?? ears;
      sound.hasEnded();
      sound.hear(ears);
      show.frame(figures(pose), dt, new Vector3(...ears.position));
    },
  };
}

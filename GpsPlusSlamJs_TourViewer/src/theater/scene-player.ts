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
import { createSceneSound, type VoicePart } from "./scene-sound";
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
  /** Wakes the sound, and resolves when every take of the scene is read.
   *  Never rejects. */
  ready(): Promise<void>;
  /** Plays those who play along with a take that is about to begin, from
   *  `headS` on and until something else is asked. Gives the seconds until
   *  they are heard there; 0 when there is nobody. */
  cue(headS: number): number;
  /** Every frame. `surfaceY`: how high the person's own figure stands. */
  frame(frame: StageFrame, surfaceY: number): void;
}

/** No sound takes longer to come out, whatever the browser says, seconds. */
const LONGEST_DELAY_S = 1;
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
    takes.flatMap(({ takeId, startS, lengthS }) => {
      const media = shelf.get(takeId);
      if (media === null) return [];
      const { buffer, gain, voiceAt: placeAt } = media;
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
    const headS = sound.timeS();
    const fromS = headS < endS - AT_END_S ? headS : (draft?.startS ?? 0);
    if (fromS !== headS) show.jump();
    sound.play(partsOf(takes), fromS, endS, ears);
  }

  function cue(headS: number): number {
    wake();
    const parts = partsOf(playedTakes(state()));
    seek(headS);
    if (parts.length === 0) return 0;
    return Math.min(LONGEST_DELAY_S, sound.play(parts, headS, Infinity, ears));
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
  function yours(actorId: string, pose: Pose, surfaceY: number): ShownFigure {
    const libraryId = libraryOf(actorId);
    const { size } = characterOf(libraryId);
    const stand = { surfaceY, startPoint: startPoint(pose, size.sizeM) };
    const placed = placeFigure(pose, size, stand)(pose);
    return { actorId, libraryId, placed, mouth: "idle", isYou: true };
  }

  function figures(pose: Pose | null, surfaceY: number): ShownFigure[] {
    const { document, session } = state().theater;
    // Where one take of an actor ends and the next one begins both are on:
    // the later one counts.
    const shown = new Map<string, ShownFigure>();
    for (const take of playedTakes(state())) {
      const figure = shownIn(take, take === document.draft);
      if (figure !== null) shown.set(take.actorId, figure);
    }
    // Nobody of these is the actor of the take that is counted down.
    if (session.state === "countdown" && pose !== null) {
      const actorId = session.actorId!;
      shown.set(actorId, yours(actorId, pose, surfaceY));
    }
    return [...shown.values()];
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
    headS: () => sound.timeS(),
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
    cue,
    frame({ dt, pose }, surfaceY) {
      ears = pose ?? ears;
      sound.hasEnded();
      sound.hear(ears);
      show.frame(figures(pose, surfaceY), dt, new Vector3(...ears.position));
    },
  };
}

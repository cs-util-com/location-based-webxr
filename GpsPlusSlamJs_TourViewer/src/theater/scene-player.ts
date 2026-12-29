/**
 * What is seen and heard of the scene in AR: its figures where the play head
 * is, from their first take to the end of the scene, their voices, and the
 * person's own figure during the count, or for as long as it is led.
 *
 * Sidecar: `scene-player.ts.md`.
 */

import type { UnknownAction } from "@reduxjs/toolkit";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Vector3, type Object3D } from "three";
import {
  actedAfter,
  keptTakes,
  SAME_MOMENT_S,
  theaterDocumentReducer,
  type ActorBase,
  type Joint,
  type NewTake,
  type TheaterDocumentState,
} from "../theater-document";
import {
  createActorPath,
  type ActorPath,
  type Edit,
  type PathTake,
} from "./actor-path";
import type { StageFrame } from "./ar-stage";
import { sizeIn } from "./characters";
import { takeSecondAfter } from "./clip-time";
import {
  ledOf,
  placeFigure,
  startPoint,
  type FigureStand,
  type PlacedFigure,
} from "./figure-place";
import type { FigureSize } from "./head-body-map";
import type { SoundSetting } from "./hearing";
import { jointOf, recordingOf } from "./joint";
import { placedLed } from "./led-figure";
import type { LedFrame } from "./led-track";
import { createOwnLooks, type PictureSource } from "./own-looks";
import type { PageRootState, TakeStatus } from "./page-slice";
import { playedTakes } from "./page-view";
import {
  createSceneSound,
  type HeardVoice,
  type VoicePart,
} from "./scene-sound";
import { isActedAtBase, type OtherAt } from "./pins";
import { isMuted } from "./mutes";
import { pinAt, pinsOf } from "./pin-edit";
import { restAt } from "./rest-motion";
import { heardPieces } from "./rest-sound";
import { createPinGuides, type Guides } from "./pin-guides";
import type { StageColours } from "./stage-colours";
import { selectedOf, sheetOf } from "./pin-view";
import {
  createStageShow,
  type DrawnAs,
  type Ghost,
  type ShownFigure,
} from "./stage-show";
import { actorOf, movementOf, voiceOf } from "./actor-settings";
import type { FloorPoint } from "./stage-aim";
import type { StoredMovement, StoredTake } from "./take-files";
import { heardTakes } from "./script-acting";
import { cueOf, type Cue } from "./script-stage";
import { soundingAt } from "./script-turns";
import { voicesOf } from "./script-voices";
import type { SpeechBlocks } from "./speech-lanes";
import { voicePlace, type Recording } from "./take-media";
import { createTakeShelf } from "./take-shelf";
import type { TheaterDevice } from "./theater-device";
import { errorFields, type TheaterLog } from "./theater-log";
import { endOf, sceneLengthS } from "./timeline";
import { createVoiceCast } from "./voice-cast";
import type { VoiceSettings } from "./voice/voice-settings";
import type { VoiceWorkshop } from "./voice/voice-workshop";

interface PlayerOptions {
  readonly context: AudioContext;
  readonly setting: SoundSetting;
  readonly createFigure: TheaterDevice["createFigure"];
  /** The pictures of the figures that the play has of its own. */
  readonly pictures: Pick<PictureSource, "read" | "decode">;
  readonly colours: StageColours;
  readonly state: () => PageRootState;
  readonly read: (takeId: string) => Promise<StoredTake | null>;
  /** The same without the voice. */
  readonly readMovement: (takeId: string) => Promise<StoredMovement | null>;
  readonly log: Pick<TheaterLog, "add">;
  /** `recordedS` is how long its recording is, once that is known;
   *  `isWayShort`, only of a take that was led: some of the way on which its figure was led is missing. */
  readonly onStatus: (
    takeId: string,
    status: TakeStatus,
    recordedS?: number,
    isWayShort?: boolean,
  ) => void;
  /** The second of the recording that is made, asked for while somebody acts
   *  with the text. */
  readonly ranS?: () => number;
  /** Called only when somebody's voice is changed. */
  readonly openWorkshop: () => VoiceWorkshop;
  /** Whose voices are being made now. */
  readonly onMaking: (actorIds: readonly string[]) => void;
  /** This voice of an actor cannot be made: another one is heard. */
  readonly onVoiceFailed: (
    actorId: string,
    voice: VoiceSettings,
    error: unknown,
  ) => void;
}

export interface ScenePlayer {
  /** To be put on the stage. */
  readonly object: Object3D;
  /** Makes the figures and wakes the sound: AR begins. */
  enter(): void;
  /** Silent, and holds no take: AR is over. */
  leave(): void;
  /** Holds the takes the scene has now; while a place for the stage is looked
   *  for only their movement. */
  sync(): void;
  /** Between the places where the figures of the scene are first seen: what
   *  lies on the ring while a place for the stage is looked for. `reading`:
   *  not known yet. `nobody`: there is none to be seen. */
  castMiddle(): FloorPoint | "reading" | "nobody";
  /** The second of the scene that is seen. */
  headS(): number;
  /** The one that is heard, below 0 while a scene is about to begin; `null`
   *  while nothing plays. */
  heardS(): number | null;
  isPlaying(): boolean;
  pause(): void;
  /** Stands at `s` and stops; while a sheet is open and the scene plays, or
   *  is about to, it plays on from there. `isHeld`: a finger is still on its
   *  way, and it plays on only from where that is lifted. */
  seek(s: number, isHeld?: boolean): void;
  /** Plays from the play head, or from the start when it is at the end, as
   *  soon as the takes are read; not if anything else was asked by then. While
   *  the sheet of a character is open, only where its takes are, again and
   *  again. */
  play(): void;
  /** Plays from exactly `s` to the end of the scene, as soon as the takes are
   *  read, also while a take waits; with an open sheet up to the end of the
   *  next take of its character. */
  playAt(s: number): void;
  /** Stands still for a finger. Gives whether it played, or was about to. */
  hold(): boolean;
  /** Wakes the sound, and resolves when every take of the scene is read.
   *  Never rejects. */
  ready(): Promise<void>;
  /** Plays those who play along with a take that is about to begin at `headS`,
   *  from `leadS` before it and until something else is asked; before second 0
   *  they stand still and are silent. Gives the seconds until they are heard
   *  at `headS`; `null` when there is nobody. */
  runUp(headS: number, leadS: number): number | null;
  /** How the take that begins now, with the phone at `pose` and its figure on
   *  `stand`, is joined to the one it goes on from; `null` when it goes on
   *  from nothing, or that cannot be seen. `led`: its figure, when that is
   *  led. */
  jointAt(pose: Pose, stand: FigureStand, led?: LedFrame | null): Joint | null;
  /** What a change to the figure of `actorId` at the play head would change;
   *  `null` while it is not on. */
  editAt(actorId: string): Edit | null;
  /** Shows the scene as `change` to its document would make it; `null`: as it
   *  is. */
  preview(change: UnknownAction | null): void;
  /** A voice of `actorId` that could not be made is tried again. */
  makeVoiceAgain(actorId: string): void;
  /** How the figure of `actorId` stands at the play head, with what is tried
   *  on it; `null` while it is not on. `shown` may be a frame older. */
  standsAt(actorId: string): PlacedFigure | null;
  /** How loud the recorded voice of a take is at each second of it, 0 to 1;
   *  `null` before it is read, and for one that cannot be played. */
  loudnessOf(takeId: string): ((t: number) => number) | null;
  /** What is said in the takes of the scene and in the one that waits; `null`
   *  before one is read, and for one that cannot be played. */
  speeches(): SpeechBlocks;
  /** Those who were seen in the last frame. */
  shown(): readonly ShownFigure[];
  /** The phone, as it was seen last. */
  viewer(): Pose;
  /** Every frame. `surfaceY`: how high the person's own figure stands. `led`:
   *  that figure while it is led; it is seen right there. */
  frame(frame: StageFrame, surfaceY: number, led?: LedFrame | null): void;
}

/** So near the end is the end, seconds. */
const AT_END_S = 0.01;
/** Which voices are needed next is asked anew after so much of the scene,
 *  seconds. */
const CAST_STEP_S = 0.25;
type Way = Guides["way"];
/** How often a way is looked at to be drawn, seconds. */
const WAY_STEP_S = 0.2;
/** While a figure is dragged no oftener than this many times. */
const MOST_LOOKS = 300;
/** A way that is off by less is the one that was acted, metres. */
const SAME_M = 0.02;
/** Pale figures at the pins nearest to the play head. */
const MOST_GHOSTS = 6;
/** Before the phone knew its place it hears from the middle of the stage. */
const NOWHERE: Pose = { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] };

const isSame = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/** All that the way through `take` hangs on. */
const partsOfTake = (take: PathTake): readonly unknown[] => {
  const own = [
    ...[take.takeId, take.startS, take.lengthS, take.fromS, take.pauses],
    ...[take.leftAtS, take.pins, take.joint, take.asActed],
    ...[take.media, take.isDraft],
  ];
  return take.older ? [...own, ...partsOfTake(take.older)] : own;
};

/** Whether a take that nobody decided about began where `base` has put the
 *  figure: then it stays there, as it will once it is kept. */
const wasActedAt = (
  base: ActorBase | null,
  take: Parameters<typeof recordingOf>[0],
): boolean => {
  const first = base && recordingOf(take)(take.fromS ?? 0);
  if (first === null) return false;
  // By what it stands on: one that is led may hang in the air.
  const [x, , z] = first.feet;
  return isActedAtBase(base!, [x, ledOf(first).groundY, z]);
};

export function createScenePlayer({
  context,
  setting,
  createFigure,
  pictures,
  colours,
  state,
  read,
  readMovement,
  log,
  onStatus,
  ranS = () => 0,
  openWorkshop,
  onMaking,
  onVoiceFailed,
}: PlayerOptions): ScenePlayer {
  const sound = createSceneSound(context, setting);
  const show = createStageShow((libraryId, own) => {
    try {
      return createFigure(libraryId, own);
    } catch (e) {
      if (own?.instead === undefined) throw e;
      log.add("error", errorFields(`figure ${libraryId}`, e));
      return createFigure(libraryId, own.instead);
    }
  }, colours);
  const guides = createPinGuides(colours);
  show.object.add(guides.object);
  const shelf = createTakeShelf({
    read,
    decode: (bytes) => context.decodeAudioData(bytes),
    log,
    onStatus(takeId, status) {
      if (status !== "reading") letGo(takeId);
      const media = shelf.get(takeId);
      if (media === null) onStatus(takeId, status);
      else if (media.isWayShort === undefined) {
        onStatus(takeId, status, media.recordedS);
      } else onStatus(takeId, status, media.recordedS, media.isWayShort);
    },
  });
  /** The movement of takes whose voice is not read yet: for the ghosts, and
   *  for the figures until the shelf has them. */
  const moves = createTakeShelf({
    async read(takeId) {
      const stored = await readMovement(takeId);
      const none = { isWhole: true, voiceChunks: 1, poseChunks: 0 };
      return stored && { ...none, ...stored, voice: new Blob() };
    },
    decode: () => Promise.reject(new Error("there is no voice to it")),
    // What cannot be read is told when the whole take is read.
    log: { add: () => undefined },
    onStatus: (takeId, status) => {
      if (status === "reading") beingRead.add(takeId);
      else beingRead.delete(takeId);
    },
  });
  const beingRead = new Set<string>();
  let moving: readonly string[] = [];
  function holdMoves(takeIds: readonly string[]): void {
    moving = takeIds;
    moves.hold(takeIds);
    const ids = new Set(takeIds);
    for (const id of beingRead) if (!ids.has(id)) beingRead.delete(id);
  }
  const letGo = (takeId: string): void =>
    holdMoves(moving.filter((one) => one !== takeId));
  /** A take as far as it is seen. */
  const mediaOf = (takeId: string): Recording | null =>
    shelf.get(takeId) ?? moves.get(takeId);
  const cast = createVoiceCast({
    open: openWorkshop,
    createBuffer: (length, rate) => context.createBuffer(1, length, rate),
    onMaking,
    onFailed: onVoiceFailed,
  });
  /** What the voices were asked for with. */
  let castFor: readonly unknown[] = [];
  /** Asks for the voices of the scene: those of the open sheet first, then
   *  what is heard next. */
  function askForVoices(): void {
    const { scene, draft } = state().theater.document;
    const { voiceWay: way } = state().page;
    const sheetId = sheetOf(state());
    const nowS = headS();
    const takes = [...keptTakes(scene), ...(draft === null ? [] : [draft])];
    const media = takes.map((take) => shelf.get(take.takeId));
    const step = Math.floor(nowS / CAST_STEP_S);
    const asking = [scene, draft, way, sheetId, step, ...media];
    if (isSame(asking, castFor)) return;
    castFor = asking;
    const isLater = (take: NewTake): number =>
      (take.actorId === sheetId ? 0 : 2) + (endOf(take) > nowS ? 0 : 1);
    const roles = [...takes]
      .sort((a, b) => isLater(a) - isLater(b) || a.startS - b.startS)
      .flatMap(({ takeId, actorId }) => {
        const recording = shelf.get(takeId)?.buffer ?? null;
        const settings = voiceOf(actorOf(scene, actorId));
        const voice = way === "B" ? settings : { ...settings, way };
        return recording === null
          ? []
          : [{ takeId, actorId, recording, voice }];
      });
    cast.want(roles, sheetId);
  }
  /** What is heard of a take: its changed voice once that is made. */
  function heardOf(
    { takeId, actorId }: NewTake,
    recorded: HeardVoice,
  ): HeardVoice {
    const { page } = state();
    const isOwn = page.isOwnVoice && page.selectedId === actorId;
    return (isOwn ? null : cast.voiceOf(takeId)) ?? recorded;
  }

  /** A change that is only looked at, and the document with it. */
  let tried: UnknownAction | null = null;
  let trial: { readonly of: object; readonly by: object } | null = null;
  let withTrial: TheaterDocumentState | null = null;
  /** What is shown: the state, with the change that is tried. */
  function seen(): PageRootState {
    const s = state();
    if (tried === null) return s;
    const { document } = s.theater;
    // The same document each time: the ways are made anew for another one.
    if (trial?.of !== document || trial.by !== tried) {
      trial = { of: document, by: tried };
      withTrial = theaterDocumentReducer(document, tried);
    }
    return { ...s, theater: { ...s.theater, document: withTrial! } };
  }

  let ears = NOWHERE;
  /** Counts what was asked, so that a late play does not begin. */
  let asked = 0;
  /** Asked to play, and the takes are not read yet. */
  let isWaiting = false;
  /** What it did when the finger that moves the head came down; `null` when
   *  it stood. */
  let heldFrom: "playing" | "waiting" | null = null;

  /** AR runs, or is about to. */
  let isIn = false;
  /** Counts the pictures that were read. */
  let looked = 0;
  const looks = createOwnLooks({
    ...pictures,
    log,
    onRead() {
      looked += 1;
      prepare();
    },
    // The frames that a figure takes to be made would be missing in the
    // movement. `sync` follows every step.
    isBusy: () => state().theater.session.state === "recording",
  });
  type Actor = TheaterDocumentState["scene"]["actors"][number];
  function drawnAs(actor: Actor): DrawnAs {
    const own = looks.of(seen().theater.document.scene.figures, actor);
    return { libraryId: actor.libraryId, ...(own && { own }) };
  }
  /** Makes the figures before they are seen. */
  function prepare(): void {
    if (!isIn) return;
    const { scene } = seen().theater.document;
    looks.hold(scene);
    show.prepare(
      scene.actors.map((actor) => ({
        ...drawnAs(actor),
        actorId: actor.actorId,
      })),
    );
  }

  const actorNamed = (actorId: string): Actor =>
    seen().theater.document.scene.actors.find(
      (actor) => actor.actorId === actorId,
    ) ?? { actorId, libraryId: "", name: "" };
  /** How large the figure of an actor is. */
  const sizeOf = ({ libraryId }: Pick<Actor, "libraryId">): FigureSize =>
    sizeIn(seen().theater.document.scene.figures, libraryId);

  /** A call or a locked screen may have stopped the sound. Not waited for:
   *  the browser may never answer. */
  const wake = (): void => void context.resume().catch(() => undefined);

  /** What was asked before does not begin any more. */
  function ask(): number {
    isWaiting = false;
    heldFrom = null;
    asked += 1;
    return asked;
  }
  function pause(): void {
    ask();
    sound.pause();
  }
  function seek(s: number, isHeld = false): void {
    const isOn = sound.isPlaying() ? "playing" : heldFrom;
    const was = isWaiting ? "waiting" : isOn;
    const playsOn = sheetOf(seen()) === null ? null : was;
    ask();
    sound.seek(s);
    show.jump();
    // Each start takes a moment to be heard: one for every step of a finger
    // would be silent, and work for nothing.
    if (isHeld) heldFrom = playsOn;
    else if (playsOn === "playing") {
      wake();
      playFrom(s);
    } else if (playsOn === "waiting") void play(false);
  }
  /** Whether nothing is heard of `take`. One that waits for its decision is
   *  heard: nobody can decide about it else. */
  const isSilent = ({ takeId, actorId }: NewTake): boolean =>
    state().theater.document.draft?.takeId !== takeId &&
    isMuted(state(), actorId);

  /** Those of `takes` that can be played. */
  const partsOf = (takes: readonly NewTake[]): VoicePart[] =>
    takes.flatMap((take) => {
      const { takeId, actorId, startS, lengthS } = take;
      const media = shelf.get(takeId);
      if (media === null) return [];
      const { speeches, recordedS, isPlaced } = media;
      // The way is looked up each time: the figure may be put elsewhere while
      // it speaks.
      const placeAt = (sceneS: number) => {
        const path = pathsNow().get(actorId);
        const now = path?.at(sceneS, othersAt(sceneS));
        return voicePlace((isPlaced && now?.placed) || null);
      };
      return [
        {
          ...{ startS, lengthS },
          pieces: heardPieces(take, lengthS, speeches, recordedS),
          voice: () => heardOf(take, media),
          isMuted: () => isSilent(take),
          placeAt: (t: number) => placeAt(startS + t),
        },
      ];
    });

  /** The takes of the scene and the one that waits, with the ones they go on
   *  from, which may be in the bin. */
  function neededTakes(isKept = false): NewTake[] {
    const { scene, draft } = seen().theater.document;
    const waits = draft === null || isKept ? [] : [draft];
    const needed = [...keptTakes(scene), ...waits];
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

  /** `isWhole`: up to the end of the scene, also while a take waits. */
  async function play(isSkipped = true, isWhole = false): Promise<void> {
    const mine = ask();
    isWaiting = true;
    wake();
    await allRead();
    if (mine !== asked) return;
    isWaiting = false;
    playFrom(headS(), isSkipped, isWhole);
  }

  /** Plays from `nowS`, or from the start when that is at the end. With an
   *  open sheet up to the end of the next take of its character, after which
   *  `frame` asks for the one that follows: `isSkipped` leaves out what lies
   *  between them. */
  function playFrom(nowS: number, isSkipped = false, isWhole = false): void {
    const takes = playedTakes(seen());
    const draft = isWhole ? null : seen().theater.document.draft;
    const sheetId = sheetOf(seen());
    const own = takes
      .filter((take) => take.actorId === sheetId)
      .sort((a, b) => a.startS - b.startS);
    const isBefore = (s: number): boolean => nowS < s - AT_END_S;
    const next = own.find((take) => isBefore(endOf(take)));
    let endS = draft === null ? sceneLengthS(takes) : endOf(draft);
    let fromS = isBefore(endS) ? nowS : (draft?.startS ?? 0);
    if (next !== undefined) {
      endS = endOf(next);
      if (isSkipped) fromS = Math.max(nowS, next.startS);
    } else if (own[0] !== undefined && (isSkipped || !isBefore(endS))) {
      endS = endOf(own[0]);
      fromS = own[0].startS;
    }
    if (fromS !== nowS) show.jump();
    sound.play(partsOf(takes), fromS, endS, ears);
  }

  function runUp(headS: number, leadS: number): number | null {
    wake();
    // With the text the others wait for the first line.
    if (actingOf() !== null) return null;
    const parts = partsOf(playedTakes(seen()));
    if (parts.length === 0) return null;
    ask();
    show.jump();
    const waitS = sound.play(parts, headS - leadS, Infinity, ears);
    return leadS + waitS;
  }

  const headS = (): number => Math.max(0, sound.timeS());

  /** While somebody acts with the text: how far that is, and who says what. */
  function actingOf() {
    const { document, session } = seen().theater;
    const { script, actorId } = session;
    if (script === undefined || actorId === null) return null;
    const { scene } = document;
    if (heardBy?.scene !== scene || heardBy.actorId !== actorId) {
      const voices = voicesOf(heardTakes(scene, actorId));
      heardBy = { scene, actorId, voices };
    }
    const now = session.state === "recording" ? ranS() : 0;
    return { run: script, voices: heardBy.voices, now, scene };
  }
  let heardBy: {
    readonly scene: PageRootState["theater"]["document"]["scene"];
    readonly actorId: string;
    readonly voices: ReturnType<typeof voicesOf<NewTake>>;
  } | null = null;

  /** Where the figure of `actorId` is while somebody acts with the text. */
  function cueNow(actorId: string): Cue | null {
    const acting = actingOf();
    if (acting === null) return null;
    const { run, voices, now, scene } = acting;
    const takes = keptTakes(scene).filter((take) => take.actorId === actorId);
    return cueOf(run, voices, { actorId, takes }, now);
  }
  /** The second of the scene at which each actor is seen now. */
  const secondOf = (actorId: string): number =>
    cueNow(actorId)?.sceneS ?? headS();

  /** The voice that was given to the sound last, and when it is over. */
  let voiced: { readonly which: string; readonly untilS: number } | null = null;
  /** The voice of a line begins when the text comes to it, and nothing else is
   *  heard. One that has begun runs to its end. */
  function speakLines(): void {
    const acting = actingOf();
    if (acting === null) {
      if (voiced !== null) sound.pause();
      voiced = null;
      return;
    }
    const { run, voices, now } = acting;
    const on = soundingAt(run, now);
    const which = on && `${on.index} ${on.beganS}`;
    if (which === (voiced?.which ?? null)) return;
    const wasCutOff = voiced !== null && now < voiced.untilS;
    voiced = null;
    const voice = on && voices.get(run.lines[on.index]!.id);
    const parts = voice ? partsOf([voice.take]) : [];
    if (!on || !which || !voice || parts.length === 0) {
      // It comes out of the speaker a moment later than it was asked for: at
      // its end it is left to end by itself.
      if (wasCutOff) sound.pause();
      return;
    }
    voiced = { which, untilS: on.beganS + voice.lengthS };
    const endS = voice.atS + voice.lengthS;
    const fromS = Math.min(endS, voice.atS + now - on.beganS);
    sound.play(parts, fromS, endS, ears);
  }

  /** Where an actor is at a second of the scene. */
  const othersAt =
    (sceneS: number, of?: ReadonlyMap<string, ActorPath>): OtherAt =>
    (actorId, agoS) => {
      const path = (of ?? paths).get(actorId);
      const then = path?.at(sceneS - agoS);
      if (!path || !then) return null;
      return { feet: then.placed.feet, sinceS: sceneS - agoS - path.fromS };
    };

  /** The same while each of them is at another second. */
  const othersNow: OtherAt = (actorId, agoS) =>
    othersAt(secondOf(actorId))(actorId, agoS);

  let paths: ReadonlyMap<string, ActorPath> = new Map();
  /** What `paths` were made of. */
  let madeOf: readonly unknown[] = [];
  /** The same for the one of each actor. */
  let partsOfEach: ReadonlyMap<string, readonly unknown[]> = new Map();

  const baseOf = (actorId: string): ActorBase | null =>
    seen().theater.document.scene.actors.find(
      (actor) => actor.actorId === actorId,
    )?.base ?? null;

  /** `take` with its recording and the ones it goes on from, as far as they
   *  can be seen; `null` when it cannot itself. The movement is corrected as
   *  its actor has it, unless `isRaw`. */
  function pathTakeOf(take: NewTake, isRaw = false): PathTake | null {
    const recording = mediaOf(take.takeId);
    if (recording === null) return null;
    const { scene, draft } = seen().theater.document;
    const recorded = recording.playedBy(sizeOf(actorNamed(take.actorId)));
    const media = isRaw
      ? recorded
      : recorded.correctedBy(movementOf(actorOf(scene, take.actorId)));
    const before = actedAfter(scene, take);
    const older = before === undefined ? null : pathTakeOf(before, isRaw);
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
    const { document, session } = seen().theater;
    return keptTakes(document.scene).find(
      (take) => take.takeId === session.continuesId,
    );
  }

  /** The way of each actor who is on now. Made anew only when a take came,
   *  went, was read or pinned, or after a step: finding out takes longer than
   *  a frame has. A hand drags one figure, and the ways of the others stay:
   *  whom they look at is asked for each time. During the count also of the
   *  one who will go on. */
  function pathsNow(): typeof paths {
    const { document, session } = seen().theater;
    const { scene } = document;
    const parts = [
      document,
      session,
      ...neededTakes().map((take) => mediaOf(take.takeId)),
    ];
    if (isSame(parts, madeOf)) return paths;
    const counted = session.state === "countdown" ? goneOnFrom() : undefined;
    const takes = [...playedTakes(seen()), ...(counted ? [counted] : [])];
    const next = new Map<string, ActorPath>();
    const each = new Map<string, readonly unknown[]>();
    for (const actor of scene.actors) {
      const { actorId, base } = actor;
      const own = takes
        .filter((take) => take.actorId === actorId)
        .flatMap((take) => pathTakeOf(take) ?? []);
      const { headM } = sizeOf(actor);
      const of = [headM, base, ...own.flatMap(partsOfTake)];
      const known = isSame(of, partsOfEach.get(actorId) ?? [])
        ? paths.get(actorId)
        : undefined;
      next.set(actorId, known ?? createActorPath(own, headM, base));
      each.set(actorId, of);
    }
    [paths, partsOfEach] = [next, each];
    // Only now: what cannot be made is tried and told again.
    madeOf = parts;
    return paths;
  }

  let firstSeen = {
    of: [] as readonly unknown[],
    all: [] as readonly Ghost[],
    middle: "nobody" as FloorPoint | "nobody",
  };
  /** The figures of the kept takes, each as it is first seen in the scene. */
  function ghostsNow(): typeof firstSeen {
    const { scene } = seen().theater.document;
    const needed = neededTakes(true).map((take) => mediaOf(take.takeId));
    const of = [scene, looked, ...needed];
    if (isSame(of, firstSeen.of)) return firstSeen;
    const ways = new Map<string, ActorPath>();
    for (const actor of scene.actors) {
      const { actorId, base } = actor;
      const own = keptTakes(scene)
        .filter((take) => take.actorId === actorId)
        .flatMap((take) => pathTakeOf(take) ?? []);
      ways.set(actorId, createActorPath(own, sizeOf(actor).headM, base));
    }
    const all = scene.actors.flatMap((actor): Ghost[] => {
      const { actorId } = actor;
      const way = ways.get(actorId)!;
      const first = Number.isFinite(way.fromS)
        ? way.at(way.fromS, othersAt(way.fromS, ways), true)
        : null;
      return first === null
        ? []
        : [{ ...drawnAs(actor), actorId, placed: first.placed }];
    });
    const mean = (axis: 0 | 2): number =>
      all.reduce((sum, { placed }) => sum + placed.feet[axis], 0) / all.length;
    const middle =
      all.length === 0 ? ("nobody" as const) : ([mean(0), mean(2)] as const);
    firstSeen = { of, all, middle };
    return firstSeen;
  }
  const isPlacing = (): boolean => state().theater.session.state === "placing";

  /** The person's own figure, where it would stand if the take began now. */
  function yours(actorId: string, pose: Pose, surfaceY: number): ShownFigure {
    const actor = actorNamed(actorId);
    const size = sizeOf(actor);
    const stand = { surfaceY, startPoint: startPoint(pose, size.sizeM) };
    const first = placeFigure(pose, size, stand)(pose);
    const base = baseOf(actorId);
    const { headS: startS } = seen().theater.session;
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
    return { ...drawnAs(actor), actorId, placed, mouth: "idle", isYou: true };
  }

  function figures(
    pose: Pose | null,
    surfaceY: number,
    led: LedFrame | null,
  ): ShownFigure[] {
    const { session } = seen().theater;
    const isCount = session.state === "countdown";
    const shown: ShownFigure[] = [];
    if (led !== null) {
      // Where it really is, wherever the take will put it.
      const actor = actorNamed(session.actorId!);
      const placed = placedLed(led, sizeOf(actor).headM);
      const { actorId } = actor;
      const own = { actorId, placed, mouth: "idle", isYou: isCount } as const;
      shown.push({ ...drawnAs(actor), ...own });
    }
    for (const [actorId, path] of pathsNow()) {
      if (led !== null && actorId === session.actorId) continue;
      // Whoever goes on stands there already.
      const isYou = isCount && actorId === session.actorId;
      const cue = isYou ? null : cueNow(actorId);
      const nowS = isYou ? session.headS : (cue?.sceneS ?? headS());
      const isStill = cue?.isStill ?? !sound.isPlaying();
      const now = path.at(nowS, cue ? othersNow : othersAt(nowS), isStill);
      if (now === null) continue;
      const speaks = cue?.isSpeaking ?? (!isStill && !isYou);
      shown.push({
        ...drawnAs(actorNamed(actorId)),
        actorId,
        placed: now.placed,
        mouth: speaks ? now.mouth : "idle",
        ...(speaks && now.talk && { talk: now.talk }),
        isYou,
      });
    }
    if (isCount && pose !== null && shown.every((one) => !one.isYou)) {
      shown.push(yours(session.actorId!, pose, surfaceY));
    }
    return shown;
  }

  /** The way of the take that is on, and as it was acted. Neither changes
   *  from frame to frame, and the second one not even while a figure is
   *  dragged: the same arrays are not drawn anew. */
  let ways = {
    ...{ of: [] as unknown[], way: [] as Way, acted: [] as Way },
    ...{ times: [] as number[], recorded: [] as Way },
    /** What `recorded` was looked up in, and how that plays. */
    from: [] as readonly unknown[],
  };
  function waysOf(
    actorId: string,
    path: ActorPath,
  ): Pick<Guides, "way" | "acted"> {
    const nowS = headS();
    const take = keptTakes(seen().theater.document.scene)
      .filter((one) => one.actorId === actorId && one.startS <= nowS)
      .sort((a, b) => b.startS - a.startS)[0];
    const of = [path, take?.takeId];
    if (of.every((v, i) => v === ways.of[i])) return ways;
    const recording = take && pathTakeOf(take);
    if (!recording) {
      ways = { ...ways, way: [], acted: [], of };
      return ways;
    }
    const { startS, lengthS, media, fromS, pauses } = recording;
    const from = [media, fromS, pauses];
    const leastS = tried === null ? 0 : lengthS / MOST_LOOKS;
    const stepS = Math.max(WAY_STEP_S, leastS);
    const steps = Math.ceil(lengthS / stepS);
    let { times, recorded } = ways;
    const isKnown =
      isSame(from, ways.from) &&
      times.at(-1) === lengthS &&
      times.length === steps + 1;
    if (!isKnown) {
      times = Array.from({ length: steps + 1 }, (_, i) =>
        Math.min(lengthS, i * stepS),
      );
      const at = recordingOf(recording);
      recorded = times.flatMap((t) => {
        const placed = at(takeSecondAfter(recording, t));
        return placed === null ? [] : [placed.feet];
      });
    }
    // The phone never knew its place: the figure stands where the take before
    // left it, and there is no way to draw.
    if (recorded.length < times.length) {
      ways = { of, way: [], acted: [], times, recorded, from };
      return ways;
    }
    const way = times.flatMap((t) => {
      const now = path.at(startS + t);
      return now === null ? [] : [now.placed.feet];
    });
    const isMoved = way.some((feet, i) => {
      // In a long rest it sways where it stands.
      if (restAt(pauses, takeSecondAfter(recording, times[i]!))) return false;
      return feet.some((v, axis) => Math.abs(v - recorded[i]![axis]!) > SAME_M);
    });
    const acted = isMoved ? recorded : [];
    ways = { of, way, acted, times, recorded, from };
    return ways;
  }

  /** What is drawn around the figure at hand while nothing plays. */
  function guide(figuresNow: readonly ShownFigure[], viewer: Vector3): void {
    const s = seen();
    const actorId = sound.isPlaying() ? null : selectedOf(s);
    const path = pathsNow().get(actorId ?? "");
    if (actorId === null || path === undefined) {
      guides.show(null);
      show.haunt([], viewer);
      return;
    }
    const { scene } = s.theater.document;
    const nowS = headS();
    const { pinAsk, hasSheet } = s.page;
    const isAsked = pinAsk === "look";
    const rings = figuresNow.map(({ actorId: of, placed, ...as }) => ({
      ...{ of, feet: placed.feet },
      tallM: sizeOf(as).sizeM * (placed.size ?? 1),
    }));
    // Else the controls lie there.
    const hasRing = pinAsk !== null || hasSheet;
    const own = hasRing ? rings.find(({ of }) => of === actorId) : undefined;
    const isPin = pinAt(scene, actorId, nowS) !== null;
    guides.show({
      selected: own === undefined ? null : { ...own, isPin },
      asked: isAsked ? rings.filter(({ of }) => of !== actorId) : [],
      ...waysOf(actorId, path),
    });
    const ghosts = pinsOf(scene, actorId)
      .map(({ sceneS }) => sceneS)
      .filter((sceneS) => Math.abs(sceneS - nowS) >= SAME_MOMENT_S)
      .sort((a, b) => Math.abs(a - nowS) - Math.abs(b - nowS))
      .slice(0, MOST_GHOSTS)
      .flatMap((sceneS): Ghost[] => {
        const then = path.at(sceneS, othersAt(sceneS), true);
        if (then === null) return [];
        const { placed } = then;
        return [{ ...drawnAs(actorNamed(actorId)), actorId, placed }];
      });
    show.haunt(ghosts, viewer);
  }

  let last: readonly ShownFigure[] = [];

  return {
    object: show.object,
    enter() {
      wake();
      isIn = true;
      prepare();
    },
    leave() {
      pause();
      isIn = false;
      // The next scene can have others.
      looks.hold({ actors: [] });
      show.prepare([]);
      holdMoves([]);
      shelf.hold([]);
      cast.clear();
      castFor = [];
      void context.suspend().catch(() => undefined);
    },
    sync() {
      prepare();
      const needed = neededTakes().map((take) => take.takeId);
      // A voice takes seconds to be read, and its frames: not while somebody
      // aims.
      if (isPlacing()) {
        holdMoves(needed.filter((takeId) => shelf.get(takeId) === null));
      } else {
        shelf.hold(needed);
      }
    },
    castMiddle() {
      const isRead = neededTakes(true).every(
        ({ takeId }) => shelf.get(takeId) !== null || !beingRead.has(takeId),
      );
      return isRead ? ghostsNow().middle : "reading";
    },
    editAt(actorId) {
      const nowS = headS();
      return pathsNow().get(actorId)?.editAt(nowS, othersAt(nowS)) ?? null;
    },
    standsAt(actorId) {
      const nowS = headS();
      const path = pathsNow().get(actorId);
      return path?.at(nowS, othersAt(nowS), true)?.placed ?? null;
    },
    preview: (change) => void (tried = change),
    makeVoiceAgain(actorId) {
      cast.tryAgain(actorId);
      castFor = [];
    },
    loudnessOf: (takeId) => shelf.get(takeId)?.loudnessAt ?? null,
    speeches: () =>
      Object.fromEntries(
        neededTakes().map(({ takeId }) => [
          takeId,
          shelf.get(takeId)?.speeches ?? null,
        ]),
      ),
    shown: () => last,
    viewer: () => ears,
    headS,
    heardS: () => (sound.isPlaying() ? sound.timeS() : null),
    isPlaying: () => sound.isPlaying(),
    pause,
    seek,
    play: () => void play(),
    playAt(s) {
      ask();
      sound.seek(s);
      show.jump();
      // Behind the end there is nothing to hear; the play button begins again.
      if (s >= sceneLengthS(playedTakes(seen())) - AT_END_S) sound.pause();
      else void play(false, true);
    },
    hold() {
      const wasOn = isWaiting || sound.isPlaying();
      pause();
      return wasOn;
    },
    async ready() {
      wake();
      await allRead();
    },
    runUp,
    jointAt(pose, stand, led = null) {
      const { actorId, headS: startS } = seen().theater.session;
      const before = goneOnFrom();
      // It is kept for good: from what was recorded, not from how smooth that
      // is shown today.
      const older = before === undefined ? null : pathTakeOf(before, true);
      if (older === null) return null;
      const size = sizeOf(actorNamed(actorId!));
      const first = led
        ? placedLed(led, size.headM)
        : placeFigure(pose, size, stand)(pose);
      return jointOf({ startS, media: { placedAt: () => first }, older });
    },
    frame({ dt, pose, aimed }, surfaceY, led = null) {
      const isAimed = isPlacing();
      show.showEdge(!isAimed);
      if (isAimed) {
        // Nobody is on the stage, which is only looked for.
        last = [];
        const from = new Vector3(...(aimed ?? NOWHERE).position);
        show.frame(last, dt, from);
        guides.show(null);
        show.haunt(aimed === null ? [] : ghostsNow().all, from);
        return;
      }
      ears = pose ?? ears;
      askForVoices();
      if (sound.hasEnded() && sheetOf(state()) !== null) void play();
      speakLines();
      sound.hear(ears);
      const viewer = new Vector3(...ears.position);
      last = figures(pose, surfaceY, led);
      const frontId = sound.isPlaying() ? null : selectedOf(seen());
      show.frame(last, dt, viewer, frontId);
      guide(last, viewer);
    },
  };
}

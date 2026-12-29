/**
 * The theater page without its looks: every step of the flow and what
 * follows from it, on the phone, on the disk and in AR.
 *
 * Sidecar: `theater-director.ts.md`.
 */

import { configureStore } from "@reduxjs/toolkit";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { keptTakes, theaterDocumentActions } from "../theater-document";
import type { ArStage, StageFrame } from "./ar-stage";
import { sizeIn } from "./characters";
import { createFigureHand, type FigureHand } from "./figure-hand";
import { createFigureLead, overHand } from "./figure-lead";
import { isCarried, startPoint } from "./figure-place";
import type { FigureSize } from "./head-body-map";
import { readLook } from "./own-looks";
import type { PictureOf } from "./scene-picture";
import { createCastEditor, type CastEditor } from "./cast-editor";
import { castReducer, type CastRootState } from "./cast-slice";
import { soundSettingOf } from "./hearing";
import { ownOf, pageActions, pageReducer, type Deletes } from "./page-slice";
import { matchOf, type ActId } from "./page-view";
import { createPinEditor, type PinEditor } from "./pin-editor";
import { PLAIN, type StageColours } from "./stage-colours";
import { mutePress } from "./mutes";
import { nameTapOf, OPEN, selectedOf, sheetOf } from "./pin-view";
import { createSheetEditor, type SheetEditor } from "./sheet-editor";
import { createSpeechEditor, type SpeechEditor } from "./speech-editor";
import { createSceneCards, type SceneCards } from "./scene-cards";
import { createSceneKeeper, type SceneShelf } from "./scene-keeper";
import { createScenePlayer, type ScenePlayer } from "./scene-player";
import { createSceneRemoval } from "./scene-removal";
import { textReady } from "./script-ready";
import { reduce } from "./script-turns";
import {
  createTakeMaker,
  LONGEST_TAKE_S,
  micWords,
  type TakeMaker,
} from "./take-maker";
import type { TheaterDevice } from "./theater-device";
import { createTheaterLog, errorFields } from "./theater-log";
import {
  takeFrom,
  scriptStepped,
  stepTheater,
  theaterReducer,
  theaterStepped,
  type FlowEvent,
  type FlowState,
  type TheaterState,
} from "./theater-session-slice";
import { sceneSecond, takeSecond } from "./clip-time";
import { endOf } from "./timeline";

export interface TheaterDirector {
  readonly getState: () => CastRootState;
  /** Hears every change of the state. */
  readonly subscribe: (heard: () => void) => () => void;
  /** Hears every frame of AR, after everything has moved. */
  readonly onFrame: (heard: () => void) => void;
  /** All scenes of this phone, and going from one to another. */
  readonly scenes: SceneShelf;
  /** The same as the start page has them. */
  readonly cards: SceneCards;
  /** Who plays in the open scene, put together outside of AR. */
  readonly cast: CastEditor;
  /** How somebody on a card looks. Rejects when no picture can be made. */
  readonly pictureOf: PictureOf;
  /** Opens the last scene, also again after it could not be. */
  open(): Promise<void>;
  /** From a tap: asks for the microphone, then starts AR over `overlay`. */
  start(overlay: HTMLElement): Promise<void>;
  /** A button of the dock. */
  act(id: ActId): void;
  // The strip.
  seek(s: number, isHeld?: boolean): void;
  select(takeId: string): void;
  pick(actorId: string): void;
  toggle(): void;
  /** The mute button of a lane. */
  mute(actorId: string): void;
  /** How loud the recorded voice of a take is, once it was read. */
  loudnessOf: ScenePlayer["loudnessOf"];
  playPause(): void;
  /** Stands still for a finger on the strip; gives whether it played. */
  hold(): boolean;
  /** Plays from exactly `s`. */
  playAt(s: number): void;
  /** When each voice speaks, changed by hand. */
  readonly speech: Omit<
    SpeechEditor,
    "went" | "tidy" | "keepTidy" | "leaveTidy" | "follow"
  >;
  headS(): number;
  isPlaying(): boolean;
  /** Figures that are put elsewhere by hand. */
  readonly hand: Omit<
    PinEditor,
    "tap" | "show" | "drop" | "stop" | "moved" | "paused" | "went"
  >;
  /** The fingers that do that in the room. */
  readonly room: Pick<FigureHand, "listen" | "tag">;
  /** How the character sounds and moves whose sheet is open. */
  readonly sheet: Pick<SheetEditor, "close" | "sound" | "move" | "way" | "own">;
  /** The count and the thumb. */
  readonly take: Pick<
    TakeMaker,
    | "cancel"
    | "press"
    | "release"
    | "leftS"
    | "ranS"
    | "held"
    | "tap"
    | "stop"
    | "hears"
  >;
  // Outside of AR.
  saveZip(): Promise<void>;
  saveLog(): Promise<void>;
  writeAgain(): Promise<void>;
  /** The scene is on its way to the disk. */
  isWriting(): boolean;
  /** Asks whether to delete this for good; `null`: asks no more. */
  ask(what: Deletes | null): void;
  /** Deletes what was asked about. */
  confirm(): Promise<void>;
  /** The word that the browser may clear the scenes was read. */
  toldClearing(): void;
  /** The page is hidden or goes: whatever runs ends now. */
  left(): void;
  returned(): void;
  /** Something nobody expected, for the log. */
  broken(where: string, thrown: unknown): void;
  logText(): string;
}

/** The scene plays on: the first three change only what the strip shows, and
 *  a take begins while the others play already. */
const PLAYS_ON: readonly FlowEvent["type"][] = [
  "open",
  "back",
  "select",
  "countdown end",
];
const MOVES: readonly FlowEvent["type"][] = [
  "choose",
  "discard",
  "retake",
  "continue",
  "record",
];
const LOOKS: readonly FlowState[] = ["reviewing", "recovering"];
/** Nobody acts, and nobody has just asked to make a take again. */
const OFFERS: readonly FlowState[] = [
  "not-in-ar",
  "placing",
  "choosing",
  "takes",
];

/** From when somebody is chosen for a take until that is over. */
const LEADS: readonly FlowState[] = [
  "ready",
  "retake",
  "countdown",
  "recording",
];

/** Whoever is at hand stays so: any other step is about something else. */
const KEEPS_HAND: readonly FlowEvent["type"][] = ["undo", "redo", "open"];

/** Whether the play head goes to where the session says after `event`, which
 *  led to `to`. */
function movesHead(event: FlowEvent, to: FlowState): boolean {
  if (event.type === "done") return event.takeId !== null;
  if (event.type === "failed") return false;
  return MOVES.includes(event.type) || LOOKS.includes(to);
}

/** Whether the next take a page left behind may be offered after `event`. */
const mayOffer = (event: FlowEvent, to: FlowState): boolean =>
  event.type === "discard" || OFFERS.includes(to);

export function createTheaterDirector(
  device: TheaterDevice,
  search: string,
  colours: StageColours = PLAIN,
): TheaterDirector {
  const store = configureStore({
    reducer: { theater: theaterReducer, page: pageReducer, cast: castReducer },
  });
  const { dispatch } = store;
  const getState = (): CastRootState => store.getState();
  const log = createTheaterLog(new Date(), () => performance.now());
  const asked = new URLSearchParams(search);
  const isProcessed = asked.get("voice") !== "raw";
  if (asked.get("lead") === "0") dispatch(pageActions.leadLeftOut());
  const { isLeading } = getState().page;
  const { begun, ended, warned, cutOff, muted } = pageActions;
  const frames: (() => void)[] = [];
  const theater = (): TheaterState => getState().theater;

  let context: AudioContext | null = null;
  /** From the first start of AR on. */
  let player: ScenePlayer | null = null;
  /** While AR runs. */
  let stage: ArStage | null = null;
  /** The surface below the small figure whose take is counted down or, when
   *  it is led, recorded. */
  let surfaceY: number | null = null;

  const libraryOf = (actorId: string): string =>
    theater().document.scene.actors.find((actor) => actor.actorId === actorId)
      ?.libraryId ?? "";

  /** One event of the flow, with all that follows from it. */
  function step(event: FlowEvent): boolean {
    const before = theater();
    const from = before.session.state;
    const { state: next, refusal } = stepTheater(before, event);
    if (refusal !== null) {
      const { type } = event;
      log.add("refused", { state: from, event: type, reason: refusal });
      return false;
    }
    const to = next.session.state;
    dispatch(theaterStepped(event));
    log.add("step", { from, event: event.type, to });
    const isFact = from === to && event.type.startsWith("mic ");
    if (!isFact) follow(event, before, to);
    keeper.saveLog();
    return true;
  }

  /** Another voice is heard at once, and an older one too. */
  function playsOn({ type }: FlowEvent, { document }: TheaterState): boolean {
    const { past, future } = document;
    const steps = { undo: past, redo: future }[type as "undo" | "redo"];
    return PLAYS_ON.includes(type) || steps?.at(-1)?.tuned !== undefined;
  }

  function follow(event: FlowEvent, before: TheaterState, to: FlowState): void {
    // A kept take is written before it counts as kept.
    const { scene, draft } = theater().document;
    const isSame =
      scene === before.document.scene && draft === before.document.draft;
    const isNew = !isSame && event.type !== "done";
    if (isNew) keeper.saveScene();
    room.cancel();
    // An undo may give the character another voice.
    sheet.own(false);
    if (!KEEPS_HAND.includes(event.type)) hand.letGo();
    if (!playsOn(event, before)) player?.pause();
    // The others played up to a take that does not come.
    const isCount = before.session.state === "countdown";
    if (isCount && event.type !== "countdown end") hush();
    const hasOffered = mayOffer(event, to) && keeper.offerNext();
    if (player !== null) show(player, event, to, hasOffered);
  }

  /** Stops where the next take begins. */
  const hush = (): void => player?.seek(theater().session.headS);

  function show(
    on: ScenePlayer,
    event: FlowEvent,
    to: FlowState,
    hasOffered: boolean,
  ): void {
    if (hasOffered || movesHead(event, to)) on.seek(theater().session.headS);
    if (stage !== null) on.sync();
    if (to === "reviewing" && event.type !== "failed") on.play();
  }

  const headS = (): number => {
    const { state, headS: startS } = theater().session;
    if (state === "recording") return sceneSecond({ startS }, maker.ranS());
    return player?.headS() ?? 0;
  };

  const sizeOf = (actorId: string): FigureSize =>
    sizeIn(theater().document.scene.figures, libraryOf(actorId));

  const maker = createTakeMaker({
    device,
    log,
    isProcessed,
    context: () => context!,
    scene: () => keeper.scene(),
    step,
    session: () => theater().session,
    sizeOf,
    goesOnFrom(startS) {
      const { continuesId } = takeFrom(theater(), startS);
      const { scene } = theater().document;
      const older = keptTakes(scene).find((o) => o.takeId === continuesId);
      if (older === undefined) return null;
      return { continuesId: older.takeId, leftAtS: takeSecond(older, startS) };
    },
    jointAt: (...of) => player?.jointAt(...of) ?? null,
    ...(isLeading && {
      lead: createFigureLead({
        mesh: () => stage?.room() ?? null,
        surfaceY: () => surfaceY,
      }),
    }),
    surfaceY: () => surfaceY,
    floored: (takeId) => dispatch(pageActions.floored(takeId)),
    ready: async () => player?.ready(),
    runUp: (toS, leadS) => player?.runUp(toS, leadS) ?? null,
    heardS: () => player?.heardS() ?? null,
    hush,
    begun: () => dispatch(begun("microphone")),
    ended: (reason) => dispatch(ended(reason === undefined ? {} : { reason })),
    cutOff: (reason) => dispatch(cutOff(reason)),
    muted: (takeId) => dispatch(muted(takeId)),
    inText(action) {
      const { script } = theater().session;
      // Asked first: a page draws with every dispatch, and most ticks change
      // nothing.
      if (script && reduce(script, action) !== script) {
        dispatch(scriptStepped(action));
      }
    },
  });
  const keeper = createSceneKeeper({
    device,
    log,
    state: getState,
    dispatch,
    step,
    finished: () => maker.finished(),
    // The next AR begins at the start of the scene that is open then.
    opened: () => player?.seek(0),
  });

  const cards = createSceneCards({
    shelf: keeper.scenes,
    async remove(sceneId) {
      const { locks } = device;
      const files = await device.files();
      return createSceneRemoval({ files, locks, log }).removeForeign(sceneId);
    },
    log,
    state: getState,
    dispatch,
  });
  const isInAr = (): boolean => theater().session.state !== "not-in-ar";
  const written = (): void => {
    keeper.saveScene();
    keeper.saveLog();
  };
  const hand = createPinEditor({
    state: getState,
    dispatch,
    step,
    player: () => player,
    changed: written,
    log,
  });
  const room = createFigureHand({
    state: getState,
    dispatch,
    player: () => player,
    stage: () => stage,
    pins: hand,
    pictures: device.controlPictures,
    log,
  });
  const sheet = createSheetEditor({
    state: getState,
    dispatch,
    player: () => player,
    changed: written,
    log,
  });

  /** What a hand does in the room, and what was said about it, is over. */
  const moves = (): void => {
    room.cancel();
    hand.moved();
  };
  const speech = createSpeechEditor({
    state: getState,
    dispatch,
    step,
    player: () => player,
    changed: written,
    begins: moves,
    log,
  });

  store.subscribe(speech.follow);

  /** From where the surface below the small figure of a take is looked for,
   *  with the phone at `pose`: during the count, and as long as it is led. */
  function overFigure(pose: Pose): Pose["position"] | null {
    if (maker.leads()) return [...overHand(pose)];
    const { state, actorId } = theater().session;
    const { sizeM } = sizeOf(actorId ?? "");
    if (state !== "countdown" || !isCarried(sizeM)) return null;
    const [x, z] = startPoint(pose, sizeM);
    return [x, pose.position[1], z];
  }

  /** A phone that is lost still sees what it saw. */
  function lookBelow({ pose }: StageFrame): void {
    const { state } = theater().session;
    if (pose === null && (state === "countdown" || maker.leads())) return;
    surfaceY = stage?.surfaceBelow(pose && overFigure(pose)) ?? null;
  }

  /** The mesh of the room costs warmth and frames: only for whoever is about
   *  to lead a figure, and long enough before that it is there by then. */
  function readRoom(): void {
    const { state, actorId } = theater().session;
    const { sizeM } = sizeOf(actorId ?? "");
    stage?.readRoom(isLeading && LEADS.includes(state) && isCarried(sizeM));
  }

  /** While a place for the stage is looked for: lets it lie around the middle
   *  of its play. Gives whether that is known. */
  function aim(): boolean {
    const { state, movesFrom } = theater().session;
    if (state !== "placing" || player === null) return true;
    const middle = player.castMiddle();
    const isPoint = typeof middle !== "string";
    // A scene without a figure lies around its own middle, as a new one does.
    if (movesFrom !== null || middle !== "nobody") {
      stage?.aim(isPoint ? middle : null);
    }
    return middle !== "reading";
  }

  function onFrame(frame: StageFrame): void {
    // The stage would lie around another point than the figures show.
    const hasSurface = aim() && (stage?.hasSurface() ?? false);
    const { page } = getState();
    if (hasSurface !== page.hasSurface) {
      dispatch(pageActions.surfaceSeen(hasSurface));
    }
    const hasGhosts = frame.aimed !== null;
    if (hasGhosts !== page.hasGhosts) {
      dispatch(pageActions.ghostsSeen(hasGhosts));
    }
    readRoom();
    lookBelow(frame);
    maker.frame(frame);
    room.frame();
    player?.frame(frame, surfaceY ?? 0, maker.led());
    room.draw();
    for (const heard of frames) heard();
  }

  /** Lists the scenes anew once all that was acted is on the disk. */
  async function listAfterAr(): Promise<void> {
    await maker.finished();
    await keeper.written();
    if (!isInAr()) await cards.refresh();
  }

  function onEnded(by: "left" | "page"): void {
    log.add("ar ended", { reason: by });
    room.cancel();
    stage = null;
    maker.arEnded();
    player?.leave();
    dispatch(ended({}));
    dispatch(pageActions.surfaceSeen(false));
    dispatch(pageActions.ghostsSeen(false));
    // What was acted is told on the start page.
    cast.close();
    keeper.saveLog();
    void listAfterAr();
  }

  function onReset(isKnown: boolean): void {
    log.add("space reset", {});
    if (isKnown) return;
    const { state } = theater().session;
    if (state === "countdown" || state === "recording") {
      maker.interrupt("The phone lost its place.");
      return;
    }
    const reason =
      "The phone lost its place. If the stage has moved, leave AR and start it again.";
    dispatch(warned(reason));
  }

  function broken(where: string, thrown: unknown): void {
    log.add("error", errorFields(where, thrown));
    keeper.saveLog();
  }

  /** Asked for here, so that no question appears inside AR. Gives why there
   *  is none. */
  async function askForMic(): Promise<string | null> {
    try {
      (await device.openMic(isProcessed)).close();
      log.add("permission", { name: "microphone", answer: "granted" });
      return null;
    } catch (e) {
      const answer = e instanceof Error ? e.name : String(e);
      log.add("permission", { name: "microphone", answer });
      return micWords(e);
    }
  }

  function makePlayer(sounding: AudioContext): ScenePlayer {
    return createScenePlayer({
      context: sounding,
      setting: soundSettingOf(search),
      createFigure: device.createFigure,
      pictures: {
        read: async (figureId) => keeper.scene().readPicture(figureId),
        decode: device.readFigure,
      },
      colours,
      state: getState,
      async read(takeId) {
        await maker.finished();
        return keeper.scene().read(takeId);
      },
      readMovement: (takeId) => keeper.scene().readMovement(takeId),
      log,
      onStatus(takeId, status, recordedS, isWayShort) {
        const length = recordedS === undefined ? {} : { recordedS };
        const speeches = player?.speeches()[takeId] ?? null;
        dispatch(
          pageActions.takeRead({
            ...{ takeId, status, speeches, ...length },
            ...(isWayShort !== undefined && { isWayShort }),
          }),
        );
      },
      ranS: () => maker.ranS(),
      openWorkshop: device.openWorkshop,
      onMaking: (actorIds) => dispatch(pageActions.makingVoices(actorIds)),
      onVoiceFailed: (...failed) => sheet.failed(...failed),
    });
  }

  /** What the button is called that goes into AR. */
  const mainWord = (): string =>
    getState().cast.isOpen ? "Act it" : "Start AR";

  async function start(overlay: HTMLElement): Promise<void> {
    if (getState().page.busy !== null) return;
    cards.keepName();
    dispatch(pageActions.asked(null));
    dispatch(begun("starting"));
    /** Without AR nobody hears the scene: its sound stops too. */
    const stay = (end: Parameters<typeof ended>[0]): void => {
      player?.leave();
      dispatch(ended(end));
    };
    try {
      // Made in the tap itself, or the browser keeps it silent.
      context ??= device.createContext();
      player ??= makePlayer(context);
      player.enter();
      const reason = await askForMic();
      if (reason !== null) return stay({ reason });
      if (!device.isTapFresh()) {
        const said = `The microphone is ready. Tap ${mainWord()} once more.`;
        return stay({ said });
      }
      stage = await device.openAr(
        overlay,
        { onFrame, onEnded, onReset },
        isLeading,
      );
      log.add("ar started", { features: stage.features });
      stage.content.add(player.object);
      stage.content.add(room.object);
      dispatch(ended({}));
      step({ type: "enter ar" });
    } catch (e) {
      broken("start AR", e);
      const reason = `AR did not start. Tap ${mainWord()} to try again.`;
      stay({ reason });
    }
  }

  /** Goes on from the picked take, at its end when the line is just behind. */
  function goOn(): boolean {
    const { document, session } = theater();
    const picked = keptTakes(document.scene).find(
      (take) => take.takeId === session.pickedId,
    );
    const endS = picked === undefined ? Infinity : endOf(picked);
    return step({ type: "continue", headS: Math.min(headS(), endS) });
  }

  /** Somebody has looked at the lines and says that they are right. */
  function linesMatch(): void {
    const match = matchOf(getState());
    if (match === null) return;
    const { takeId, lines } = match;
    player?.pause();
    dispatch(theaterDocumentActions.linesMatched({ takeId, lines }));
    dispatch(pageActions.matching(null));
    written();
  }

  function bringRest(): boolean {
    const { lengths } = getState().page;
    const recordedS = ownOf(lengths, theater().session.pickedId ?? "");
    return step({ type: "bring rest", recordedS: recordedS ?? 0 });
  }

  /** Looks for another place; one on which nothing stands is just taken up. */
  function moveStage(): void {
    const { document } = theater();
    if (keptTakes(document.scene).length === 0) {
      if (step({ type: "back" })) stage?.unplace();
      return;
    }
    // The figure at hand is moved, and not the stage below it.
    if (selectedOf(getState()) !== null) return;
    if (step({ type: "move stage" })) aim();
  }

  /** Undoes or does again, and goes to a pin that this changed, or plays the
   *  speech. */
  function history(type: "undo" | "redo"): void {
    // A finger may still hold a speech of the play as it is now.
    speech.letBe();
    const { past, future } = theater().document;
    const changed = (type === "undo" ? past : future).at(-1);
    const before = speech.play();
    if (!step({ type }) || changed === undefined) return;
    hand.went(changed, type === "undo" ? "undone" : "redone");
    speech.went(changed, before);
  }

  /** A button beside the word that the recordings may be cleared was tapped:
   *  it has been read. Whoever leaves in another way is told again. */
  const told = (): unknown => dispatch(pageActions.clearingTold());

  const does: Readonly<Record<ActId, () => unknown>> = {
    place: () => stage?.place() && step({ type: "place" }),
    "move stage": moveStage,
    "leave stage": () => step({ type: "back" }) && stage?.stay(),
    record: () => maker.record(takeFrom(theater(), headS()).headS),
    "bring back": () => step({ type: "undo" }),
    watch: () => step({ type: "recover" }),
    discard: () => step({ type: "discard" }),
    keep: () => keeper.keep(),
    retake: () => step({ type: "retake" }),
    next: () => step({ type: "next" }) && told(),
    "retake picked": () => step({ type: "retake" }),
    delete: () => step({ type: "delete" }),
    continue: goOn,
    "bring rest": bringRest,
    "match lines": () => {
      const { scene } = theater().document;
      const actorId = theater().session.actorId ?? "";
      const { speeches } = getState().page;
      const ready = textReady(scene, actorId, speeches, LONGEST_TAKE_S);
      dispatch(pageActions.matching(ready?.matchId ?? null));
    },
    "lines match": linesMatch,
    "leave lines"() {
      player?.pause();
      dispatch(pageActions.matching(null));
    },
    undo: () => history("undo"),
    redo: () => history("redo"),
    tidy: () => speech.tidy(),
    "keep tidy": () => speech.keepTidy(),
    "leave tidy": () => speech.leaveTidy(),
    "open bin": () => step({ type: "open bin" }),
    export: () => keeper.exportInAr(),
    "open and export"() {
      if (!step({ type: "open" })) return;
      told();
      void keeper.exportInAr();
    },
    done: () => step({ type: "back" }),
    "let go": () => hand.letGo(),
    "open sheet": () => sheet.open(),
  };
  /** What a tap does: forgets the last failure, then does the step. */
  function tapped(run: () => unknown): void {
    if (getState().page.busy !== null) return;
    dispatch(begun(null));
    run();
  }

  /** The same for a tap on a take or a name: an open sheet stays that of its
   *  character. */
  function unlessSheet(run: () => unknown): void {
    if (sheetOf(getState()) === null) tapped(run);
  }

  const cast = createCastEditor({
    state: getState,
    dispatch,
    cards,
    scene: () => keeper.scene(),
    changed: written,
    history: (type) => tapped(() => history(type)),
    pictures: device.castPictures,
    decode: device.readFigure,
    characters: device.characters,
    clipboard: device.clipboard,
    log,
  });

  async function pictureOf(
    ...[libraryId, own]: Parameters<PictureOf>
  ): ReturnType<PictureOf> {
    if (own === undefined) {
      return { src: await device.pictureOf(libraryId), isOutline: false };
    }
    const { sceneId, name, figure } = own;
    const read = (id: string) => keeper.readPicture(sceneId, id);
    const source = { read, decode: device.readFigure, log };
    const look = await readLook(source, name, figure);
    return {
      src: await device.pictureOf(libraryId, look),
      // Only a look with a picture has something to fall back on.
      isOutline: look.instead === undefined,
    };
  }

  async function open(): Promise<void> {
    void device.isArThere().then(
      (isThere) => dispatch(pageActions.arProbed(isThere)),
      () => dispatch(pageActions.arProbed(false)),
    );
    await keeper.open();
    await cards.refresh();
    const facts = await device.facts().catch(() => null);
    if (facts !== null) log.add("page", facts);
    const space = await device.storageFacts().catch(() => null);
    if (space !== null) log.add("storage", space);
    keeper.saveLog();
  }

  return {
    getState,
    subscribe: (heard) => store.subscribe(heard),
    onFrame: (heard) => void frames.push(heard),
    scenes: keeper.scenes,
    cards,
    cast,
    pictureOf,
    open,
    start,
    act: (id) => tapped(does[id]),
    seek(s, isHeld) {
      moves();
      player?.seek(s, isHeld);
    },
    select: (takeId) =>
      unlessSheet(() =>
        step(
          theater().session.pickedId === takeId
            ? { type: "back", pick: true }
            : { type: "select", takeId },
        ),
      ),
    pick: (actorId) =>
      unlessSheet(() => {
        room.cancel();
        if (nameTapOf(getState(), actorId) === "select") hand.callUp(actorId);
        else step({ type: "choose", actorId, headS: headS() });
      }),
    toggle: () =>
      tapped(() =>
        step({
          type: OPEN.includes(theater().session.state) ? "back" : "open",
        }),
      ),
    mute: (actorId) => void dispatch(mutePress(getState(), actorId)),
    loudnessOf: (takeId) => player?.loudnessOf(takeId) ?? null,
    playPause() {
      if (player === null) return;
      if (player.isPlaying()) {
        player.pause();
        hand.paused();
        return;
      }
      moves();
      player.play();
    },
    hold: () => player?.hold() ?? false,
    playAt(s) {
      moves();
      player?.playAt(s);
    },
    speech,
    headS,
    isPlaying: () => player?.isPlaying() ?? false,
    hand: {
      ...hand,
      goTo(dot) {
        room.cancel();
        hand.goTo(dot);
      },
    },
    room,
    sheet,
    take: maker,
    saveZip() {
      cards.keepName();
      return keeper.saveFile("zip");
    },
    saveLog() {
      cards.keepName();
      return keeper.saveFile("log");
    },
    writeAgain: () => keeper.writeAgain(),
    isWriting: () => keeper.isWriting(),
    ask(what) {
      if (getState().page.busy !== null) return;
      cards.keepName();
      dispatch(pageActions.asked(what));
    },
    async confirm() {
      const { asking, askingId } = getState().page;
      if (askingId !== null) return cards.deleteAsked();
      await keeper.confirm();
      if (asking !== null) await cards.refresh();
    },
    toldClearing: () => void told(),
    left() {
      log.add("visibility", { state: "hidden" });
      maker.interrupt("The page was left.");
      room.cancel();
      sheet.own(false);
      player?.pause();
      cards.storeName();
      cast.storeWritten();
      keeper.saveLog();
    },
    returned() {
      log.add("visibility", { state: "visible" });
      // Another tab may have opened or deleted one meanwhile.
      if (!isInAr() && getState().page.busy === null) void cards.refresh();
      // Somebody may have been made in the character maker.
      if (getState().cast.sheet?.is === "add") void cast.readLibrary();
    },
    broken,
    logText: () => log.text(),
  };
}

/**
 * Putting together who plays, outside of AR: a new play, somebody on its
 * stage, another picture, a name, a height, a neck. Each is a step of the
 * scene's own undo.
 *
 * Sidecar: `cast-editor.ts.md`.
 */

import type { UnknownAction } from "@reduxjs/toolkit";
import { newLibraryId } from "../characters/character-record";
import {
  cleanActorName,
  fullOf,
  hasActor,
  keptTakes,
  NEW_SCENE,
  theaterDocumentActions,
  type TheaterScene,
} from "../theater-document";
import { freeName, namedLike } from "./actor-names";
import { calledFirst } from "./actor-words";
import { addActor, FULL, whyNoFigure } from "./add-actor";
import {
  castActions,
  mayCallOff,
  type CastRootState,
  type CastTab,
  type Chosen,
  type Poses,
} from "./cast-slice";
import type { CastPictures } from "./cast-pictures";
import { isCastStep, undoWords } from "./cast-words";
import { characterOf, sizeIn, type Character } from "./characters";
import { figureIn, figureNamed, type OwnFigure } from "./own-figure";
import { readLook, type PictureSource } from "./own-looks";
import type { FigureSource, MadePicture } from "./own-picture";
import { isAllInPlay, pageActions } from "./page-slice";
import type { SheetFigure } from "./sheet-figure";
import type { SavedCharacters } from "./saved-characters";
import type { SceneCards } from "./scene-cards";
import type { HeldScene } from "./scene-store";
import { count } from "./scene-words";
import { diskWords } from "./take-maker";
import { createTextEditor, type TextEditor } from "./text-editor";
import { isTyping } from "./text-view";
import type { TheaterDevice } from "./theater-device";
import { errorFields, type TheaterLog } from "./theater-log";
import { mayCast } from "./theater-session-slice";

/** Whom somebody is to look like, as it is tapped. */
type Source =
  | Exclude<Chosen, { is: "file" }>
  | { readonly is: "file"; readonly file: Blob };

interface CastOptions {
  readonly state: () => CastRootState;
  readonly dispatch: (action: UnknownAction) => unknown;
  readonly cards: Pick<SceneCards, "begin">;
  /** The scene that is open; throws when none is. */
  readonly scene: () => Pick<HeldScene, "savePicture" | "readPicture">;
  /** The play was changed: it has to be written. */
  readonly changed: () => void;
  readonly history: (type: "undo" | "redo") => void;
  readonly pictures: CastPictures;
  readonly decode: PictureSource["decode"];
  readonly characters: Pick<SavedCharacters, "list" | "picturesOf">;
  readonly clipboard: TheaterDevice["clipboard"];
  readonly log: Pick<TheaterLog, "add">;
}

/** Nothing here rejects: what went wrong is said on the page, and the play is
 *  as it was then. While something runs only a picture that is being read can
 *  be called off, by going back. */
export interface CastEditor {
  /** A new play, its stage empty. */
  begin(): Promise<void>;
  /** The stage of the play that is open. */
  open(): void;
  /** All layers are gone. */
  close(): void;
  /** Closes the layer on top. */
  back(): void;
  show(actorId: string): void;
  tab(tab: CastTab): void;
  /** Lets the open figure nod and speak. */
  prove(): void;
  /** Asks for somebody new, or for another look of the open figure. */
  ask(whom: "new" | "open"): void;
  pick(source: Source): Promise<void>;
  /** The one that was cut from a sheet of poses is the whole picture instead:
   *  the one that waits for its name, or the open figure. */
  useWhole(): Promise<void>;
  /** The name of the one that was picked, as far as it is written. */
  type(name: string): void;
  /** Puts the one that was picked on the stage. */
  add(): Promise<void>;
  // The open figure.
  /** Its name as far as it is written. It is taken when the figure is left or
   *  anything else is done with it. With `null` the writing is given up: the
   *  name from before it is back. */
  write(name: string | null): void;
  rename(name: string): void;
  /** Takes the name and the text that are written, as far as they can be had,
   *  and leaves them in their fields: the page may be gone in a moment. */
  storeWritten(): void;
  setHeight(heightM: number): void;
  setNeck(neck: number, neckX: number): void;
  takeBehindAway(): Promise<void>;
  /** Takes it out of the play; asks first when it has takes. */
  remove(): void;
  confirmRemove(): void;
  undo(): void;
  redo(): void;
  /** Reads anew which characters are saved. */
  readLibrary(): Promise<void>;
  /** What they say. */
  readonly text: Omit<TextEditor, "settle" | "store" | "callOff">;
  /** How this actor looks. */
  lookOf(actorId: string): Promise<Character>;
}

const NO_NAME = "A name needs at least one letter.";
const NO_NECK =
  "No neck can be seen in this picture, so this is a guess. Look at the nod.";
const NOT_READ = "This picture could not be read. Try again.";
const NOT_KEPT = "The picture could not be kept. Try again.";
const NOT_NOW = "That cannot be changed right now. Try again.";
const WAITS = "A take waits for your decision. Decide about it in AR first.";

/** Errors of these kinds have words for a person. */
const WITH_WORDS = ["Error", "CutError", "LibraryUnavailable"];
const wordsOf = (e: unknown, otherwise: string): string =>
  e instanceof Error && WITH_WORDS.includes(e.name)
    ? e.message
    : diskWords(e, otherwise);

export function createCastEditor({
  state,
  dispatch,
  cards,
  scene: held,
  changed,
  history,
  pictures,
  decode,
  characters,
  clipboard,
  log,
}: CastOptions): CastEditor {
  const { castBegun, castEnded, castSaid, nameWritten } = castActions;
  const { figureOpened, sheetShown, behindSeen, libraryRead } = castActions;
  const { cutSeen } = castActions;
  const document = () => state().theater.document;
  const scene = (): TheaterScene => document().scene;
  const cast = () => state().cast;
  /** What was made of the one that was picked, while its name is asked. */
  let made: MadePicture | null = null;
  /** Another one was picked, or none any more. */
  let picks = 0;
  let cutting: AbortController | null = null;
  function callOff(): void {
    picks += 1;
    cutting?.abort();
    text.callOff();
  }
  /** The picture that `made` was cut from. */
  let wholeOfMade: Blob | null = null;
  /** What the figures in `cuts` were cut from, by their ids. */
  const wholes = new Map<string, Blob>();
  /** `figureId` is cut from a sheet, and can be the whole picture again. */
  function keepWhole(figureId: string, poses: Poses, picture: Blob): void {
    wholes.set(figureId, picture);
    dispatch(cutSeen({ figureId, poses }));
  }

  /** What the open figure was called before a name was stored that is still
   *  being written. */
  let nameBefore: string | null = null;

  const say = (text: string, isBad = false): unknown =>
    dispatch(castSaid({ text, isBad }));
  function failed(where: string, e: unknown, otherwise: string): void {
    log.add("error", errorFields(where, e));
    say(wordsOf(e, otherwise), true);
  }
  /** Changes the play and writes it; gives whether it was changed. */
  function change(action: UnknownAction): boolean {
    const before = scene();
    dispatch(action);
    if (scene() === before) return false;
    changed();
    return true;
  }
  const text = createTextEditor({
    ...{ state, dispatch, change, clipboard, say, failed },
  });
  const actorOf = (actorId: string | null) =>
    scene().actors.find((actor) => actor.actorId === actorId);
  const figureOf = (actorId: string | null): OwnFigure | undefined =>
    figureNamed(scene().figures, actorOf(actorId)?.libraryId ?? "");
  /** Who is out of the play, and comes back with a take. */
  const inBin = () => {
    const all = [...scene().takes, ...state().page.waiting];
    const ids = new Set(all.map((take) => take.actorId));
    return (scene().removed ?? []).filter((one) => ids.has(one.actorId));
  };
  /** Why nobody but `but` can be called `name`; `null` when they can. */
  function whyTaken(name: string, but?: string): string | null {
    const hasIt = (one: { readonly actorId: string; readonly name: string }) =>
      one.actorId !== but && namedLike(one.name, name);
    if (scene().actors.some(hasIt)) {
      return `There is already somebody called ${name}.`;
    }
    const out = inBin().find(hasIt);
    return out === undefined
      ? null
      : `${calledFirst(out.name)} is out of the play, but has a take in the bin. Choose another name.`;
  }

  function show(actorId: string | null, tab: CastTab = "picture"): void {
    dispatch(figureOpened({ actorId, tab }));
    if (actorId !== null) void lookBehind(actorId);
  }
  async function lookBehind(actorId: string): Promise<void> {
    const figure = figureOf(actorId);
    if (figure === undefined || figure.hasMouths) return;
    const { figureId } = figure;
    if (cast().behind[figureId] !== undefined) return;
    try {
      const file = await held().readPicture(figureId);
      // It is an outline then, and has nothing behind it.
      if (file === null) return;
      const behind = await pictures.behind(file);
      dispatch(behindSeen({ figureId, behind }));
    } catch (e) {
      log.add("error", errorFields("look behind a figure", e));
    }
  }

  const sourceOf = async (source: Source): Promise<FigureSource | null> => {
    if (source.is === "painted") return null;
    if (source.is === "file") return { picture: source.file };
    return characters.picturesOf(source.id);
  };
  const nameOfSource = (source: Source): string => {
    if (source.is === "painted") return paintedName(source.libraryId);
    const { library } = cast();
    const all = library.is === "ready" ? library.all : [];
    return source.is === "saved"
      ? (all.find((one) => one.id === source.id)?.name ?? "")
      : "";
  };

  /** The one who is open looks like `like`, a picture or one that the page paints.
   *  Throws with words to show. */
  async function recast(
    actorId: string,
    like: MadePicture | string,
  ): Promise<void> {
    const actor = actorOf(actorId);
    const here = held();
    if (actor === undefined) throw new Error(NOT_NOW);
    const mustFit = (): void => {
      const why = whyNoFigure(state().theater, actorId);
      if (why !== null) throw new Error(why);
      if (held() !== here || !hasActor(scene(), actorId))
        throw new Error(NOT_NOW);
    };
    let looks: { libraryId: string } | { figure: OwnFigure };
    if (typeof like === "string") looks = { libraryId: like };
    else {
      const { figures } = scene();
      const heightM =
        figureNamed(figures, actor.libraryId)?.heightM ??
        sizeIn(figures, actor.libraryId).sizeM;
      const figureId = newLibraryId(Date.now(), Math.random);
      const figure = figureIn({ figureId, heightM, ...like.look });
      if (figure === null) throw new Error("There is nobody in this picture.");
      // A picture for nobody takes room that a recording may need.
      mustFit();
      await here.savePicture(figureId, like.file);
      // Writing takes a while.
      mustFit();
      looks = { figure };
    }
    const isSame = "libraryId" in looks && looks.libraryId === actor.libraryId;
    const action = theaterDocumentActions.actorRecast({ actorId, ...looks });
    if (!change(action) && !isSame) throw new Error(NOT_NOW);
  }
  /** Opens somebody who has just got this picture. A guess at the neck is to
   *  be looked at, unless it is that of a whole photo. */
  async function showMade(
    actorId: string,
    picture: MadePicture | null,
  ): Promise<void> {
    if (picture?.sure !== "guess") return show(actorId);
    dispatch(figureOpened({ actorId, tab: "head" }));
    await lookBehind(actorId);
    const { behind, busy, said, tab, ...now } = cast();
    const isThere = now.actorId === actorId && tab === "head";
    const isCut = behind[figureOf(actorId)?.figureId ?? ""] === "none";
    if (isThere && isCut && busy === null && said === null) say(NO_NECK);
  }

  /** Of `file` when it is surely a sheet of poses. It is a whole picture where
   *  the page cannot cut. */
  async function cutSheet(
    file: Blob,
    isCalledOff: () => boolean,
  ): Promise<SheetFigure | null> {
    cutting = new AbortController();
    const { signal } = cutting;
    const run = (busy: "reading" | "posing"): void => {
      if (!isCalledOff()) dispatch(castBegun(busy));
    };
    try {
      return await pictures.ofSheet(file, {
        ...{ signal, onFound: () => run("posing") },
      });
    } catch (e) {
      log.add("error", errorFields("cut a sheet of poses", e));
      return null;
    } finally {
      run("reading");
    }
  }

  async function pick(source: Source): Promise<void> {
    const { sheet, busy } = cast();
    if (busy !== null || sheet?.is !== "add") return;
    const { actorId } = sheet;
    // Before anything is read: it would be for nothing.
    const why =
      source.is === "painted" ? null : whyNoFigure(state().theater, actorId);
    if (why !== null) return void say(why, true);
    const mine = ++picks;
    const isCalledOff = (): boolean => mine !== picks;
    dispatch(castBegun("reading"));
    try {
      const file = source.is === "file" ? source.file : null;
      const cut = file && (await cutSheet(file, isCalledOff));
      if (isCalledOff()) return;
      const from = cut ? null : await sourceOf(source);
      const picture = cut?.made ?? (from && (await pictures.make(from)));
      if (isCalledOff()) return;
      if (actorId === null) {
        made = picture;
        wholeOfMade = file;
        const name = nameOfSource(source);
        dispatch(castEnded());
        dispatch(
          sheetShown({
            is: "name",
            chosen:
              source.is === "file"
                ? { is: "file", ...(cut && { poses: cut.poses }) }
                : source,
            name:
              name === ""
                ? ""
                : freeName(
                    name,
                    [...scene().actors, ...inBin()].map((one) => one.name),
                  ),
          }),
        );
        return;
      }
      dispatch(castBegun("changing"));
      await recast(
        actorId,
        source.is === "painted" ? source.libraryId : picture!,
      );
      const figure = figureOf(actorId);
      if (cut && file && figure) keepWhole(figure.figureId, cut.poses, file);
      dispatch(castEnded());
      await showMade(actorId, picture);
    } catch (e) {
      if (!isCalledOff()) failed("pick a picture", e, NOT_READ);
    }
  }

  async function add(): Promise<void> {
    const { sheet, busy } = cast();
    if (busy !== null || sheet?.is !== "name") return;
    const { chosen, name: written } = sheet;
    const name = cleanActorName(written);
    if (name === null) return void say(NO_NAME, true);
    const taken = whyTaken(name);
    if (taken !== null) return void say(taken, true);
    const picture = made;
    const whole = wholeOfMade;
    dispatch(castBegun("adding"));
    try {
      let actorId: string;
      if (chosen.is === "painted") {
        actorId = newLibraryId(Date.now(), Math.random);
        const { libraryId } = chosen;
        const { actorAdded } = theaterDocumentActions;
        if (fullOf(document()) === "actors") throw new Error(FULL.actors);
        if (!change(actorAdded({ actorId, name, libraryId }))) {
          throw new Error(NOT_NOW);
        }
      } else {
        if (picture === null) throw new Error(NOT_READ);
        const make = () => Promise.resolve(picture);
        const options = { state, dispatch, scene: held, changed, make };
        const added = await addActor(options, { name, picture: picture.file });
        actorId = added.actorId;
        const poses = chosen.is === "file" ? chosen.poses : undefined;
        const figure = figureOf(actorId);
        if (poses && whole && figure) keepWhole(figure.figureId, poses, whole);
      }
      made = null;
      dispatch(castEnded());
      await showMade(actorId, picture);
    } catch (e) {
      failed("add somebody", e, NOT_KEPT);
    }
  }

  /** Gives the open figure the name that is written, or says why not; `null`
   *  for nothing to say. */
  function takeName(): string | null {
    const { nameDraft, actorId } = cast();
    if (nameDraft === null || actorId === null) return null;
    const name = cleanActorName(nameDraft);
    if (name === null) return NO_NAME;
    const taken = whyTaken(name, actorId);
    if (taken !== null) return taken;
    return callIt(actorId, name) ? null : NOT_NOW;
  }
  /** One writing is one step, however often its name was stored. */
  function callIt(actorId: string, name: string): boolean {
    const was = actorOf(actorId)?.name;
    if (was === undefined || was === name) return true;
    const goesOn = nameBefore === null ? {} : { goesOn: true as const };
    const { actorRenamed } = theaterDocumentActions;
    if (!change(actorRenamed({ actorId, name, ...goesOn }))) return false;
    nameBefore ??= was;
    // There is no step then to go on with.
    if (nameBefore === name) nameBefore = null;
    return true;
  }
  /** The open figure is called as before the writing. Gives whether it is. */
  function dropName(): boolean {
    const { actorId } = cast();
    const isBack =
      nameBefore === null || actorId === null || callIt(actorId, nameBefore);
    if (isBack) endWriting();
    return isBack;
  }
  function endWriting(): void {
    nameBefore = null;
    dispatch(nameWritten(null));
  }
  /** Takes the name that is written for good: what cannot be had is gone from the field, but for a
   *  name that can be had in a moment. */
  function endName(): string | null {
    // It stays in the field while something runs.
    if (cast().busy !== null || cast().nameDraft === null) return null;
    const why = takeName();
    if (why === null) endWriting();
    else if (why !== NOT_NOW && !dropName()) return NOT_NOW;
    return why;
  }

  function reshape(
    of: Parameters<typeof theaterDocumentActions.figureChanged>[0]["change"],
  ): void {
    const { actorId, busy } = cast();
    if (actorId === null || busy !== null) return;
    endName();
    const { figureChanged } = theaterDocumentActions;
    const isChanged = change(figureChanged({ actorId, change: of }));
    if (!isChanged && !mayCast(state().theater)) say(NOT_NOW, true);
  }

  /** The open figure gets the picture that `make` gives for its own. */
  async function remake(
    runs: "cutting" | "changing",
    where: string,
    make: (figureId: string) => Promise<MadePicture>,
  ): Promise<void> {
    const { actorId, busy } = cast();
    const figure = figureOf(actorId);
    if (actorId === null || figure === undefined || busy !== null) return;
    endName();
    const why = whyNoFigure(state().theater, actorId);
    if (why !== null) return void say(why, true);
    dispatch(castBegun(runs));
    try {
      const picture = await make(figure.figureId);
      await recast(actorId, picture);
      dispatch(castEnded());
      await showMade(actorId, picture);
    } catch (e) {
      failed(where, e, NOT_KEPT);
    }
  }
  const takeBehindAway = (): Promise<void> =>
    remake("cutting", "take the background away", async (figureId) => {
      const file = await held().readPicture(figureId);
      if (file === null) throw new Error(NOT_READ);
      return pictures.make({ picture: await pictures.withoutBehind(file) });
    });

  async function useWhole(): Promise<void> {
    const { sheet, busy, actorId } = cast();
    if (busy !== null) return;
    if (sheet?.is !== "name") {
      const picture = wholes.get(figureOf(actorId)?.figureId ?? "");
      if (picture === undefined) return;
      const make = () => pictures.make({ picture });
      return remake("changing", "use the whole picture", make);
    }
    const { chosen } = sheet;
    const picture = wholeOfMade;
    if (chosen.is !== "file" || !chosen.poses || picture === null) return;
    const mine = ++picks;
    dispatch(castBegun("reading"));
    try {
      const read = await pictures.make({ picture });
      if (mine !== picks) return;
      made = read;
      dispatch(castEnded());
      // The name may have gone on in the meantime.
      const now = cast().sheet;
      if (now?.is !== "name") return;
      dispatch(sheetShown({ ...now, chosen: { is: "file" } }));
    } catch (e) {
      if (mine === picks) failed("use the whole picture", e, NOT_READ);
    }
  }

  function takeOut(actorId: string): void {
    const actor = actorOf(actorId);
    if (actor === undefined) return;
    const n = takesOf(actorId);
    if (!change(theaterDocumentActions.actorRemoved({ actorId }))) {
      dispatch(sheetShown(null));
      return void say(NOT_NOW, true);
    }
    show(null);
    const bin =
      n === 0 ? "" : ` ${count(n, "take is", "takes are")} in the bin.`;
    say(`${calledFirst(actor.name)} is out of the play.${bin}`);
  }
  const takesOf = (actorId: string): number =>
    keptTakes(scene()).filter((take) => take.actorId === actorId).length;

  function go(type: "undo" | "redo"): void {
    endName();
    // What is typed is a step as well; what cannot be one is not undone.
    if (cast().busy !== null) return;
    const wasTyping = isTyping(state());
    const { past: before } = document();
    const waits = cast().isText ? text.settle() : null;
    if (waits !== null) return void say(waits.text, waits.isBad);
    const { past, future } = document();
    if (wasTyping && past === before) {
      // An empty line is no step. The one before it was not asked for.
      text.open();
      if (!isTyping(state())) say("Undone: what was typed.");
      return;
    }
    const step = (type === "undo" ? past : future).at(-1);
    if (step === undefined || !isCastStep(step)) return;
    const words = undoWords(scene(), step);
    const played = scene();
    history(type);
    if (scene() === played)
      return void say(document().draft ? WAITS : NOT_NOW, true);
    if (cast().isText) text.open();
    // The one that was open may never have come, or have come back.
    const { actorId, tab } = cast();
    if (actorId !== null && !hasActor(scene(), actorId)) show(null);
    else if (actorId !== null && step.kind === "figure") show(actorId, tab);
    say(`${type === "undo" ? "Undone" : "Done again"}: ${words}.`);
  }

  /** Opens the stage. What was said before belongs to the page before. */
  function enter(): void {
    dispatch(pageActions.begun(null));
    dispatch(castActions.castOpened());
    // A page that ended while it was typed left it beside the play.
    text.settle();
  }
  /** An empty play counts as a new one. Nothing of it is on the disk. */
  function left(): void {
    wholeOfMade = null;
    wholes.clear();
    if (isAllInPlay(state())) dispatch(theaterDocumentActions.castLeft());
  }

  async function readLibrary(): Promise<void> {
    try {
      const all = await characters.list();
      dispatch(libraryRead({ is: "ready", all }));
    } catch (e) {
      log.add("error", errorFields("list the saved characters", e));
      const why = wordsOf(e, "The characters of this phone cannot be read.");
      dispatch(libraryRead({ is: "failed", why }));
    }
  }

  return {
    async begin() {
      if (!(await cards.begin())) return;
      if (isAllInPlay(state())) dispatch(theaterDocumentActions.castEmptied());
      enter();
    },
    open() {
      const { page } = state();
      const isFree = page.busy === null && page.goingTo === null;
      if (page.scene.is === "open" && isFree) enter();
    },
    close() {
      if (!cast().isOpen) return;
      callOff();
      endName();
      nameBefore = null;
      text.settle();
      dispatch(castActions.castClosed());
      left();
    },
    back() {
      const { busy, isOpen } = cast();
      if (!isOpen || !mayCallOff(busy)) return;
      if (state().page.busy !== null) return;
      callOff();
      dispatch(castEnded());
      const isLeft = cast().isText && cast().sheet === null;
      const why = endName();
      // The name would be gone with the figure.
      if (why === NOT_NOW && cast().sheet === null) return void say(why, true);
      const waits = isLeft ? text.settle() : null;
      if (waits?.stays) return void say(waits.text, waits.isBad);
      dispatch(castActions.layerClosed());
      if (why !== null) say(why, true);
      if (waits !== null) say(waits.text, waits.isBad);
      if (cast().isOpen) return;
      // The start page has other buttons than those that were spoken of.
      dispatch(pageActions.begun(null));
      left();
    },
    show(actorId) {
      if (cast().busy !== null) return;
      endName();
      show(actorId);
    },
    tab: (tab) => void dispatch(castActions.tabChosen(tab)),
    prove: () => void dispatch(castActions.proofAsked()),
    ask(whom) {
      const { busy, actorId } = cast();
      if (busy !== null) return;
      endName();
      if (whom === "new" && fullOf(document()) === "actors")
        return void say(FULL.actors, true);
      made = null;
      dispatch(
        sheetShown({ is: "add", actorId: whom === "open" ? actorId : null }),
      );
      void readLibrary();
    },
    pick,
    useWhole,
    type: (name) => void dispatch(castActions.nameTyped(name)),
    add,
    write(name) {
      if (name !== null) dispatch(nameWritten(name));
      else if (!dropName()) say(NOT_NOW, true);
    },
    rename(name) {
      dispatch(nameWritten(name));
      const why = endName();
      if (why !== null) say(why, true);
    },
    storeWritten() {
      takeName();
      if (cast().isText) text.store();
    },
    setHeight: (heightM) => reshape({ heightM }),
    setNeck: (neck, neckX) => reshape({ neck, neckX }),
    takeBehindAway,
    remove() {
      const { actorId, busy } = cast();
      if (actorId === null || busy !== null) return;
      endName();
      if (document().draft !== null) return void say(WAITS, true);
      if (takesOf(actorId) === 0) takeOut(actorId);
      else dispatch(sheetShown({ is: "remove", actorId }));
    },
    confirmRemove() {
      const { sheet } = cast();
      if (sheet?.is === "remove") takeOut(sheet.actorId);
    },
    undo: () => go("undo"),
    redo: () => go("redo"),
    readLibrary,
    text: {
      ...text,
      open() {
        endName();
        text.open();
      },
    },
    async lookOf(actorId) {
      const actor = actorOf(actorId);
      const painted = characterOf(actor?.libraryId ?? "");
      if (painted !== undefined) return painted;
      const read = (figureId: string) => held().readPicture(figureId);
      const source = { read, decode, log };
      return readLook(source, actor?.name ?? "", figureOf(actorId));
    },
  };
}

const paintedName = (libraryId: string): string =>
  NEW_SCENE.actors.find((one) => one.libraryId === libraryId)?.name ?? "";

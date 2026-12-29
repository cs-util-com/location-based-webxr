/**
 * What the theater page knows beside the scene and its flow: whether the
 * scene is open, what runs at the moment, what the person has to be told, and
 * which takes can be played.
 *
 * Sidecar: `page-slice.ts.md`.
 */

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { WaitingTake } from "../theater-document";
import type { LastCopy } from "./last-copy";
import type { ListedScene } from "./scene-list";
import type { SpeechBlocks } from "./speech-lanes";
import { theaterStepped, type TheaterState } from "./theater-session-slice";
import type { VoiceWay } from "./voice/voice-settings";

type SceneStatus =
  | { readonly is: "opening" }
  | { readonly is: "open" }
  /** Another tab has it. */
  | { readonly is: "busy" }
  | { readonly is: "failed"; readonly why: string };

/** What can be deleted for good: the takes that are not in the scene, the
 *  recordings that cannot be read, or the scene with everything in it. */
export type Deletes = "bin" | "lost" | "scene";

/** One thing at a time, each started by a tap. */
type BusyWith =
  | "starting"
  | "microphone"
  | "zip"
  | "log"
  | "writes"
  | "scenes"
  /** A scene of the list is deleted. */
  | "listed"
  | Deletes;

/** What the page is on its way to: a scene, a new one, or what is in a file.
 *  `isCalledOff`: the person does not want the file any more. `isTaken`: its
 *  scene is on this phone and is being opened, which nothing stops. */
export type GoingTo =
  | { readonly is: "scene"; readonly sceneId: string }
  | { readonly is: "new" }
  | {
      readonly is: "file";
      readonly isCalledOff: boolean;
      readonly isTaken?: boolean;
    };

/** What came of reading a take:
 *  - `reading`: not known yet.
 *  - `ready`: it can be seen and heard.
 *  - `mute`: it can be seen; its voice cannot be played here.
 *  - `voiceless`: the recorder never gave a sound.
 *  - `missing`: its files are gone or cannot be read. */
export type TakeStatus = "reading" | "ready" | "mute" | "voiceless" | "missing";

/** Whom to look at, or how to hold the head. */
export type PinAsk = "look" | "tilt";

interface PageState {
  /** `null`: not known yet. */
  readonly hasAr: boolean | null;
  readonly scene: SceneStatus;
  /** The one that is open. */
  readonly sceneId: string | null;
  /** Those of this phone in which there is something, as they were listed
   *  last, the newest first; `null` while nobody could. */
  readonly scenes: readonly ListedScene[] | null;
  /** The last try to list them failed, or another one runs since; `null`: it
   *  did not. */
  readonly unlisted: "failed" | "trying" | null;
  readonly goingTo: GoingTo | null;
  readonly busy: BusyWith | null;
  /** Why the last step failed, or a take was cut off; until the next step. */
  readonly reason: string | null;
  /** `reason` is why the take that waits, or its count, ended. */
  readonly isCutOff: boolean;
  /** Why something beside that went wrong: told once the person has gone on
   *  from what was cut off. */
  readonly untold: string | null;
  /** Something said once that is no failure. */
  readonly said: string | null;
  /** Takes that a page left behind and that were not offered yet. */
  readonly waiting: readonly WaitingTake[];
  /** Takes whose files are there and cannot be read. */
  readonly unusable: readonly string[];
  /** Those of them that wait in the play, as they were left there. */
  readonly unread: readonly WaitingTake[];
  /** How many scene files were put aside because they hold no scene. */
  readonly refused: number;
  /** The last copy that was saved of the scene. */
  readonly copy: LastCopy | null;
  /** What else can be done with the open scene is on show. */
  readonly hasMore: boolean;
  /** The name that is being written; `null` while none is. */
  readonly nameDraft: string | null;
  /** What the person is asked whether to delete. */
  readonly asking: Deletes | null;
  /** The scene of the list, made by another version of this page, about which
   *  the person is asked that. */
  readonly askingId: string | null;
  /** Why something is not on the disk; `null` when everything is. */
  readonly trouble: string | null;
  /** The browser may clear the recordings, and nobody has been told. */
  readonly mayBeCleared: boolean;
  readonly takes: Readonly<Record<string, TakeStatus>>;
  /** How long the recordings of those that were read are, seconds. */
  readonly lengths: Readonly<Record<string, number>>;
  /** What is said in those that can be heard: outside of AR no voice is read,
   *  and nothing else tells whether words were cropped. */
  readonly speeches: SpeechBlocks;
  /** Takes for a part of which the microphone gave silence. */
  readonly silent: readonly string[];
  /** Takes of which some of the way is missing on which their figure was led:
   *  from there on it is carried. */
  readonly shortWays: readonly string[];
  /** The first take of a small figure under which no surface was seen. It
   *  stands on the floor. */
  readonly onFloor: string | null;
  /** AR sees the floor in the middle of the screen. */
  readonly hasSurface: boolean;
  /** The figures of the scene are seen where the stage would lie. */
  readonly hasGhosts: boolean;
  readonly fileName: string | null;
  /** The actor whose figure is put elsewhere by hand. */
  readonly selectedId: string | null;
  /** What is asked about the pin of that figure at the play head. */
  readonly pinAsk: PinAsk | null;
  /** What came of the last change to it. */
  readonly note: string | null;
  /** What tidying up would make of the pauses is shown, and not made. */
  readonly isTidying: boolean;
  /** The actor whose recording and lines are laid side by side. Nothing is
   *  known of its lines before somebody has said yes. */
  readonly matchingId: string | null;
  /** The sheet of that character is open: how it sounds and moves. */
  readonly hasSheet: boolean;
  /** It is heard as recorded while a finger asks for that. */
  readonly isOwnVoice: boolean;
  /** The actors whose changed voices are being made. */
  readonly making: readonly string[];
  /** A small figure is led like a puppet while its take is made. */
  readonly isLeading: boolean;
  /** The way in which all changed voices are made. */
  readonly voiceWay: VoiceWay;
  /** The actors whose voices are silent, but for an open sheet. */
  readonly mutedIds: readonly string[];
  /** Those who are heard while the sheet is open. */
  readonly inSheetIds: readonly string[];
}

/** `ids` with `id`, or without it where it is one of them. */
const toggled = (ids: readonly string[], id: string): readonly string[] =>
  ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id];

/** Every take nobody has decided about, in the order in which they are asked
 *  about. */
export function undecidedTakes({
  theater,
  page,
}: PageRootState): readonly WaitingTake[] {
  const { draft } = theater.document;
  return draft === null ? page.waiting : [draft, ...page.waiting];
}

/** What is known of a take. Its id comes from a file and can be the name of
 *  something that every object has. */
export const ownOf = <T>(
  known: Readonly<Record<string, T>>,
  takeId: string,
): T | undefined => (Object.hasOwn(known, takeId) ? known[takeId] : undefined);

export interface PageRootState {
  readonly theater: TheaterState;
  readonly page: PageState;
}

/** Whether the play itself knows of all that lies in its folder. While it does
 *  not, an actor that nothing in the play leads to can still be needed. */
export const isAllInPlay = ({ page }: PageRootState): boolean =>
  page.refused === 0 &&
  [page.waiting, page.unread, page.unusable].every((one) => one.length === 0);

const initialState: PageState = {
  hasAr: null,
  scene: { is: "opening" },
  sceneId: null,
  scenes: null,
  unlisted: null,
  goingTo: null,
  busy: null,
  reason: null,
  isCutOff: false,
  untold: null,
  said: null,
  waiting: [],
  unusable: [],
  unread: [],
  refused: 0,
  copy: null,
  hasMore: false,
  nameDraft: null,
  asking: null,
  askingId: null,
  trouble: null,
  mayBeCleared: false,
  takes: {},
  lengths: {},
  speeches: {},
  silent: [],
  shortWays: [],
  onFloor: null,
  hasSurface: false,
  hasGhosts: false,
  fileName: null,
  selectedId: null,
  pinAsk: null,
  note: null,
  isTidying: false,
  matchingId: null,
  hasSheet: false,
  isOwnVoice: false,
  making: [],
  isLeading: true,
  voiceWay: "B",
  mutedIds: [],
  inSheetIds: [],
};

const pageSlice = createSlice({
  name: "theaterPage",
  initialState,
  reducers: {
    /** Another scene, or why there is none. What was known of the last one
     *  is forgotten, not what the phone can do. */
    sceneChanged: (
      s,
      {
        payload: {
          scene,
          sceneId = null,
          waiting = [],
          unusable = [],
          unread = [],
          refused = 0,
          copy = null,
        },
      }: PayloadAction<{
        scene: SceneStatus;
        sceneId?: string | null;
        waiting?: readonly WaitingTake[];
        unusable?: readonly string[];
        unread?: readonly WaitingTake[];
        refused?: number;
        copy?: LastCopy | null;
      }>,
    ) => ({
      ...initialState,
      hasAr: s.hasAr,
      scenes: s.scenes,
      unlisted: s.unlisted,
      goingTo: s.goingTo,
      busy: s.busy,
      trouble: s.trouble,
      mayBeCleared: s.mayBeCleared,
      isLeading: s.isLeading,
      voiceWay: s.voiceWay,
      scene,
      sceneId,
      waiting,
      unusable,
      unread,
      refused,
      copy,
    }),
    scenesListed: (s, { payload }: PayloadAction<readonly ListedScene[]>) => ({
      ...s,
      scenes: payload,
      unlisted: null,
    }),
    /** They are being listed: said only where that failed before. */
    listing: (s) => ({
      ...s,
      unlisted: s.unlisted === null ? null : ("trying" as const),
    }),
    listFailed: (s) => ({ ...s, unlisted: "failed" as const }),
    /** The page sets out for this, or is there. */
    wentFor: (s, { payload }: PayloadAction<GoingTo | null>) => ({
      ...s,
      goingTo: payload,
    }),
    /** Shows what else can be done, or puts it away. What was said before is
     *  over: what comes of it is said there. */
    moreShown: (s, { payload }: PayloadAction<boolean>) => ({
      ...s,
      hasMore: payload,
      asking: null,
      askingId: null,
      ...(payload && { reason: null, isCutOff: false, said: null }),
    }),
    /** The name as far as it is written, or none is written any more. */
    nameWritten: (s, { payload }: PayloadAction<string | null>) => ({
      ...s,
      nameDraft: payload,
    }),
    /** Something to be told that is no failure. */
    told: (s, { payload }: PayloadAction<string>) => ({
      ...s,
      reason: null,
      isCutOff: false,
      said: payload,
    }),
    copySaved: (s, { payload }: PayloadAction<LastCopy>) => ({
      ...s,
      copy: payload,
    }),
    /** Small figures are carried stiffly, as before they could be led. */
    leadLeftOut: (s) => ({ ...s, isLeading: false }),
    arProbed: (s, { payload }: PayloadAction<boolean>) => ({
      ...s,
      hasAr: payload,
    }),
    /** A step begins: what was said about the last one is over. What waited
     *  for that is told by a step that has nothing to say itself. */
    begun: (s, { payload }: PayloadAction<BusyWith | null>) => ({
      ...s,
      busy: payload,
      isTidying: payload === null && s.isTidying,
      matchingId: payload === null ? s.matchingId : null,
      reason: payload === null ? s.untold : null,
      untold: payload === null ? null : s.untold,
      isCutOff: false,
      said: null,
    }),
    ended: (
      s,
      { payload }: PayloadAction<{ reason?: string; said?: string }>,
    ) => ({
      ...s,
      busy: null,
      reason: payload.reason ?? s.untold,
      untold: payload.reason === undefined ? null : s.untold,
      isCutOff: false,
      said: payload.said ?? null,
    }),
    /** Asks whether to delete this, or asks no more. */
    asked: (s, { payload }: PayloadAction<Deletes | null>) => ({
      ...s,
      asking: payload,
      askingId: null,
      hasMore: false,
      reason: null,
      isCutOff: false,
      said: null,
    }),
    /** Asks whether to delete this scene of the list. */
    askedOfListed: (s, { payload }: PayloadAction<string>) => ({
      ...s,
      asking: null,
      askingId: payload,
      hasMore: false,
      reason: null,
      isCutOff: false,
      said: null,
    }),
    /** These are deleted. */
    unusableGone: (s, { payload }: PayloadAction<readonly string[]>) => ({
      ...s,
      unusable: s.unusable.filter((takeId) => !payload.includes(takeId)),
      unread: s.unread.filter(({ takeId }) => !payload.includes(takeId)),
    }),
    /** Something went wrong beside the step that runs, if one does. */
    warned: (s, { payload }: PayloadAction<string>) => ({
      ...s,
      reason: payload,
      isCutOff: false,
    }),
    /** The same for what can wait: it does not hide why a take was cut off. */
    warnedLater: (s, { payload }: PayloadAction<string>) => ({
      ...s,
      ...(s.isCutOff ? { untold: payload } : { reason: payload }),
    }),
    /** A take or its count was ended by something else than the person. */
    cutOff: (s, { payload }: PayloadAction<string>) => ({
      ...s,
      reason: payload,
      isCutOff: true,
    }),
    /** The microphone gave silence for at least part of this take. */
    muted: (s, { payload }: PayloadAction<string>) => ({
      ...s,
      silent: [...s.silent, payload],
    }),
    /** No surface was seen below the small figure of this take. Told once, so
     *  only the first is held. */
    floored: (s, { payload }: PayloadAction<string>) => ({
      ...s,
      onFloor: s.onFloor ?? payload,
    }),
    /** The first waiting take was offered. */
    offered: (s) => ({ ...s, waiting: s.waiting.slice(1) }),
    troubled: (s, { payload }: PayloadAction<string | null>) => ({
      ...s,
      trouble: payload,
    }),
    persistAnswered: (s, { payload }: PayloadAction<boolean>) => ({
      ...s,
      mayBeCleared: !payload,
    }),
    /** Said once is enough. */
    clearingTold: (s) => ({ ...s, mayBeCleared: false }),
    takeRead: (
      s,
      {
        payload: { takeId, status, recordedS, speeches, isWayShort },
      }: PayloadAction<{
        takeId: string;
        status: TakeStatus;
        recordedS?: number;
        speeches?: SpeechBlocks[string];
        isWayShort?: boolean;
      }>,
    ) => ({
      ...s,
      takes: { ...s.takes, [takeId]: status },
      ...(speeches && {
        speeches: { ...s.speeches, [takeId]: speeches },
      }),
      ...(recordedS !== undefined && {
        lengths: { ...s.lengths, [takeId]: recordedS },
      }),
      ...(isWayShort !== undefined && {
        shortWays: [
          ...s.shortWays.filter((one) => one !== takeId),
          ...(isWayShort ? [takeId] : []),
        ],
      }),
    }),
    /** How long the recordings of these takes are, whether they can be played
     *  or not. */
    lengthsRead: (
      s,
      { payload }: PayloadAction<Readonly<Record<string, number>>>,
    ) => ({ ...s, lengths: { ...s.lengths, ...payload } }),
    surfaceSeen: (s, { payload }: PayloadAction<boolean>) => ({
      ...s,
      hasSurface: payload,
    }),
    ghostsSeen: (s, { payload }: PayloadAction<boolean>) => ({
      ...s,
      hasGhosts: payload,
    }),
    fileWritten: (s, { payload }: PayloadAction<string>) => ({
      ...s,
      fileName: payload,
    }),
    /** This figure is at hand, or none. What was asked or said about the last
     *  change is over. An open sheet turns to the next one at hand. */
    figureSelected: (s, { payload }: PayloadAction<string | null>) => ({
      ...s,
      selectedId: payload,
      pinAsk: null,
      note: null,
      hasSheet: s.hasSheet && payload !== null,
      isOwnVoice: false,
      inSheetIds: s.hasSheet && payload !== null ? [payload] : [],
    }),
    sheetOpened: (s, { payload }: PayloadAction<boolean>) => ({
      ...s,
      hasSheet: payload,
      inSheetIds: payload && s.selectedId !== null ? [s.selectedId] : [],
      isOwnVoice: false,
      pinAsk: null,
      note: null,
    }),
    ownVoiceHeard: (s, { payload }: PayloadAction<boolean>) => ({
      ...s,
      isOwnVoice: payload,
    }),
    makingVoices: (s, { payload }: PayloadAction<readonly string[]>) => ({
      ...s,
      making: payload,
    }),
    wayChosen: (s, { payload }: PayloadAction<VoiceWay>) => ({
      ...s,
      voiceWay: payload,
    }),
    muteToggled: (s, { payload }: PayloadAction<string>) => ({
      ...s,
      mutedIds: toggled(s.mutedIds, payload),
    }),
    /** The same for as long as the sheet is open. */
    letInToggled: (s, { payload }: PayloadAction<string>) => ({
      ...s,
      inSheetIds: toggled(s.inSheetIds, payload),
    }),
    pinAsked: (s, { payload }: PayloadAction<PinAsk | null>) => ({
      ...s,
      pinAsk: payload,
      note: null,
    }),
    noted: (s, { payload }: PayloadAction<string>) => ({
      ...s,
      note: payload,
    }),
    /** Shows the pauses as they would be, or as they are. */
    tidyShown: (s, { payload }: PayloadAction<boolean>) => ({
      ...s,
      isTidying: payload,
      note: null,
    }),
    matching: (s, { payload }: PayloadAction<string | null>) => ({
      ...s,
      matchingId: payload,
      note: null,
    }),
  },
  // Wherever the person goes, what was only shown is over.
  extraReducers: (builder) =>
    void builder.addCase(theaterStepped, (s) =>
      s.isTidying || s.matchingId !== null
        ? { ...s, isTidying: false, matchingId: null }
        : s,
    ),
});

export const pageActions = pageSlice.actions;
export const pageReducer = pageSlice.reducer;

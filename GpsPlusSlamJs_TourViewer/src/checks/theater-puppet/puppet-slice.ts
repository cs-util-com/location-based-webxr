/**
 * What the puppet page is about right now, and the words and the button that
 * follow from it.
 *
 * Sidecar: `puppet-slice.ts.md`.
 */

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { StartButton } from "../../theater/page-button";
import type { PuppetSettings } from "../../theater/lead-settings";
import { AHEAD } from "./puppet-settings";

/** Whether the browser has AR; `asked` until it said so. */
type Ar = "asked" | "there" | "none";

export interface PuppetPageState {
  readonly settings: PuppetSettings;
  readonly ar: Ar;
  readonly at: "start" | "starting" | "ar" | "desk";
  /** What went wrong, in words. */
  readonly trouble: string;
  readonly hasRoom: boolean;
  /** This phone gives no depth. */
  readonly hasNoDepth: boolean;
  /** It cannot get to the hand. */
  readonly isStuck: boolean;
  readonly hasJumped: boolean;
  /** There is something to be shown again. */
  readonly canReplay: boolean;
  readonly isReplaying: boolean;
}

export const TEXT = {
  start: "Start AR",
  starting: "Starting AR…",
  desk: "Try it in a made room",
  noAr: "This device has no AR. On an Android phone with Chrome you lead it through your own room.",
  arFailed: "AR did not start. Press the button again.",
  deskFailed: "This browser cannot draw the room.",
  replay: "Replay the last 10 seconds",
  lead: "Lead it again",
  noRoom: "Move the phone slowly over the floor until its net appears.",
  noDepth:
    "This phone does not measure depth, so there is no net to stand on. The figure only hangs from your hand.",
  stuck: "Something is in its way. Lead it around it, or lift it over.",
  how: "Lead it over the floor. Press it down, then swing up: it jumps.",
  howDesk:
    "Point to lead it. Wheel or a second finger: press it down, then swing up.",
  replaying: "Your last seconds, again and again. Walk around it.",
  replayingDesk: "Your last seconds, again and again.",
} as const;

export const pageStart = (settings: PuppetSettings): PuppetPageState => ({
  settings,
  ...{ ar: "asked", at: "start", trouble: "" },
  ...{ hasRoom: false, hasNoDepth: false, isStuck: false, hasJumped: false },
  ...{ canReplay: false, isReplaying: false },
});

const slice = createSlice({
  name: "theaterPuppet",
  initialState: null as unknown as PuppetPageState,
  reducers: {
    arFound: (state, { payload }: PayloadAction<boolean>) => {
      state.ar = payload ? "there" : "none";
    },
    arStarting: (state) => {
      if (state.at !== "start") return;
      state.at = "starting";
      state.trouble = "";
    },
    entered: (_, { payload }: PayloadAction<PuppetPageState>) => payload,
    failed: (state, { payload }: PayloadAction<string>) => {
      state.at = "start";
      state.trouble = payload;
    },
    aheadSet: (state, { payload }: PayloadAction<number>) => {
      if (!(payload >= AHEAD.least && payload <= AHEAD.most)) return;
      state.settings.aheadM = payload;
    },
    noticed: (
      state,
      {
        payload,
      }: PayloadAction<
        Partial<
          Pick<
            PuppetPageState,
            "hasRoom" | "hasNoDepth" | "isStuck" | "hasJumped" | "canReplay"
          >
        >
      >,
    ) => {
      Object.assign(state, payload);
    },
    replayToggled: (state) => {
      if (state.isReplaying) {
        state.isReplaying = false;
        // What is led from now on is another one.
        state.canReplay = false;
      } else if (state.canReplay) state.isReplaying = true;
    },
    /** Every place from before is another. */
    placeLost: (state) => {
      state.isReplaying = state.canReplay = state.hasRoom = false;
      state.isStuck = false;
    },
  },
});

export const pageReducer = slice.reducer;
const { entered, ...others } = slice.actions;
export const pageActions = {
  ...others,
  /** The room is there; what was said of another one is forgotten. */
  entered: (state: PuppetPageState, at: "ar" | "desk") =>
    entered({ ...pageStart(state.settings), ar: state.ar, at }),
};

const button = (label: string, isBusy: boolean, isDisabled: boolean) =>
  ({ label, isBusy, isDisabled }) satisfies StartButton;

/** The one button before the room. */
export function startButton({ ar, at }: PuppetPageState): StartButton {
  if (ar === "none") return button(TEXT.desk, false, false);
  if (at === "starting") return button(TEXT.starting, true, true);
  return button(TEXT.start, ar === "asked", ar === "asked");
}

export const startWords = ({ ar, trouble }: PuppetPageState): string =>
  trouble === "" && ar === "none" ? TEXT.noAr : trouble;

/** The one button in the room. */
export const roomButton = (state: PuppetPageState): StartButton =>
  state.isReplaying
    ? button(TEXT.lead, false, false)
    : button(TEXT.replay, false, !state.canReplay);

export function roomWords(state: PuppetPageState): string {
  const isDesk = state.at === "desk";
  if (state.isReplaying) return isDesk ? TEXT.replayingDesk : TEXT.replaying;
  if (!state.hasRoom) return state.hasNoDepth ? TEXT.noDepth : TEXT.noRoom;
  if (state.isStuck) return TEXT.stuck;
  if (state.hasJumped) return "";
  return isDesk ? TEXT.howDesk : TEXT.how;
}

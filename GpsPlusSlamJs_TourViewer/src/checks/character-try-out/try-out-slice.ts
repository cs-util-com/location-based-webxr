/**
 * What the try-out page is at: who can be tried out, who is chosen, which of
 * the three ways is shown, whether the figure talks. Where the head is just
 * now is not in it: that lasts a frame.
 *
 * Sidecar: `try-out-slice.ts.md`.
 */

import {
  configureStore,
  createSlice,
  type PayloadAction,
} from "@reduxjs/toolkit";
import type { SensorState } from "./phone-sensor";

/** Finger, phone, scene. */
export const VARIANTS = ["a", "b", "c"] as const;
export type Variant = (typeof VARIANTS)[number];

/** How the figures of the small play are drawn. */
export type Drawing = "today" | "skeleton";

export interface Candidate {
  readonly id: string;
  readonly name: string;
}

export const KING_ID = "builtin:king";
const JESTER_ID = "builtin:jester";
export const BUILT_IN: readonly Candidate[] = [
  { id: KING_ID, name: "King" },
  { id: JESTER_ID, name: "Jester" },
  { id: "builtin:squirrel", name: "Squirrel" },
];

export interface TryOutState {
  readonly variant: Variant;
  /** Of this device, newest first; `null` until they are read. */
  readonly saved: readonly Candidate[] | null;
  readonly chosenId: string | null;
  /** Who is on the stage: the one chosen before, while the next is made. */
  readonly shownId: string | null;
  readonly isTalking: boolean;
  /** Only where the page compares the two: then the small play is all of it. */
  readonly drawing: Drawing | null;
  /** The skeletons of all that play are made. */
  readonly hasSkeletons: boolean;
  /** Where the person has done what the hint says. */
  readonly hasTried: Readonly<Record<Variant, boolean>>;
  readonly sensor: SensorState;
  /** The finger holds the place that lets the phone be the head. */
  readonly isHeld: boolean;
  /** What went wrong with a character, or about its outline. */
  readonly note: string;
}

export const NOT_HERE =
  "That character is not on this device. You see another one.";
export const UNREADABLE =
  "This character's picture could not be read. You see the King.";
export const NO_NECK =
  "No neck was found in this picture, so the head may bend in an odd place.";

const initialState: TryOutState = {
  variant: "a",
  saved: null,
  ...{ chosenId: null, shownId: null },
  isTalking: false,
  ...{ drawing: null, hasSkeletons: false },
  hasTried: { a: false, b: false, c: false },
  sensor: "off",
  isHeld: false,
  note: "",
};

const slice = createSlice({
  name: "tryOut",
  initialState,
  reducers: {
    variantChosen: (s, a: PayloadAction<Variant>) => ({
      ...s,
      variant: a.payload,
      isHeld: false,
    }),
    /** It compares from now on. */
    drawingChosen: (s, a: PayloadAction<Drawing>) => ({
      ...s,
      ...{ variant: "c" as const, drawing: a.payload },
    }),
    skeletonsMade: (s, a: PayloadAction<boolean>) => ({
      ...s,
      hasSkeletons: a.payload,
    }),
    /** `wantedId` is what the address asks for; `trouble` why the characters
     *  of this device cannot be read. */
    charactersRead: (
      s,
      {
        payload: { saved, wantedId, trouble },
      }: PayloadAction<{
        readonly saved: readonly Candidate[];
        readonly wantedId: string | null;
        readonly trouble?: string;
      }>,
    ) => {
      const all = [...saved, ...BUILT_IN];
      const wanted = all.find(({ id }) => id === wantedId);
      const isMissing = wantedId !== null && wanted === undefined;
      return {
        ...s,
        saved: [...saved],
        chosenId: (wanted ?? all[0]!).id,
        note: trouble ?? (isMissing ? NOT_HERE : ""),
      };
    },
    characterChosen: (s, a: PayloadAction<string>) => ({
      ...s,
      chosenId: a.payload,
      note: "",
    }),
    /** Its figure is made; one that is no longer chosen stays off. */
    characterReady: (
      s,
      a: PayloadAction<{ readonly id: string; readonly hasNeck: boolean }>,
    ) => {
      if (a.payload.id !== s.chosenId) return s;
      const note = a.payload.hasNeck ? s.note : NO_NECK;
      return { ...s, shownId: a.payload.id, note };
    },
    characterFailed: (s, a: PayloadAction<string>) =>
      a.payload === s.chosenId
        ? { ...s, chosenId: KING_ID, note: UNREADABLE }
        : s,
    /** The one beside it cannot be read: another one takes its place. */
    partnerFailed: (s, a: PayloadAction<string>) => ({
      ...s,
      saved: s.saved && s.saved.filter(({ id }) => id !== a.payload),
    }),
    talkToggled: (s) => ({ ...s, isTalking: !s.isTalking }),
    tried: (s) => ({ ...s, hasTried: { ...s.hasTried, [s.variant]: true } }),
    sensorChanged: (s, a: PayloadAction<SensorState>) => ({
      ...s,
      sensor: a.payload,
    }),
    heldChanged: (s, a: PayloadAction<boolean>) => ({
      ...s,
      isHeld: a.payload,
    }),
  },
});

export const tryOutActions = slice.actions;

export const createTryOutStore = () =>
  configureStore({ reducer: slice.reducer });

/** Everybody there is, the person's own first. */
export const candidatesOf = (s: TryOutState): readonly Candidate[] =>
  s.saved === null ? [] : [...s.saved, ...BUILT_IN];

/** The phone drives the figure: else the finger does. */
export const isPhoneHead = (s: TryOutState): boolean =>
  s.variant === "b" && s.sensor !== "missing";

/** Who stands beside `id` in the play: the King, or the Jester beside him. */
export const partnerOf = (id: string): string =>
  id === KING_ID ? JESTER_ID : KING_ID;

/** Who stands beside the one that is shown: another one of this device where
 *  the page compares, the newest of them. */
export function besideShown(s: TryOutState): string | null {
  if (s.variant !== "c" || s.shownId === null) return null;
  const other = s.drawing && s.saved?.find(({ id }) => id !== s.shownId);
  return other ? other.id : partnerOf(s.shownId);
}

const FINGER =
  "Drag the head to turn it, or the body to turn all of it. Two fingers tilt the head.";

/** What the person can do now; empty once they have done it. */
export function hintOf(s: TryOutState): string {
  if (s.variant === "b" && s.sensor === "missing") {
    return "This phone does not tell how it is turned, so drag the figure with your finger.";
  }
  if (s.drawing === "skeleton" && !s.hasSkeletons) return "One moment…";
  if (s.hasTried[s.variant]) return "";
  if (s.variant === "a") return FINGER;
  if (s.variant === "c") return "Drag to walk round the stage.";
  return "Your phone is the head: hold below, then turn, nod or tilt the phone.";
}

/**
 * The steps of the check page in the order they are done, and every word
 * each one shows.
 *
 * Sidecar: `check-steps.ts.md`.
 */

import {
  IN_EARPHONES,
  MIN_SPEAKER_CLICKS,
  type MeasuredStep,
} from "./check-results";

export type StepId = "prepare" | MeasuredStep | "file";

export interface Step {
  readonly id: StepId;
  readonly title: string;
  readonly time: string;
  /** Not needed for a complete file. */
  readonly optional: boolean;
  readonly todo: readonly string[];
  /** The label of the button that does it. */
  readonly start: string;
  /** Asked after it ran; the answer goes into the file. */
  readonly question?: {
    readonly text: string;
    readonly answers: readonly string[];
  };
  readonly trouble: readonly string[];
}

const AR_TROUBLE = [
  "AR does not start: press the button again. If Chrome asks for the camera, allow it.",
  "It says it looks for the floor for long: point the phone at the floor in good light and move it slowly.",
  "Something went wrong in the middle: press Stop, then start this step again. Every attempt is kept.",
];

const LOUDNESS = {
  text: "How did the tones sound, compared with step 1?",
  answers: [
    "The same",
    "Quieter",
    "From the small speaker at the ear",
    "I heard none",
  ],
};

const micStep = (id: MeasuredStep, title: string, first: string): Step => ({
  id,
  title,
  time: "2 minutes",
  optional: false,
  todo: [
    first,
    "Press Start. The camera picture appears with one instruction at a time and a countdown.",
    "Do what it says until it ends by itself.",
  ],
  start: "Start",
  question: LOUDNESS,
  trouble: AR_TROUBLE,
});

const FROM_PHONE =
  "The clicks came from the phone: the browser can move the sound there while it records. Answer the question that way and go on.";

const HEARD_IN = {
  text: "Where did you hear the clicks?",
  answers: [IN_EARPHONES, "From the phone", "I heard none"],
};

export const STEPS: readonly Step[] = [
  {
    id: "prepare",
    title: "Get ready",
    time: "1 minute",
    optional: false,
    todo: [
      "Go to a quiet, bright room with about 3 x 3 metres of free floor.",
      "Switch Bluetooth earphones off. Unplug wired ones.",
      "Set the media volume to about two thirds, and leave it there until the end.",
      "Press the button and allow the microphone. Then listen: tones play for 5 seconds. Remember how loud they are.",
    ],
    start: "Allow microphone, play tones",
    trouble: [
      "No question about the microphone, or you said no: tap the icon left of the page's address, then Permissions, and allow the microphone.",
      "No tones: raise the media volume and press the button again.",
      "It says AR is missing: use Chrome on an Android phone that has Google Play Services for AR.",
    ],
  },
  micStep(
    "mic-on",
    "Voice and moves",
    "Stand in the middle of the free floor and hold the phone up in front of you.",
  ),
  micStep(
    "mic-off",
    "The same, with the phone's voice filter off",
    "This is the same once more. The phone now records the raw sound.",
  ),
  {
    id: "swings",
    title: "Six swings",
    time: "1 minute",
    optional: false,
    todo: [
      "Hold the phone in one hand, and the other palm open beside it.",
      "Press Start. For each swing: one fast move sideways, stopped hard by your palm so that it makes a sound.",
      "Only once per swing. Keep still before and after it.",
    ],
    start: "Start",
    trouble: [
      "Fewer than five swings could be read: repeat the step, hit the palm harder, and keep quiet.",
      ...AR_TROUBLE,
    ],
  },
  {
    id: "speaker",
    title: "Clicks from the phone",
    time: "15 seconds",
    optional: false,
    todo: ["Lay the phone on a table and stay silent.", "Press Play clicks."],
    start: "Play clicks",
    trouble: [
      `The microphone heard fewer than ${MIN_SPEAKER_CLICKS} clicks: raise the media volume, then play them again.`,
    ],
  },
  {
    id: "bluetooth",
    title: "Clicks in Bluetooth earphones",
    time: "1 minute",
    optional: true,
    todo: [
      "Only if you have Bluetooth earphones. Otherwise go on.",
      "Connect your Bluetooth earphones to the phone.",
      "Hold one earphone right against the phone's microphone (the small hole in the bottom edge).",
      "Press Play clicks and keep silent for 15 seconds.",
      "Disconnect the earphones afterwards.",
    ],
    start: "Play clicks",
    question: HEARD_IN,
    trouble: [
      "The microphone heard no clicks: turn the volume up and move the earphone along the bottom edge. If it still hears none, go on: the delay the phone reports is in the file too.",
      FROM_PHONE,
    ],
  },
  {
    id: "wired",
    title: "Clicks in wired earphones",
    time: "1 minute",
    optional: true,
    todo: [
      "Only if you have wired earphones for this phone. Otherwise go on.",
      "Plug them in and hold one earphone right against the phone's microphone.",
      "Press Play clicks and keep silent for 15 seconds.",
    ],
    start: "Play clicks",
    question: HEARD_IN,
    trouble: [
      "The microphone heard no clicks: turn the volume up and hold the earphone closer.",
      FROM_PHONE,
    ],
  },
  {
    id: "file",
    title: "The results file",
    time: "10 seconds",
    optional: false,
    todo: [
      "Press the button. The phone shares the file or saves it in your downloads.",
      "Send the file to the person who asked you for this check.",
    ],
    start: "",
    trouble: [
      "The share or save window closed too early: press the button again. The results stay on this phone.",
    ],
  },
];
